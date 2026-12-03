"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentEmployee } from "@/lib/auth";
import { isIsoDate } from "@/lib/travel";
import { EVENT_VISIBILITY, jakartaToUtc, type EventVisibility } from "@/lib/calendar";

type Result = { ok: true; id: string } | { ok: false; message: string };

export type EventInput = {
  title: string;
  all_day: boolean;
  start_date: string; // YYYY-MM-DD (WIB)
  start_time: string; // HH:MM, kosong bila sepanjang hari
  end_date: string; // boleh kosong = sama dengan tanggal mulai
  end_time: string; // boleh kosong
  location: string;
  meet_url: string;
  note: string;
  visibility: EventVisibility;
  dept_code: string; // hanya untuk visibility "dept"; selain admin/CEO dipaksa departemen sendiri oleh database
  people: string[]; // peserta (id karyawan)
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PEOPLE = 100;

function friendly(msg: string): string {
  if (msg.includes("row-level")) return "Anda tidak berhak mengubah acara ini.";
  if (msg.includes("calendar_events") && msg.includes("does not exist"))
    return "Fitur acara belum aktif: migrasi 041 belum dijalankan.";
  return msg;
}

// Ubah isian form menjadi baris database (waktu disimpan UTC; dihitung dari jam WIB).
function toRow(input: EventInput): { row: Record<string, unknown> } | { error: string } {
  const title = input.title.trim();
  if (!title) return { error: "Judul acara belum diisi." };
  if (title.length > 200) return { error: "Judul acara terlalu panjang (maks. 200 huruf)." };
  if (!isIsoDate(input.start_date)) return { error: "Tanggal mulai tidak valid." };
  const endDate = input.end_date || input.start_date;
  if (!isIsoDate(endDate)) return { error: "Tanggal selesai tidak valid." };
  if (endDate < input.start_date) return { error: "Tanggal selesai sebelum tanggal mulai." };
  if (!(input.visibility in EVENT_VISIBILITY)) return { error: "Pilihan siapa yang melihat tidak valid." };
  const meet = input.meet_url.trim();
  if (meet && !/^https?:\/\//i.test(meet)) return { error: "Link meeting harus diawali http:// atau https://." };

  let starts_at: string;
  let ends_at: string | null;
  if (input.all_day) {
    starts_at = jakartaToUtc(input.start_date);
    ends_at = endDate > input.start_date ? jakartaToUtc(endDate) : null;
  } else {
    if (!TIME_RE.test(input.start_time)) return { error: "Jam mulai belum diisi." };
    if (input.end_time && !TIME_RE.test(input.end_time)) return { error: "Jam selesai tidak valid." };
    starts_at = jakartaToUtc(input.start_date, input.start_time);
    ends_at = input.end_time || endDate > input.start_date ? jakartaToUtc(endDate, input.end_time || input.start_time) : null;
    if (ends_at && ends_at < starts_at) return { error: "Waktu selesai sebelum waktu mulai." };
  }

  return {
    row: {
      title,
      all_day: input.all_day,
      starts_at,
      ends_at,
      location: input.location.trim() || null,
      meet_url: meet || null,
      note: input.note.trim() || null,
      visibility: input.visibility,
      dept_code: input.visibility === "dept" ? input.dept_code || null : null,
    },
  };
}

// Buat (id null) atau ubah acara beserta pesertanya. Hak dicek database (RLS migrasi 041):
// ubah/hapus hanya pembuat, admin, CEO. Peserta baru otomatis mendapat notifikasi.
export async function saveEvent(input: EventInput, id: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi Anda sudah habis. Silakan masuk lagi." };
  if (id && !UUID_RE.test(id)) return { ok: false, message: "Acara tidak ditemukan." };
  const parsed = toRow(input);
  if ("error" in parsed) return { ok: false, message: parsed.error };
  const people = [...new Set(input.people.filter((p) => UUID_RE.test(p)))];
  if (people.length > MAX_PEOPLE) return { ok: false, message: `Peserta maksimal ${MAX_PEOPLE} orang.` };

  const supabase = await createClient();
  let eventId = id;
  let existing: string[] = [];
  if (id) {
    const [upd, cur] = await Promise.all([
      supabase.from("calendar_events").update(parsed.row).eq("id", id).select("id"),
      supabase.from("calendar_event_people").select("employee_id").eq("event_id", id),
    ]);
    if (upd.error) return { ok: false, message: friendly(upd.error.message) };
    if (!upd.data?.length) return { ok: false, message: "Anda tidak berhak mengubah acara ini." };
    existing = (cur.data ?? []).map((r) => r.employee_id as string);
  } else {
    const { data, error } = await supabase.from("calendar_events").insert(parsed.row).select("id").single();
    if (error) return { ok: false, message: friendly(error.message) };
    eventId = data.id as string;
  }

  const add = people.filter((p) => !existing.includes(p));
  const remove = existing.filter((p) => !people.includes(p));
  const [ins, del] = await Promise.all([
    add.length
      ? supabase.from("calendar_event_people").insert(add.map((employee_id) => ({ event_id: eventId, employee_id })))
      : { error: null },
    remove.length
      ? supabase.from("calendar_event_people").delete().eq("event_id", eventId!).in("employee_id", remove)
      : { error: null },
  ]);
  const err = ins.error ?? del.error;
  if (err) return { ok: false, message: `Acara tersimpan, tetapi peserta gagal disimpan: ${friendly(err.message)}` };

  revalidatePath("/kalender");
  return { ok: true, id: eventId! };
}

export async function deleteEvent(id: string): Promise<Result> {
  if (!UUID_RE.test(id)) return { ok: false, message: "Acara tidak ditemukan." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("calendar_events").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendly(error.message) };
  if (!data?.length) return { ok: false, message: "Anda tidak berhak menghapus acara ini." };
  revalidatePath("/kalender");
  return { ok: true, id };
}

// ---------- Langganan kalender (.ics, migrasi 042) ----------
type FeedResult = { ok: true; code: string } | { ok: false; message: string };

function feedFriendly(msg: string): string {
  if (msg.includes("calendar_feed") && (msg.includes("does not exist") || msg.includes("Could not find")))
    return "Fitur langganan belum aktif: migrasi 042 belum dijalankan.";
  return msg;
}

// Membuat alamat langganan baru untuk diri sendiri (alamat lama otomatis berhenti). Kode hanya dikembalikan sekali.
export async function createCalendarFeed(): Promise<FeedResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi Anda sudah habis. Silakan masuk lagi." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_calendar_feed");
  if (error) return { ok: false, message: feedFriendly(error.message) };
  revalidatePath("/kalender");
  revalidatePath("/profil");
  return { ok: true, code: data as string };
}

export async function revokeCalendarFeed(): Promise<{ ok: true } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi Anda sudah habis. Silakan masuk lagi." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_calendar_feed");
  if (error) return { ok: false, message: feedFriendly(error.message) };
  revalidatePath("/kalender");
  revalidatePath("/profil");
  return { ok: true };
}

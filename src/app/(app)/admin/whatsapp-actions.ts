"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { formatDateTime } from "@/lib/format";
import {
  getWahaStatus,
  listWahaGroups,
  sendWahaText,
  wahaConfigured,
  type WahaGroup,
  type WahaSessionStatus,
} from "@/lib/waha";
import { flushWhatsAppOutbox } from "@/lib/wa-flush";
import { runWhatsAppBriefs } from "@/lib/wa-brief-runner";
import type { WaBriefSlot } from "@/lib/wa-brief";

type ActionResult = { ok: boolean; message: string };

const WA_CHAT_ID_RE = /^[0-9A-Za-z._-]+@(g\.us|c\.us)$/;

export type SaveWaChannelInput = {
  dept_code: string;
  group_id: string;
  group_name: string;
  enabled: boolean;
  show_amount: boolean;
  brief_enabled: boolean;
};

// Ambil status koneksi WAHA + daftar grup WA yang sudah diikuti nomor bot.
export async function refreshWahaGroupsAction(): Promise<{
  ok: boolean;
  message: string;
  status: WahaSessionStatus;
  groups: WahaGroup[];
}> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") {
    return {
      ok: false,
      message: "Hanya admin yang boleh melakukan ini.",
      status: { configured: false, ok: false, session: "default", status: "FAILED", phone: null, pushName: null },
      groups: [],
    };
  }

  const status = await getWahaStatus();
  if (!status.configured) {
    return { ok: false, message: "Server WAHA belum diatur (WAHA_URL masih kosong).", status, groups: [] };
  }
  if (!status.ok) {
    return {
      ok: false,
      message: status.error ?? `Sesi WAHA belum siap (status: ${status.status}).`,
      status,
      groups: [],
    };
  }

  const res = await listWahaGroups();
  if (!res.ok) {
    return { ok: false, message: res.error, status, groups: [] };
  }
  return {
    ok: true,
    message:
      res.groups.length > 0
        ? `Berhasil memuat ${res.groups.length} grup WhatsApp dari bot.`
        : "Bot terhubung, tetapi belum tergabung di grup WhatsApp mana pun.",
    status,
    groups: res.groups,
  };
}

// Simpan pengaturan grup WA, sakelar aktif, dan izin nominal rupiah untuk 1 divisi.
export async function saveWaChannel(input: SaveWaChannelInput): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const deptCode = input.dept_code.trim();
  const groupId = input.group_id.trim();
  const groupName = input.group_name.trim();

  if (!deptCode) return { ok: false, message: "Kode divisi tidak valid." };
  if (groupId && !WA_CHAT_ID_RE.test(groupId)) {
    return { ok: false, message: "Format ID grup WA tidak valid (harus berakhiran @g.us, mis. 120363xxxx@g.us)." };
  }
  if (input.enabled && !groupId) {
    return { ok: false, message: "Pilih atau isi ID grup WhatsApp dulu sebelum menyalakan bot untuk divisi ini." };
  }

  const supabase = await createClient();
  const payload = {
    dept_code: deptCode,
    group_id: groupId || null,
    group_name: groupName || null,
    enabled: input.enabled,
    show_amount: input.show_amount,
    brief_enabled: input.brief_enabled,
  };
  let { error } = await supabase.from("wa_channels").upsert(payload, { onConflict: "dept_code" });
  // Tetap bisa menyimpan meski migrasi 096 (kolom brief_enabled) belum dijalankan.
  if (error && /brief_enabled/i.test(error.message)) {
    const fallback = {
      dept_code: deptCode,
      group_id: groupId || null,
      group_name: groupName || null,
      enabled: input.enabled,
      show_amount: input.show_amount,
    };
    const retry = await supabase.from("wa_channels").upsert(fallback, { onConflict: "dept_code" });
    error = retry.error;
  }
  if (error) return { ok: false, message: `Gagal menyimpan pengaturan: ${error.message}` };

  revalidatePath("/admin");
  return {
    ok: true,
    message: `Pengaturan Bot WA divisi ${deptCode} disimpan (${input.enabled ? "Aktif" : "Nonaktif"}).`,
  };
}

// Kirim 1 pesan uji langsung ke grup WA divisi yang tersimpan.
export async function sendWaTestMessage(deptCode: string): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!wahaConfigured()) return { ok: false, message: "Server WAHA belum diatur di server (WAHA_URL kosong)." };

  const supabase = await createClient();
  const [chRes, deptRes] = await Promise.all([
    supabase.from("wa_channels").select("dept_code, group_id, group_name").eq("dept_code", deptCode).maybeSingle(),
    supabase.from("departments").select("name").eq("code", deptCode).maybeSingle(),
  ]);
  if (chRes.error) return { ok: false, message: chRes.error.message };

  const groupId = chRes.data?.group_id?.trim() ?? "";
  if (!groupId) return { ok: false, message: "Simpan dulu grup WA untuk divisi ini sebelum mengirim pesan uji." };

  const deptName = deptRes.data?.name ?? deptCode;
  const stamp = `${formatDateTime(new Date().toISOString())} WIB`;
  const text = [
    `✅ *Uji Koneksi · Crustea Portal Bot*`,
    `Halo tim *${deptName}*! Bot log aktivitas harian internal.crustea.id sudah terhubung ke grup ini.`,
    `_Dikirim oleh ${me.full_name} · ${stamp}_`,
  ].join("\n");

  const sent = await sendWahaText(groupId, text);
  if (!sent.ok) return { ok: false, message: `Gagal mengirim pesan uji: ${sent.error}` };

  return { ok: true, message: `Pesan uji berhasil dikirim ke grup ${chRes.data?.group_name || deptName}.` };
}

// Kirim pratinjau nyata Morning Brief / Afternoon Brief untuk 1 divisi (tidak mencatat ke log harian).
export async function sendWaBriefTestAction(deptCode: string, slot: WaBriefSlot): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!wahaConfigured()) return { ok: false, message: "Server WAHA belum diatur di server (WAHA_URL kosong)." };

  const sb = createServiceClient();
  if (!sb) return { ok: false, message: "SUPABASE_SECRET_KEY belum diatur di server." };

  const res = await runWhatsAppBriefs(sb, new Date(), {
    forceSlot: slot,
    onlyDept: deptCode,
    skipLog: true,
    budgetMs: 20_000,
  });

  const label = slot === "morning" ? "Morning Brief" : "Afternoon Brief";
  if (res.error) return { ok: false, message: `Gagal mengirim ${label}: ${res.error}` };
  if (res.sentGroups > 0) return { ok: true, message: `${label} divisi ${deptCode} berhasil dikirim ke grup WA.` };
  if (res.emptyGroups > 0) {
    return {
      ok: true,
      message: `Tidak dikirim: divisi ${deptCode} sedang tidak punya tanggungan, antrean, atau acara untuk ${label} saat ini.`,
    };
  }
  if (res.failedGroups > 0) return { ok: false, message: `Gagal mengirim ${label} ke WAHA. Cek koneksi bot.` };
  return { ok: false, message: res.skippedReason ?? `Simpan dulu ID grup WA divisi ${deptCode}.` };
}

// Kembalikan antrean yang gagal agar dikirim ulang (dan langsung proses bila WAHA siap).
export async function retryFailedWaOutbox(id?: number): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };

  const supabase = await createClient();
  const q = supabase
    .from("wa_outbox")
    .update({ status: "pending", attempts: 0, error: null })
    .eq("status", "failed");
  const { data, error } = id ? await q.eq("id", id).select("id") : await q.select("id");
  if (error) return { ok: false, message: `Gagal menyiapkan kirim ulang: ${error.message}` };

  const count = data?.length ?? 0;
  revalidatePath("/admin");
  if (count === 0) return { ok: true, message: "Tidak ada antrean gagal yang perlu dikirim ulang." };
  return { ok: true, message: `${count} antrean gagal dikembalikan ke antrean tunggu.` };
}

// Jalankan pengiriman antrean saat ini juga (tanpa menunggu jadwal 5 menit).
export async function flushWaNowAction(): Promise<ActionResult> {
  const me = await getCurrentEmployee();
  if (me?.app_role !== "admin") return { ok: false, message: "Hanya admin yang boleh melakukan ini." };
  if (!wahaConfigured()) return { ok: false, message: "Server WAHA belum diatur (WAHA_URL kosong)." };

  const sb = createServiceClient();
  if (!sb) return { ok: false, message: "SUPABASE_SECRET_KEY belum diatur di server." };

  const res = await flushWhatsAppOutbox(sb, new Date(), { budgetMs: 25_000 });
  revalidatePath("/admin");
  if (res.error) return { ok: false, message: res.error };
  if (res.skippedMigration) return { ok: false, message: "Migrasi 095_bot_whatsapp_aktivitas.sql belum dijalankan di Supabase." };
  if (res.batches === 0 && res.skippedItems === 0) {
    return { ok: true, message: "Tidak ada antrean baru yang menunggu dikirim." };
  }

  const parts: string[] = [];
  if (res.sentGroups > 0) parts.push(`terkirim ke ${res.sentGroups} grup (${res.sentItems} aktivitas)`);
  if (res.failedGroups > 0) parts.push(`${res.failedGroups} grup gagal`);
  if (res.skippedItems > 0) parts.push(`${res.skippedItems} antrean lama dilewati`);
  return { ok: res.failedGroups === 0, message: `Selesai: ${parts.join(", ")}.` };
}

"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentEmployee } from "@/lib/auth";
import { pushConfigured, sendPush, type PushDevice } from "@/lib/push";
import { isPushEndpoint } from "@/lib/push-endpoint";

// Notifikasi perangkat (migrasi 043): simpan/hapus perangkat ini untuk karyawan yang login, cek status,
// dan kirim notifikasi uji ke perangkat sendiri. Data hanya milik sendiri (RLS push_subscriptions).

type Result = { ok: true } | { ok: false; message: string };

export type DeviceKeys = { endpoint: string; p256dh: string; auth: string };

function friendly(msg: string): string {
  if (msg.includes("push_subscription") && (msg.includes("does not exist") || msg.includes("Could not find")))
    return "Notifikasi perangkat belum aktif: migrasi 043 belum dijalankan.";
  return msg;
}

// Untuk mematikan/mengecek perangkat yang sudah tersimpan cukup https (baris lama sebelum migrasi 060
// tetap bisa dimatikan); menyimpan perangkat baru wajib alamat layanan push resmi (isPushEndpoint).
function validEndpoint(s: unknown): s is string {
  return typeof s === "string" && s.startsWith("https://") && s.length <= 1000;
}

export async function savePushSubscription(keys: DeviceKeys, userAgent: string): Promise<Result> {
  if (!(await getCurrentEmployee())) return { ok: false, message: "Sesi login berakhir. Silakan login ulang." };
  if (!isPushEndpoint(keys?.endpoint) || typeof keys.p256dh !== "string" || typeof keys.auth !== "string")
    return { ok: false, message: "Browser ini belum didukung untuk notifikasi. Coba Chrome, Edge, Firefox, atau Safari." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: keys.endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
    p_user_agent: String(userAgent ?? "").slice(0, 300),
  });
  return error ? { ok: false, message: friendly(error.message) } : { ok: true };
}

export async function removePushSubscription(endpoint: string): Promise<Result> {
  if (!validEndpoint(endpoint)) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  return error ? { ok: false, message: friendly(error.message) } : { ok: true };
}

// Apakah perangkat ini tercatat atas nama saya (bisa terhapus bila izin dicabut atau dipakai orang lain).
export async function isMyPushDevice(endpoint: string): Promise<boolean> {
  if (!validEndpoint(endpoint)) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("push_subscriptions").select("id").eq("endpoint", endpoint).maybeSingle();
  return !!data;
}

export async function sendTestPush(): Promise<{ ok: true; sent: number } | { ok: false; message: string }> {
  if (!(await getCurrentEmployee())) return { ok: false, message: "Sesi login berakhir. Silakan login ulang." };
  if (!pushConfigured()) return { ok: false, message: "Kunci notifikasi (VAPID) belum diatur di server." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth");
  if (error) return { ok: false, message: friendly(error.message) };
  const devices = (data ?? []) as PushDevice[];
  if (!devices.length) return { ok: false, message: "Belum ada perangkat aktif. Tekan Aktifkan dulu." };

  const results = await Promise.all(
    devices.map(async (d) => ({
      d,
      r: await sendPush(
        d,
        {
          title: "Notifikasi uji",
          body: "Berhasil! Pemberitahuan Crustea Portal akan muncul seperti ini.",
          url: "/profil",
          tag: "crustea-uji",
        },
        60 * 60,
      ),
    })),
  );
  const gone = results.filter((x) => x.r === "gone").map((x) => x.d.id);
  if (gone.length) await supabase.from("push_subscriptions").delete().in("id", gone);
  const sent = results.filter((x) => x.r === "ok").length;
  if (!sent) return { ok: false, message: "Gagal mengirim. Coba Matikan lalu Aktifkan lagi di perangkat ini." };
  return { ok: true, sent };
}

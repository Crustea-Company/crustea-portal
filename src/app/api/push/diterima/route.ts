import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dipanggil service worker (public/sw.js) setiap kali notifikasi perangkat benar-benar sampai: menandai
// push_subscriptions.last_seen_at perangkat ini (hanya milik karyawan yang login; RPC mark_push_seen, migrasi 076).
// Dipakai email ringkasan pagi untuk menentukan siapa yang memang menerima notifikasi (audit S-31).
// Butuh sesi login (middleware); permintaan ini tidak memperpanjang batas 7 hari tanpa aktivitas.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  const endpoint = body?.endpoint;
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://") || endpoint.length > 1000) {
    return new NextResponse(null, { status: 400 });
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_push_seen", { p_endpoint: endpoint });
  if (error) console.error("mark_push_seen:", error.message);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

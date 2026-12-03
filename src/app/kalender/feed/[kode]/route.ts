import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { buildIcs, parseFeedCode } from "@/lib/ics";
import { feedEvents, type FeedData } from "@/lib/calendar-feed";
import { siteBaseUrl } from "@/lib/reminder-brief";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Langganan kalender pribadi (Google Calendar dll.): /kalender/feed/<kode>.ics, tanpa login (publik di middleware).
// Data hanya dari fungsi database calendar_feed_items (migrasi 042) yang dipanggil dengan kunci server:
// item milik pemilik kode saja, tanpa rupiah/catatan. Kode salah/dicabut = 404.
const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

function text(body: string, status: number) {
  return new NextResponse(body, { status, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ kode: string }> }) {
  const code = parseFeedCode((await params).kode);
  const sb = createServiceClient();
  if (!sb) return text("Langganan kalender belum diaktifkan di server.", 503);

  const client = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "").trim() || "tanpa-ip";
  // Kode berbentuk salah tetap dikirim ke database supaya dihitung sebagai percobaan salah.
  const { data, error } = await sb.rpc("calendar_feed_items", { p_code: code ?? "x", p_client: client });
  if (error) {
    if (error.message.includes("Terlalu banyak")) return text(error.message, 429);
    console.error("calendar_feed_items:", error.message);
    return text("Kalender sedang tidak bisa dimuat.", 503);
  }
  if (!data) return text("Alamat langganan tidak dikenal atau sudah dicabut.", 404);

  const d = data as FeedData;
  const body = buildIcs({ name: `Crustea · ${d.owner}`, events: feedEvents(d, siteBaseUrl()) });
  return new NextResponse(body, {
    headers: {
      ...HEADERS,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="crustea-kalender.ics"',
    },
  });
}

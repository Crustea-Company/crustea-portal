// Kirim email lewat Resend (https://resend.com) dengan fetch biasa, tanpa pustaka tambahan.
// HANYA untuk kode server: memakai RESEND_API_KEY. Pengirim = EMAIL_FROM (mis. "Crustea Portal <portal@crustea.id>").
// Sebelum domain crustea.id terverifikasi di Resend, EMAIL_FROM boleh "Crustea Portal <onboarding@resend.dev>"
// (Resend hanya mengizinkan pengirim ini mengirim ke email pemilik akun Resend).

export type EmailMessage = { to: string; subject: string; html: string; text: string };
// retryable = layak dicoba lagi nanti (dibatasi 429, gangguan 5xx, koneksi/waktu habis); retryAfterMs dari
// header Retry-After bila ada. Pengulangan & jeda antar-email diatur pemanggil (src/lib/email-queue.ts).
export type EmailResult = { ok: true } | { ok: false; message: string; retryable: boolean; retryAfterMs?: number };

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY?.trim() && !!process.env.EMAIL_FROM?.trim();
}

export async function sendEmail(msg: EmailMessage): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!key || !from) return { ok: false, message: "RESEND_API_KEY / EMAIL_FROM belum diatur di server.", retryable: false };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    const retryAfter = Number(res.headers.get("retry-after"));
    return {
      ok: false,
      message: `Resend ${res.status}: ${body?.message ?? "gagal mengirim"}`,
      retryable: res.status === 429 || res.status >= 500,
      ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterMs: retryAfter * 1000 } : {}),
    };
  } catch (e) {
    return { ok: false, message: `Gagal menghubungi Resend: ${(e as Error).message}`, retryable: true };
  }
}

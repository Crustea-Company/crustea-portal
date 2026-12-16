// Penghubung ke WAHA (WhatsApp HTTP API, self-hosted di Docker AWS).
// HANYA untuk kode server: memakai WAHA_URL, WAHA_API_KEY, dan WAHA_SESSION (bawaan "default").
// Tanpa pustaka tambahan (memakai fetch standar Node.js).

export type WahaGroup = {
  id: string;
  name: string;
};

export type WahaSessionStatus = {
  configured: boolean;
  ok: boolean;
  session: string;
  status: string; // WORKING, SCAN_QR_CODE, STARTING, STOPPED, FAILED, UNREACHABLE, NOT_CONFIGURED
  phone: string | null;
  pushName: string | null;
  error?: string;
};

export type WahaSendResult =
  | { ok: true }
  | { ok: false; error: string; retryable: boolean };

function wahaConfig(): { url: string; apiKey: string; session: string } | null {
  const rawUrl = process.env.WAHA_URL?.trim() ?? "";
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
  const url = rawUrl.replace(/\/+$/, "");
  const apiKey = process.env.WAHA_API_KEY?.trim() ?? "";
  const session = process.env.WAHA_SESSION?.trim() || "default";
  return { url, apiKey, session };
}

export function wahaConfigured(): boolean {
  return wahaConfig() !== null;
}

function wahaHeaders(apiKey: string, json = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers["X-Api-Key"] = apiKey;
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

// Ambil status sesi WAHA saat ini (untuk indikator di halaman Admin).
export async function getWahaStatus(): Promise<WahaSessionStatus> {
  const cfg = wahaConfig();
  if (!cfg) {
    return {
      configured: false,
      ok: false,
      session: process.env.WAHA_SESSION?.trim() || "default",
      status: "NOT_CONFIGURED",
      phone: null,
      pushName: null,
      error: "WAHA_URL belum diatur di server.",
    };
  }

  try {
    const res = await fetch(`${cfg.url}/api/sessions/${encodeURIComponent(cfg.session)}`, {
      method: "GET",
      headers: wahaHeaders(cfg.apiKey),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!res.ok) {
      const detail = await readErrorText(res);
      return {
        configured: true,
        ok: false,
        session: cfg.session,
        status: res.status === 404 ? "STOPPED" : "FAILED",
        phone: null,
        pushName: null,
        error: `WAHA merespons ${res.status}${detail ? `: ${detail}` : ""}`,
      };
    }

    const data = (await res.json()) as {
      status?: string;
      me?: { id?: string; pushName?: string } | null;
    };
    const status = String(data.status ?? "UNKNOWN").toUpperCase();
    const rawId = data.me?.id ?? null;
    const phone = rawId ? rawId.replace(/@.+$/, "") : null;

    return {
      configured: true,
      ok: status === "WORKING",
      session: cfg.session,
      status,
      phone,
      pushName: data.me?.pushName ?? null,
    };
  } catch (e) {
    return {
      configured: true,
      ok: false,
      session: cfg.session,
      status: "UNREACHABLE",
      phone: null,
      pushName: null,
      error: `Tidak dapat menghubungi server WAHA: ${(e as Error).message}`,
    };
  }
}

type RawWahaGroup = {
  id?: string | { _serialized?: string } | null;
  subject?: string | null;
  name?: string | null;
};

// Normalisasi respons daftar grup dari berbagai engine WAHA (NOWEB, WEBJS, GOWS).
export function normalizeWahaGroups(raw: unknown): WahaGroup[] {
  const list: RawWahaGroup[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { groups?: unknown }).groups)
      ? ((raw as { groups: RawWahaGroup[] }).groups)
      : raw && typeof raw === "object"
        ? Object.values(raw as Record<string, RawWahaGroup>)
        : [];

  const seen = new Set<string>();
  const groups: WahaGroup[] = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const id =
      typeof item.id === "string"
        ? item.id.trim()
        : item.id && typeof item.id === "object" && typeof item.id._serialized === "string"
          ? item.id._serialized.trim()
          : "";
    if (!id.endsWith("@g.us") || seen.has(id)) continue;
    seen.add(id);
    const name = (item.subject ?? item.name ?? "").trim() || id;
    groups.push({ id, name });
  }

  return groups.sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
}

// Ambil daftar semua grup WA tempat nomor bot sudah bergabung.
export async function listWahaGroups(): Promise<{ ok: true; groups: WahaGroup[] } | { ok: false; error: string }> {
  const cfg = wahaConfig();
  if (!cfg) return { ok: false, error: "WAHA_URL belum diatur di server." };

  try {
    const res = await fetch(
      `${cfg.url}/api/${encodeURIComponent(cfg.session)}/groups?exclude=participants&limit=200`,
      {
        method: "GET",
        headers: wahaHeaders(cfg.apiKey),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      },
    );

    if (!res.ok) {
      const detail = await readErrorText(res);
      return { ok: false, error: `Gagal mengambil daftar grup WAHA (${res.status})${detail ? `: ${detail}` : ""}` };
    }

    const data = await res.json();
    return { ok: true, groups: normalizeWahaGroups(data) };
  } catch (e) {
    return { ok: false, error: `Tidak dapat menghubungi server WAHA: ${(e as Error).message}` };
  }
}

// Kirim 1 pesan teks ke grup atau nomor WA lewat WAHA.
export async function sendWahaText(chatId: string, text: string): Promise<WahaSendResult> {
  const cfg = wahaConfig();
  if (!cfg) return { ok: false, error: "WAHA_URL belum diatur di server.", retryable: false };

  const target = chatId.trim();
  if (!target) return { ok: false, error: "ID grup WhatsApp kosong.", retryable: false };

  try {
    const res = await fetch(`${cfg.url}/api/sendText`, {
      method: "POST",
      headers: wahaHeaders(cfg.apiKey, true),
      body: JSON.stringify({
        session: cfg.session,
        chatId: target,
        text,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (res.ok) return { ok: true };
    const detail = await readErrorText(res);
    return {
      ok: false,
      error: `WAHA ${res.status}${detail ? `: ${detail}` : ""}`,
      retryable: res.status === 429 || res.status >= 500 || res.status === 422,
    };
  } catch (e) {
    return {
      ok: false,
      error: `Gagal menghubungi server WAHA: ${(e as Error).message}`,
      retryable: true,
    };
  }
}

async function readErrorText(res: Response): Promise<string> {
  try {
    const txt = (await res.text()).trim();
    if (!txt) return "";
    try {
      const parsed = JSON.parse(txt) as { message?: string; error?: string };
      return String(parsed.message ?? parsed.error ?? txt).slice(0, 180);
    } catch {
      return txt.slice(0, 180);
    }
  } catch {
    return "";
  }
}

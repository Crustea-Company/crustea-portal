// Penyimpanan draf sementara di browser (localStorage) agar ketikan karyawan di HP/lapangan
// tidak hilang saat sinyal putus atau layar terkunci.
// - Dikelompokkan per karyawan (employeeId) supaya tidak tertukar antar akun.
// - Otomatis kedaluwarsa setelah 7 hari.
// - Dibersihkan seluruhnya saat karyawan keluar (logout).

export const DRAFT_PREFIX = "crustea:draft:v1:";
export const DRAFT_TTL_MS = 7 * 24 * 3600_000;

type StoredDraft<T> = {
  v: 1;
  savedAt: number;
  data: T;
};

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getStorage(custom?: StorageLike): StorageLike | null {
  if (custom) return custom;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function draftStorageKey(employeeId: string, formKey: string): string {
  return `${DRAFT_PREFIX}${employeeId}:${formKey}`;
}

export function saveDraft<T>(
  employeeId: string,
  formKey: string,
  data: T,
  opts?: { storage?: StorageLike; nowMs?: number },
): boolean {
  const store = getStorage(opts?.storage);
  if (!store || !employeeId || !formKey) return false;
  try {
    const payload: StoredDraft<T> = {
      v: 1,
      savedAt: opts?.nowMs ?? Date.now(),
      data,
    };
    store.setItem(draftStorageKey(employeeId, formKey), JSON.stringify(payload));
    return true;
  } catch {
    // Penuh / mode privat browser — abaikan diam-diam agar tidak mengganggu form.
    return false;
  }
}

export function loadDraft<T>(
  employeeId: string,
  formKey: string,
  opts?: { storage?: StorageLike; nowMs?: number },
): { data: T; savedAt: number } | null {
  const store = getStorage(opts?.storage);
  if (!store || !employeeId || !formKey) return null;
  const fullKey = draftStorageKey(employeeId, formKey);
  try {
    const raw = store.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraft<T>>;
    if (parsed.v !== 1 || typeof parsed.savedAt !== "number" || parsed.data === undefined) {
      store.removeItem(fullKey);
      return null;
    }
    const now = opts?.nowMs ?? Date.now();
    if (now - parsed.savedAt > DRAFT_TTL_MS || parsed.savedAt > now + 60_000) {
      store.removeItem(fullKey);
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    try {
      store.removeItem(fullKey);
    } catch {
      // abaikan
    }
    return null;
  }
}

export function clearDraft(employeeId: string, formKey: string, opts?: { storage?: StorageLike }): void {
  const store = getStorage(opts?.storage);
  if (!store || !employeeId || !formKey) return;
  try {
    store.removeItem(draftStorageKey(employeeId, formKey));
  } catch {
    // abaikan
  }
}

/** Hapus semua draf milik Crustea Portal di perangkat ini (dipanggil saat logout). */
export function clearAllDrafts(opts?: { storage?: StorageLike }): number {
  const store = getStorage(opts?.storage);
  if (!store) return 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
    return keys.length;
  } catch {
    return 0;
  }
}

/** Format singkat waktu simpan draf untuk ditampilkan di pita pemberitahuan. */
export function formatDraftTime(savedAt: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - savedAt) / 1000));
  if (diffSec < 60) return "baru saja";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} hari lalu`;
}

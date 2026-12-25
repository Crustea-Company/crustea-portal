// Penyimpanan filter terakhir per halaman di browser (localStorage)
// agar karyawan tidak perlu menyetel ulang filter yang sama setiap hari.

import type { StorageLike } from "@/lib/draft-storage";

export const FILTER_STORAGE_PREFIX = "crustea:filters:v1:";

type StoredFilter<T> = {
  v: 1;
  savedAt: number;
  data: T;
};

function getStorage(custom?: StorageLike): StorageLike | null {
  if (custom) return custom;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function filterStorageKey(pageKey: string): string {
  return `${FILTER_STORAGE_PREFIX}${pageKey}`;
}

export function savePageFilters<T>(
  pageKey: string,
  data: T,
  opts?: { storage?: StorageLike; nowMs?: number },
): boolean {
  const store = getStorage(opts?.storage);
  if (!store || !pageKey) return false;
  try {
    const payload: StoredFilter<T> = {
      v: 1,
      savedAt: opts?.nowMs ?? Date.now(),
      data,
    };
    store.setItem(filterStorageKey(pageKey), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadPageFilters<T>(
  pageKey: string,
  opts?: { storage?: StorageLike },
): Partial<T> | null {
  const store = getStorage(opts?.storage);
  if (!store || !pageKey) return null;
  const fullKey = filterStorageKey(pageKey);
  try {
    const raw = store.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredFilter<T>>;
    if (parsed.v !== 1 || !parsed.data || typeof parsed.data !== "object") {
      store.removeItem(fullKey);
      return null;
    }
    return parsed.data as Partial<T>;
  } catch {
    try {
      store.removeItem(fullKey);
    } catch {
      // abaikan
    }
    return null;
  }
}

export function clearPageFilters(pageKey: string, opts?: { storage?: StorageLike }): void {
  const store = getStorage(opts?.storage);
  if (!store || !pageKey) return;
  try {
    store.removeItem(filterStorageKey(pageKey));
  } catch {
    // abaikan
  }
}

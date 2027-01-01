"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearDraft, loadDraft, saveDraft } from "./draft-storage";

/**
 * Hook Auto-save draf ke localStorage browser (per karyawan & per form).
 * - Aman untuk SSR Next.js: membaca draf hanya setelah mount di browser.
 * - Debounce 450 ms agar tidak berat saat mengetik cepat di HP.
 * - Tidak menyimpan jika `hasContent(value)` bernilai false (jika kosong, draf lama dibersihkan).
 */
export function useFormDraft<T>({
  employeeId,
  formKey,
  enabled = true,
  value,
  hasContent,
  onRestore,
}: {
  employeeId: string;
  formKey: string;
  enabled?: boolean;
  value: T;
  hasContent: (v: T) => boolean;
  onRestore: (draft: T) => void;
}) {
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const hydratedRef = useRef(false);
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const hasContentRef = useRef(hasContent);
  hasContentRef.current = hasContent;
  const valueRef = useRef(value);
  valueRef.current = value;

  // 1. Pulihkan draf sekali saat form dimuat (hanya di browser & bila enabled).
  useEffect(() => {
    hydratedRef.current = false;
    setRestoredAt(null);
    setLastSavedAt(null);
    if (!enabled || !employeeId || !formKey) {
      hydratedRef.current = true;
      return;
    }
    const found = loadDraft<T>(employeeId, formKey);
    if (found && hasContentRef.current(found.data)) {
      onRestoreRef.current(found.data);
      setRestoredAt(found.savedAt);
      setLastSavedAt(found.savedAt);
    }
    hydratedRef.current = true;
  }, [employeeId, formKey, enabled]);

  // 2. Simpan otomatis (debounced) setiap kali isian berubah setelah ter-hidrasi.
  useEffect(() => {
    if (!enabled || !hydratedRef.current || !employeeId || !formKey) return;
    const timer = window.setTimeout(() => {
      if (hasContentRef.current(value)) {
        const now = Date.now();
        if (saveDraft(employeeId, formKey, value, { nowMs: now })) {
          setLastSavedAt(now);
        }
      } else {
        clearDraft(employeeId, formKey);
        setLastSavedAt(null);
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [employeeId, formKey, enabled, value]);

  const saveNow = useCallback((): boolean => {
    if (!enabled || !employeeId || !formKey) return false;
    if (!hasContentRef.current(valueRef.current)) return false;
    const now = Date.now();
    const ok = saveDraft(employeeId, formKey, valueRef.current, { nowMs: now });
    if (ok) setLastSavedAt(now);
    return ok;
  }, [employeeId, formKey, enabled]);

  const discard = useCallback(
    (resetFn?: () => void) => {
      if (employeeId && formKey) clearDraft(employeeId, formKey);
      setRestoredAt(null);
      setLastSavedAt(null);
      resetFn?.();
    },
    [employeeId, formKey],
  );

  const clear = useCallback(() => {
    if (employeeId && formKey) clearDraft(employeeId, formKey);
    setRestoredAt(null);
    setLastSavedAt(null);
  }, [employeeId, formKey]);

  return { restoredAt, lastSavedAt, saveNow, discard, clear };
}

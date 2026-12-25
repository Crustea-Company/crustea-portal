// Notifikasi singkat (toast) ringan berbasis event browser agar komponen mana saja
// bisa menampilkan umpan balik instan tanpa perlu membungkus Context baru.

export type ToastVariant = "success" | "info" | "error";

export type ToastPayload = {
  id: string;
  message: string;
  variant: ToastVariant;
  durationMs: number;
};

export const TOAST_EVENT = "crustea:toast";

let seq = 0;

export function showToast(
  message: string,
  opts?: { variant?: ToastVariant; durationMs?: number },
): void {
  if (typeof window === "undefined" || !message.trim()) return;
  seq += 1;
  const detail: ToastPayload = {
    id: `t-${Date.now()}-${seq}`,
    message: message.trim(),
    variant: opts?.variant ?? "success",
    durationMs: opts?.durationMs ?? 2800,
  };
  try {
    window.dispatchEvent(new CustomEvent<ToastPayload>(TOAST_EVENT, { detail }));
  } catch {
    // abaikan di lingkungan tanpa CustomEvent
  }
}

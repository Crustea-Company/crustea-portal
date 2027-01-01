// Format tampilan gaya Indonesia.

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

// "2026-10-26" -> "26 Okt 2026"
export function formatDate(date: string | null | undefined): string {
  if (!date) return "-";
  return dateFormatter.format(new Date(`${date}T00:00:00Z`));
}

const dateLongFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

// "2027-01-04" -> "Senin, 4 Jan 2027"
export function formatDateLong(date: string | null | undefined): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return dateLongFormatter.format(d);
}

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

// Waktu lengkap dalam WIB, mis. "26 Okt 2026 14.05"
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  return dateTimeFormatter.format(new Date(value)).replace(",", "");
}

// Tanggal hari ini di zona waktu WIB, format "YYYY-MM-DD".
export function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
    new Date(),
  );
}

// 1234567 -> "1.234.567"
export function formatNumber(n: number): string {
  return new Intl.NumberFormat("id-ID").format(n);
}

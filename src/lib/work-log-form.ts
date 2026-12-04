// Pemeriksaan isian form Log Kerja (catat baru, ubah, dan koreksi admin).
// Database ikut menjaga batas yang sama (migrasi 064): tanggal masa depan dan total per tanggal.

/** Total semua log satu karyawan di satu tanggal paling banyak 24 jam (keputusan Athar 4 Des 2026, audit S-3). */
export const MAX_DAY_MINUTES = 24 * 60;

export type LogValues = { log_date: string; activity: string; minutes: number; proof: string | null };

export function parseLogForm(
  formData: FormData,
  today: string,
): { error: string } | { values: LogValues } {
  const logDate = String(formData.get("log_date") ?? "");
  const activity = String(formData.get("activity") ?? "").trim();
  const proof = String(formData.get("proof") ?? "").trim();
  const hours = Number(formData.get("hours") || 0);
  const mins = Number(formData.get("minutes") || 0);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(logDate)) return { error: "Tanggal belum diisi." };
  if (logDate > today) return { error: "Tanggal tidak boleh di masa depan." };
  if (!activity) return { error: "Aktivitas belum diisi." };
  if (!Number.isInteger(hours) || hours < 0) {
    return { error: "Jam harus bilangan bulat 0 atau lebih." };
  }
  if (!Number.isInteger(mins) || mins < 0 || mins > 59) {
    return { error: "Menit harus bilangan bulat 0-59." };
  }
  const minutes = hours * 60 + mins;
  if (minutes <= 0) return { error: "Durasi harus lebih dari 0." };
  if (minutes > MAX_DAY_MINUTES) {
    return { error: "Durasi tidak boleh lebih dari 24 jam. Catat per tanggal pekerjaan." };
  }

  return { values: { log_date: logDate, activity, minutes, proof: proof || null } };
}

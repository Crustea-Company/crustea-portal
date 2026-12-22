import type { Employee } from "@/lib/auth";
import type { Sprint } from "@/lib/tasks";

const BULAN_SINGKAT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

function parseYmd(ymd: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

function addDaysYmd(ymd: string, days: number): string {
  const p = parseYmd(ymd);
  if (!p) return ymd;
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return dt.toISOString().slice(0, 10);
}

function weekOfMonth(day: number): number {
  return Math.max(1, Math.min(5, Math.ceil(day / 7)));
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// Sarankan nama periode bi-weekly berformat "Des 26 · W3–W4" dari rentang tanggal mulai & selesai.
export function suggestBiweeklyName(startDate?: string | null, endDate?: string | null): string {
  const s = startDate ? parseYmd(startDate) : null;
  const e = endDate ? parseYmd(endDate) : null;
  if (!s && !e) return "";
  if (s && !e) {
    const w = weekOfMonth(s.d);
    return `${BULAN_SINGKAT[s.m - 1]} ${String(s.y).slice(-2)} · W${w}`;
  }
  if (!s && e) {
    const w = weekOfMonth(e.d);
    return `${BULAN_SINGKAT[e.m - 1]} ${String(e.y).slice(-2)} · W${w}`;
  }

  const start = s!;
  const end = e!;
  const sameMonth = start.y === end.y && start.m === end.m;

  if (sameMonth) {
    const w1 = weekOfMonth(start.d);
    // Tanggal 29-31 dalam siklus paruh kedua bulan (mulai tgl >= 15) cukup disebut W4 agar tetap rapi "W3–W4".
    const rawW2 = weekOfMonth(end.d);
    const w2 = start.d >= 15 && rawW2 === 5 ? 4 : rawW2;
    const label = `${BULAN_SINGKAT[start.m - 1]} ${String(start.y).slice(-2)}`;
    return w1 === w2 ? `${label} · W${w1}` : `${label} · W${w1}–W${w2}`;
  }

  // Lintas bulan: hitung hari di bulan awal vs bulan akhir.
  const daysInStartMonth = daysInMonth(start.y, start.m) - start.d + 1;
  const daysInEndMonth = end.d;

  if (daysInEndMonth >= daysInStartMonth) {
    // Mayoritas di bulan akhir (mis. 29 Des – 11 Jan -> Jan 27 · W1–W2).
    const wEnd = Math.min(4, Math.max(1, weekOfMonth(end.d)));
    const label = `${BULAN_SINGKAT[end.m - 1]} ${String(end.y).slice(-2)}`;
    return wEnd <= 1 ? `${label} · W1` : `${label} · W1–W${wEnd}`;
  }

  // Mayoritas di bulan awal (mis. 18 Des – 1 Jan -> Des 26 · W3–W4).
  const w1 = Math.min(4, weekOfMonth(start.d));
  const label = `${BULAN_SINGKAT[start.m - 1]} ${String(start.y).slice(-2)}`;
  return w1 >= 4 ? `${label} · W4` : `${label} · W${w1}–W4`;
}

// Hitung saran periode bi-weekly (14 hari) berikutnya setelah periode terakhir.
export function nextBiweeklyPeriod(
  sprints: Sprint[],
  today: string,
): { start_date: string; end_date: string; name: string } {
  const withEnd = sprints
    .filter((s) => s.end_date)
    .sort((a, b) => (b.end_date ?? "").localeCompare(a.end_date ?? ""));
  const start_date = withEnd[0]?.end_date ? addDaysYmd(withEnd[0].end_date, 1) : today;
  const end_date = addDaysYmd(start_date, 13);
  return {
    start_date,
    end_date,
    name: suggestBiweeklyName(start_date, end_date),
  };
}

// Hak kelola jadwal periode (Admin selalu bisa; CEO juga bisa setelah migrasi 117 dijalankan).
export function canManagePeriods(me: Pick<Employee, "app_role">): boolean {
  return me.app_role === "admin" || me.app_role === "ceo";
}

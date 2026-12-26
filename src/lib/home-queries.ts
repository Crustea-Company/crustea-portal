// Query bersama per-request untuk Beranda agar ReminderBrief & AttentionPanel
// tidak mengambil tabel yang sama (requests & tasks) dua kali dalam satu kali muat halaman.
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { REQUEST_COLUMNS, type RequestRow } from "@/lib/requests";
import { addDays, SOON_WINDOW_DAYS } from "@/lib/reminder-brief";
import { weekRange } from "@/lib/ats";
import type { TaskStatus } from "@/lib/tasks";

export type HomeDueTaskRow = {
  id: string;
  code: string | null;
  dept_code: string;
  title: string;
  status: TaskStatus;
  deadline: string | null;
  task_people: { employee_id: string; role: "pic" | "support" }[];
};

/** Batas tanggal tugas tertinggi yang dibutuhkan Beranda (maks antara H+3 Reminder dan akhir minggu). */
export function homeDueTaskBound(today: string): string {
  const soonEnd = addDays(today, SOON_WINDOW_DAYS);
  const weekEnd = weekRange(today).end;
  return soonEnd >= weekEnd ? soonEnd : weekEnd;
}

/** Daftar pengajuan aktif (di-cache per request untuk dipakai bersama ReminderBrief & AttentionPanel). */
export const getCachedOpenRequests = cache(
  async (): Promise<{ data: RequestRow[] | null; error: { message: string } | null }> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("requests")
      .select(REQUEST_COLUMNS)
      .not("status", "in", "(draft,completed,rejected)")
      .order("status_since");
    return { data: (data as unknown as RequestRow[] | null) ?? null, error };
  },
);

/** Daftar tugas belum selesai hingga batas tanggal Beranda (di-cache per request). */
export const getCachedDueTasks = cache(
  async (maxDate: string): Promise<{ data: HomeDueTaskRow[] | null; error: { message: string } | null }> => {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("tasks")
      .select("id, code, dept_code, title, status, deadline, task_people(employee_id, role)")
      .neq("status", "done")
      .not("deadline", "is", null)
      .lte("deadline", maxDate)
      .order("deadline");
    return { data: (data as unknown as HomeDueTaskRow[] | null) ?? null, error };
  },
);

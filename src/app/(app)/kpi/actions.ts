"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { friendlySupabaseError } from "@/lib/supabase-error";
import { isIsoDate } from "@/lib/travel";
import { getCurrentEmployee } from "@/lib/auth";
import { DEPT_ORDER, KPI_COLUMNS, TARGET_DIVISIONS, canEditKpi, canManageKpi, type KpiItem, type KpiRealization } from "@/lib/kpi";
import { rowValues, sameValue, type ApplyResult } from "@/lib/bulk-sheet";
import { KH, kpiSheetDef, type KpiSheetOp, type KpiSheetRow } from "@/lib/bulk-kpi";
import { kpiItemRecordUuid, type ModuleAttachmentInput } from "@/lib/module-attachments";
import {
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";

type Result = { ok: true } | { ok: false; message: string };

const denied = (err: { message?: string | null; code?: string | null } | string) => {
  const raw = typeof err === "string" ? err : (err.message ?? "");
  if (raw.includes("row-level")) return "Anda tidak berhak mengubah data ini.";
  return friendlySupabaseError(err, "Gagal memproses perubahan KPI. Silakan coba lagi.");
};

// Centang selesai & catatan realisasi (PIC, head departemen, admin, CEO; dicek database).
export async function updateKpiItem(id: number, isDone: boolean, note: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_kpi_item", { p_id: id, p_is_done: isDone, p_note: note });
  if (error) return { ok: false, message: denied(error) };
  revalidatePath("/kpi");
  return { ok: true };
}

// Angka realisasi per kuartal (siapa pun yang boleh mencentang item; dicek database). value null = hapus.
export async function setKpiRealization(id: number, year: number, quarter: number, value: number | null, note: string): Promise<Result> {
  if (value != null && (!Number.isFinite(value) || value < 0)) return { ok: false, message: "Angka realisasi tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_kpi_realization", { p_id: id, p_year: year, p_quarter: quarter, p_value: value, p_note: note });
  if (error) return { ok: false, message: denied(error) };
  revalidatePath("/kpi");
  return { ok: true };
}

// Simpan bukti file Google Drive / link pada item KPI (hak ubah sama dengan update_kpi_item).
export async function saveKpiAttachments(kpiId: number, list: ModuleAttachmentInput[]): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const check = await precheckModuleAttachments(list, me.id);
  if (!check.ok) return check;

  const supabase = await createClient();
  const { data: kpiRow } = await supabase
    .from("kpi_items")
    .select("id, dept_code, objective_code, item, pic_type, pic_id")
    .eq("id", kpiId)
    .maybeSingle();
  if (!kpiRow) return { ok: false, message: "Item KPI tidak ditemukan." };

  const editable = canEditKpi(me, {
    dept_code: kpiRow.dept_code as string,
    pic_type: kpiRow.pic_type as "person" | "department",
    pic_id: (kpiRow.pic_id as string | null) ?? null,
  });
  if (!editable) return { ok: false, message: "Anda tidak berhak mengubah lampiran item KPI ini." };

  const folderTitle =
    [kpiRow.dept_code, kpiRow.objective_code, kpiRow.item].filter(Boolean).join(" - ") || `KPI ${kpiId}`;
  const syncRes = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "kpi",
    recordId: kpiItemRecordUuid(kpiId),
    purpose: "proof",
    list,
    replace: true,
    folderTitle,
  });
  if (!syncRes.ok) return syncRes;

  revalidatePath("/kpi");
  revalidatePath(`/kpi/${kpiId}/lampiran`);
  return { ok: true };
}

// ---------- Tambah / ubah / hapus item KPI (admin, CEO, head departemen item; aturan database write_kpi) ----------

export type KpiInput = {
  objective_code: string;
  objective: string;
  dept_code: string;
  item: string;
  pic_type: "person" | "department";
  pic_id: string;
  target_value: number | null;
  target_unit: string;
  target_period: "" | "quarter" | "year";
  target_weeks: string;
  program_id: string; // "" = tanpa program
  alloc_label: string; // "" = realisasi diketik manual
};

export async function saveKpiItem(input: KpiInput, id: number | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!DEPT_ORDER.includes(input.dept_code)) return { ok: false, message: "Pilih departemen." };
  if (!canManageKpi(me, input.dept_code)) return { ok: false, message: "Hanya admin, CEO, dan head departemen ini yang boleh mengatur item KPI." };
  if (!input.objective_code.trim() || !input.objective.trim()) return { ok: false, message: "Kode dan nama objective wajib diisi." };
  if (!input.item.trim()) return { ok: false, message: "Item KPI belum diisi." };
  if (input.pic_type === "person" && !input.pic_id) return { ok: false, message: "Pilih PIC." };
  if (input.target_value != null && (!Number.isFinite(input.target_value) || input.target_value < 0)) {
    return { ok: false, message: "Target tidak valid." };
  }
  const weeks = input.target_weeks.replace(/\s+/g, "");
  if (weeks && !/^\d{1,2}-W\d(;\d{1,2}-W\d)*$/i.test(weeks)) return { ok: false, message: "Format minggu target: 9-W1;9-W2 (bulan-minggu)." };
  const row = {
    objective_code: input.objective_code.trim(),
    objective: input.objective.trim(),
    dept_code: input.dept_code,
    item: input.item.trim(),
    pic_type: input.pic_type,
    pic_id: input.pic_type === "person" ? input.pic_id : null,
    target_value: input.target_value,
    target_unit: input.target_unit.trim() || null,
    target_period: input.target_period || null,
    target_weeks: weeks.toUpperCase() || null,
    program_id: null,
    project_id: input.program_id || null,
    alloc_label: input.alloc_label.trim() || null,
    updated_at: new Date().toISOString(),
    updated_by: me.id,
  };
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("kpi_items").update(row).eq("id", id).select("id")
    : await supabase.from("kpi_items").insert(row).select("id");
  if (error) return { ok: false, message: denied(error) };
  if (!data?.length) return { ok: false, message: "Anda tidak berhak mengubah item KPI ini." };
  revalidatePath("/kpi");
  return { ok: true };
}

export async function deleteKpiItem(id: number): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("kpi_items").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: denied(error) };
  if (!data?.length) return { ok: false, message: "Anda tidak berhak menghapus item KPI ini." };
  await trashModuleAttachmentsForRecord("kpi", kpiItemRecordUuid(id));
  revalidatePath("/kpi");
  return { ok: true };
}

// ---------- Pendapatan (F&A, admin, CEO) ----------

export type RevenueInput = {
  revenue_date: string;
  amount: number;
  allocation: string; // "" = belum dipilih
  status: "paid" | "unpaid";
  description: string;
};

export async function saveRevenue(input: RevenueInput, id: string | null): Promise<Result> {
  if (!isIsoDate(input.revenue_date)) return { ok: false, message: "Tanggal belum diisi." };
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) return { ok: false, message: "Nilai belum diisi." };
  if (input.status !== "paid" && input.status !== "unpaid") return { ok: false, message: "Pilih status." };
  if (!input.description.trim()) return { ok: false, message: "Keterangan belum diisi." };
  const row = {
    revenue_date: input.revenue_date,
    amount: input.amount,
    allocation: input.allocation.trim() || null,
    status: input.status,
    description: input.description.trim(),
  };
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("revenues").update(row).eq("id", id).select("id")
    : await supabase.from("revenues").insert(row).select("id");
  if (error) return { ok: false, message: denied(error) };
  if (!data?.length) return { ok: false, message: "Anda tidak berhak mencatat pendapatan." };
  revalidatePath("/kpi/target");
  return { ok: true };
}

export async function deleteRevenue(id: string): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("revenues").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: denied(error) };
  if (!data?.length) return { ok: false, message: "Anda tidak berhak menghapus pendapatan." };
  revalidatePath("/kpi/target");
  return { ok: true };
}

// ---------- Target kuartal (admin, CEO) ----------

export type SourceInput = {
  id: number | null;
  name: string;
  division: string;
  weight: number | null; // persen
  target_amount: number | null; // target alokasi tetap (Rp), menggantikan bobot x total
  alloc_label: string;
  from_sales: boolean;
  strategies: {
    id: number | null;
    strategy: string;
    projection: number;
    note: string;
    realization: number | null;
    realization_note: string;
  }[];
};

export type TargetInput = { total: number; notes: string; sources: SourceInput[] };

function checkTarget(input: TargetInput): string | null {
  if (!Number.isSafeInteger(input.total) || input.total < 0) return "Target total tidak valid.";
  const labels = new Set<string>();
  for (const s of input.sources) {
    if (!s.name.trim()) return "Nama sumber belum diisi.";
    if (!(TARGET_DIVISIONS as readonly string[]).includes(s.division)) return `Divisi PIC untuk "${s.name}" belum dipilih.`;
    if (s.weight != null && (!Number.isFinite(s.weight) || s.weight < 0 || s.weight > 100)) return `Bobot "${s.name}" harus 0-100%.`;
    if (s.target_amount != null && (!Number.isSafeInteger(s.target_amount) || s.target_amount < 0)) return `Target alokasi "${s.name}" tidak valid.`;
    const label = (s.alloc_label.trim() || s.name.trim()).toLowerCase();
    if (labels.has(label)) return `Label alokasi "${label}" dipakai dua kali.`;
    labels.add(label);
    for (const g of s.strategies) {
      if (!g.strategy.trim()) return `Nama strategi di "${s.name}" belum diisi.`;
      if (!Number.isSafeInteger(g.projection) || g.projection < 0) return `Proyeksi di "${s.name}" tidak valid.`;
      if (g.realization != null && (!Number.isSafeInteger(g.realization) || g.realization < 0)) return `Realisasi di "${s.name}" tidak valid.`;
    }
  }
  if (input.sources.filter((s) => s.from_sales).length > 1) return "Hanya satu sumber yang boleh mengambil data Penjualan.";
  return null;
}

// Simpan seluruh isi satu kuartal: total, sumber, strategi. Yang dihapus dari form ikut dihapus.
export async function saveTarget(targetId: number, input: TargetInput): Promise<Result> {
  const err = checkTarget(input);
  if (err) return { ok: false, message: err };
  const supabase = await createClient();

  const { data: t, error: tErr } = await supabase
    .from("quarter_targets")
    .update({ total: input.total, notes: input.notes.trim() || null })
    .eq("id", targetId)
    .select("id");
  if (tErr) return { ok: false, message: denied(tErr) };
  if (!t?.length) return { ok: false, message: "Hanya admin dan CEO yang boleh mengubah target." };

  const { data: existing } = await supabase.from("target_sources").select("id").eq("target_id", targetId);
  const keep = new Set(input.sources.flatMap((s) => (s.id ? [s.id] : [])));
  const drop = (existing ?? []).map((r) => r.id as number).filter((id) => !keep.has(id));
  if (drop.length) {
    const { error } = await supabase.from("target_sources").delete().in("id", drop);
    if (error) return { ok: false, message: denied(error) };
  }
  // Lepas tanda from_sales dulu supaya indeks unik tidak bentrok saat dipindah ke sumber lain.
  await supabase.from("target_sources").update({ from_sales: false }).eq("target_id", targetId);

  for (const [i, s] of input.sources.entries()) {
    const row = {
      target_id: targetId,
      name: s.name.trim(),
      division: s.division,
      weight: s.weight,
      target_amount: s.target_amount,
      alloc_label: s.alloc_label.trim() || s.name.trim(),
      from_sales: s.from_sales,
      sort: i + 1,
    };
    const res = s.id
      ? await supabase.from("target_sources").update(row).eq("id", s.id).select("id").single()
      : await supabase.from("target_sources").insert(row).select("id").single();
    if (res.error) return { ok: false, message: denied(res.error) };
    const sourceId = res.data.id as number;

    const { data: oldG } = await supabase.from("target_strategies").select("id").eq("source_id", sourceId);
    const keepG = new Set(s.strategies.flatMap((g) => (g.id ? [g.id] : [])));
    const dropG = (oldG ?? []).map((r) => r.id as number).filter((id) => !keepG.has(id));
    if (dropG.length) await supabase.from("target_strategies").delete().in("id", dropG);
    for (const [j, g] of s.strategies.entries()) {
      const gRow = {
        source_id: sourceId,
        strategy: g.strategy.trim(),
        projection: g.projection,
        note: g.note.trim() || null,
        realization: g.realization,
        realization_note: g.realization_note.trim() || null,
        sort: j + 1,
      };
      const gRes = g.id
        ? await supabase.from("target_strategies").update(gRow).eq("id", g.id)
        : await supabase.from("target_strategies").insert(gRow);
      if (gRes.error) return { ok: false, message: denied(gRes.error) };
    }
  }
  revalidatePath("/kpi/target");
  return { ok: true };
}

// Kuartal baru: sumber, bobot, dan strategi disalin dari kuartal terakhir (proyeksi, realisasi, dan target tetap dikosongkan).
export async function createQuarter(year: number, quarter: number, total: number): Promise<Result & { id?: number }> {
  if (!Number.isInteger(year) || year < 2024 || year > 2100 || ![1, 2, 3, 4].includes(quarter)) {
    return { ok: false, message: "Tahun/kuartal tidak valid." };
  }
  if (!Number.isSafeInteger(total) || total < 0) return { ok: false, message: "Target total tidak valid." };
  const supabase = await createClient();
  const { data: prev } = await supabase
    .from("quarter_targets")
    .select("id")
    .order("year", { ascending: false })
    .order("quarter", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: t, error } = await supabase.from("quarter_targets").insert({ year, quarter, total }).select("id").single();
  if (error) {
    if (error.code === "23505") return { ok: false, message: `Target Q${quarter} ${year} sudah ada.` };
    return { ok: false, message: denied(error.message) };
  }
  if (prev) {
    const { data: sources } = await supabase
      .from("target_sources")
      .select("name, division, weight, alloc_label, from_sales, sort, target_strategies(strategy, note, sort)")
      .eq("target_id", prev.id);
    for (const s of sources ?? []) {
      const { target_strategies: strategies, ...rest } = s as typeof s & { target_strategies: { strategy: string; note: string | null; sort: number }[] };
      const { data: ns } = await supabase.from("target_sources").insert({ ...rest, target_id: t.id }).select("id").single();
      if (ns && strategies.length) {
        await supabase.from("target_strategies").insert(strategies.map((g) => ({ ...g, source_id: ns.id, projection: 0 })));
      }
    }
  }
  revalidatePath("/kpi/target");
  return { ok: true, id: t.id as number };
}

// ---------- Impor Excel: realisasi KPI satu kuartal (ekspor-ubah-impor massal) ----------
// Memakai aksi yang sama dengan tombol di halaman KPI (set_kpi_realization / update_kpi_item); hak akses dijaga database.
// Item KPI tidak bisa ditambah/dihapus lewat file.

const validQuarter = (year: number, quarter: number) => Number.isInteger(year) && year >= 2024 && year <= 2100 && [1, 2, 3, 4].includes(quarter);

// Nilai terkini item + realisasi kuartal itu (untuk mendeteksi bentrok).
export async function fetchKpiForSheet(ids: number[], year: number, quarter: number): Promise<{ ok: true; rows: KpiSheetRow[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!validQuarter(year, quarter)) return { ok: false, message: "Kuartal tidak valid." };
  const list = [...new Set(ids.filter((n) => Number.isInteger(n)))];
  if (list.length > 1000) return { ok: false, message: "Terlalu banyak baris." };
  const supabase = await createClient();
  const items: KpiItem[] = [];
  const reals: KpiRealization[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100);
    const [a, b] = await Promise.all([
      supabase.from("kpi_items").select(KPI_COLUMNS).in("id", part),
      supabase.from("kpi_realizations").select("kpi_id, year, quarter, value, note").in("kpi_id", part).eq("year", year).eq("quarter", quarter),
    ]);
    if (a.error) return { ok: false, message: friendlySupabaseError(a.error, "Gagal memuat KPI.") };
    if (b.error) return { ok: false, message: friendlySupabaseError(b.error, "Gagal memuat realisasi KPI.") };
    items.push(...(a.data as unknown as KpiItem[]));
    reals.push(...((b.data ?? []) as KpiRealization[]));
  }
  const realOf = new Map(reals.map((r) => [r.kpi_id, r]));
  return { ok: true, rows: items.map((item) => ({ item, real: realOf.get(item.id) ?? null })) };
}

export async function applyKpiSheet(year: number, quarter: number, ops: KpiSheetOp[]): Promise<{ ok: true; results: ApplyResult[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!validQuarter(year, quarter)) return { ok: false, message: "Kuartal tidak valid." };
  if (ops.length > 25) return { ok: false, message: "Terlalu banyak sekaligus (maks. 25 per kiriman)." };
  const cur = await fetchKpiForSheet(ops.map((o) => o.id), year, quarter);
  if (!cur.ok) return cur;
  const def = kpiSheetDef({ year, quarter });
  const byId = new Map(cur.rows.map((r) => [r.item.id, r]));
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";

  const results = await Promise.all(
    ops.map(async (op): Promise<ApplyResult> => {
      const res = (status: ApplyResult["status"], message: string): ApplyResult => ({ id: String(op.id), line: op.line, label: op.label, status, message });
      try {
        const row = byId.get(op.id);
        if (!row) return res("skipped", "Item KPI sudah tidak ada atau tidak bisa Anda lihat.");
        const v = rowValues(def, row);
        for (const ch of op.changes) {
          if (!sameValue(kindOf(ch.col), v[ch.col] ?? "", ch.from)) return res("skipped", `Bentrok: kolom ${ch.col} sudah berubah di aplikasi sejak pratinjau.`);
        }
        for (const ch of op.changes) v[ch.col] = ch.to;
        const touched = new Set(op.changes.map((c) => c.col));
        const done: string[] = [];
        const rightsOrFail = (message: string) => res(message.includes("tidak berhak") ? "skipped" : "failed", done.length ? `${message} (sebagian sudah tersimpan: ${done.join(", ")}.)` : message);

        if (touched.has(KH.value) || touched.has(KH.valueNote)) {
          const raw = (v[KH.value] ?? "").trim();
          const value = raw === "" ? null : Number(raw);
          if (value == null && (v[KH.valueNote] ?? "").trim()) return res("failed", "Keterangan realisasi tidak bisa diisi tanpa angka Realisasi.");
          const r = await setKpiRealization(op.id, year, quarter, value, (v[KH.valueNote] ?? "").trim());
          if (!r.ok) return rightsOrFail(r.message);
          done.push("realisasi");
        }
        if (touched.has(KH.done) || touched.has(KH.note)) {
          const r = await updateKpiItem(op.id, v[KH.done] === "Ya", (v[KH.note] ?? "").trim());
          if (!r.ok) return rightsOrFail(r.message);
          done.push("selesai/catatan");
        }
        return res("ok", "Diubah.");
      } catch (e) {
        return res("failed", friendlySupabaseError(e instanceof Error ? e.message : null, "Kesalahan tak terduga."));
      }
    }),
  );
  revalidatePath("/kpi");
  return { ok: true, results };
}

"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import { rateInputFromValues, rateRow, rateSheetDef, type RateInput, type RateSheetOp } from "@/lib/bulk-rates";
import type { ShippingRate } from "@/lib/shipments";

type SimpleResult = { ok: true } | { ok: false; message: string };
type RateRow = ShippingRate & { checked_on: string | null };

const RIGHTS = "Hanya TechOps, F&A, admin, dan CEO yang bisa mengubah tarif ongkir.";
const friendly = (msg: string) => (msg.includes("row-level") || msg.includes("permission") ? RIGHTS : msg);

function revalidate() {
  revalidatePath("/pengiriman/ongkir");
  revalidatePath("/pengiriman/baru");
}

const toRate = (r: Record<string, unknown>): RateRow => ({
  ...(r as unknown as RateRow),
  price: Number(r.price),
  final_price: Number(r.final_price),
  discount: r.discount === null ? null : Number(r.discount),
});

// Tambah tarif (id = null) atau ubah tarif.
export async function saveRate(input: RateInput, id: number | null): Promise<SimpleResult> {
  const checked = rateRow(input);
  if ("problem" in checked) return { ok: false, message: checked.problem };
  const supabase = await createClient();
  const q = id
    ? supabase.from("shipping_rates").update(checked.row).eq("id", id).select("id")
    : supabase.from("shipping_rates").insert(checked.row).select("id");
  const { data, error } = await q;
  if (error) return { ok: false, message: friendly(error.message) };
  if (!data?.length) return { ok: false, message: RIGHTS };
  revalidate();
  return { ok: true };
}

export async function deleteRate(id: number): Promise<SimpleResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("shipping_rates").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendly(error.message) };
  if (!data?.length) return { ok: false, message: RIGHTS };
  revalidate();
  return { ok: true };
}

// ---------- Impor Excel ----------

export async function fetchRatesForSheet(ids: number[]): Promise<{ ok: true; rates: RateRow[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const list = [...new Set(ids.filter((n) => Number.isInteger(n)))];
  const supabase = await createClient();
  const rates: RateRow[] = [];
  for (let i = 0; i < list.length; i += 200) {
    const { data, error } = await supabase.from("shipping_rates").select("*").in("id", list.slice(i, i + 200));
    if (error) return { ok: false, message: `Gagal memuat tarif: ${error.message}` };
    rates.push(...(data as Record<string, unknown>[]).map(toRate));
  }
  return { ok: true, rates };
}

export async function applyRateSheet(ops: RateSheetOp[]): Promise<{ ok: true; results: ApplyResult[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (ops.length > 25) return { ok: false, message: "Terlalu banyak sekaligus (maks. 25 per kiriman)." };
  const def = rateSheetDef();
  const cur = await fetchRatesForSheet(ops.filter((o) => o.id).map((o) => Number(o.id)));
  if (!cur.ok) return cur;
  const byId = new Map(cur.rates.map((r) => [String(r.id), r]));
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";
  const supabase = await createClient();

  const results = await Promise.all(
    ops.map(async (op): Promise<ApplyResult> => {
      const res = (status: ApplyResult["status"], message: string): ApplyResult => ({ id: op.id, line: op.line, label: op.label, status, message });
      try {
        let v: RowValues;
        if (op.op === "add") {
          v = {};
          for (const c of def.columns) v[c.header] = "";
        } else {
          const row = byId.get(op.id);
          if (!row) return res("skipped", "Tarif sudah tidak ada.");
          v = rowValues(def, row);
          if (op.op === "delete") {
            const changed = op.baseline
              ? def.columns.filter((c) => !c.readOnly && !sameValue(c.kind, v[c.header] ?? "", op.baseline![c.header] ?? ""))
              : [];
            if (changed.length) return res("skipped", `Bentrok: diubah di aplikasi sejak ekspor (${changed.map((c) => c.header).join(", ")}).`);
            const r = await supabase.from("shipping_rates").delete().eq("id", Number(op.id)).select("id");
            if (r.error) return res("failed", friendly(r.error.message));
            return r.data?.length ? res("ok", "Dihapus.") : res("skipped", RIGHTS);
          }
          const stale = op.changes.find((ch) => !sameValue(kindOf(ch.col), v[ch.col] ?? "", ch.from));
          if (stale) return res("skipped", `Bentrok: kolom ${stale.col} sudah berubah di aplikasi sejak pratinjau.`);
        }
        for (const ch of op.changes) v[ch.col] = ch.to;
        const parsed = rateInputFromValues(v);
        if (!("input" in parsed)) return res("failed", parsed.problems.join(" "));
        const checked = rateRow(parsed.input);
        if ("problem" in checked) return res("failed", checked.problem);
        const q =
          op.op === "add"
            ? supabase.from("shipping_rates").insert(checked.row).select("id")
            : supabase.from("shipping_rates").update(checked.row).eq("id", Number(op.id)).select("id");
        const r = await q;
        if (r.error) return res(r.error.message.includes("row-level") ? "skipped" : "failed", friendly(r.error.message));
        if (!r.data?.length) return res("skipped", RIGHTS);
        return res("ok", op.op === "add" ? "Ditambahkan." : "Diubah.");
      } catch (e) {
        return res("failed", e instanceof Error ? e.message : "Kesalahan tak terduga.");
      }
    }),
  );
  revalidate();
  return { ok: true, results };
}

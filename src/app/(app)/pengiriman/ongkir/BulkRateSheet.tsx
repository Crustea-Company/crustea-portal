"use client";

import { useMemo } from "react";
import BulkSheetButtons, { type BulkModule } from "@/components/bulk/BulkSheetButtons";
import { buildWorkbook, diffRows, parseWorkbook, rowValues, type ApplyResult, type DiffItem, type RowValues } from "@/lib/bulk-sheet";
import { rateSheetDef, type RateSheetOp } from "@/lib/bulk-rates";
import type { ShippingRate } from "@/lib/shipments";
import { download } from "@/lib/xlsx-core";
import { applyRateSheet, fetchRatesForSheet } from "./actions";

const CHUNK = 20; // tarif per kiriman ke server

// Ekspor–ubah–impor massal untuk tabel tarif ongkir. File dibaca di browser; tidak disimpan di server.
export default function BulkRateSheet({
  rates,
  exportedBy,
  today,
}: {
  rates: (ShippingRate & { checked_on: string | null })[];
  exportedBy: string;
  today: string;
}) {
  const sheet = useMemo<BulkModule>(() => {
    const def = rateSheetDef();
    const stamp = () => new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });
    return {
      allowDelete: true,
      async exportFile() {
        const wb = await buildWorkbook(def, rates, { exportedAt: stamp(), exportedBy });
        await download(wb, `tarif-ongkir-${today}.xlsx`);
      },
      async prepare(file) {
        const parsed = await parseWorkbook(def, file);
        const res = await fetchRatesForSheet(parsed.rows.map((r) => Number(r.id)).filter((n) => Number.isInteger(n) && n > 0));
        if (!res.ok) throw new Error(res.message);
        const current = new Map<string, RowValues>(res.rates.map((r) => [String(r.id), rowValues(def, r)]));
        return {
          items: diffRows(def, parsed, current),
          guarded: parsed.original !== null,
          warnings: parsed.warnings.filter((w) => !w.includes("_asal")),
          exportedAt: parsed.meta ? `${parsed.meta.exportedAt} oleh ${parsed.meta.exportedBy}` : undefined,
          baselines: parsed.original,
        };
      },
      async apply(items: DiffItem[], baselines) {
        const ops: RateSheetOp[] = items
          .filter((i) => i.action === "add" || i.action === "update" || i.action === "delete")
          .map((i) => ({
            op: i.action as RateSheetOp["op"],
            id: i.id,
            line: i.line,
            label: i.label,
            changes: i.changes.map(({ col, from, to }) => ({ col, from, to })),
            baseline: i.action === "delete" ? baselines?.get(i.id) : undefined,
          }));
        const results: ApplyResult[] = [];
        for (let k = 0; k < ops.length; k += CHUNK) {
          const res = await applyRateSheet(ops.slice(k, k + CHUNK));
          if (!res.ok) throw new Error(`${res.message} (${results.length} baris sudah diproses sebelumnya.)`);
          results.push(...res.results);
        }
        return results;
      },
    };
  }, [rates, exportedBy, today]);

  return <BulkSheetButtons module={sheet} onApplied={() => window.location.reload()} />;
}

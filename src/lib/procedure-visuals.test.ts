import { describe, expect, it } from "vitest";
import {
  extractProcedureRoles,
  hasProcedureVisuals,
  parseProcedureVisuals,
  stripInternalBlocks,
  stripVisualSyntaxForText,
} from "./procedure-visuals";

const SAMPLE_MD = `
## Tujuan

Penjelasan singkat.

\`\`\`crustea-flow
judul: Alur 8 Tahap
aturan: Satu Order Owner di semua tahap
---
langkah: 1. Order Masuk
pic: Order Owner, Sales
sla: ≤ 4 jam kerja
status: usulan
output: Form order lengkap
isi:
Terima PO dari customer.
---
langkah: 3. Harga & Bayar
pic: Finance, Sales
sla: Quotation ≤ 3 jam
status: berlaku
output: Quotation, Invoice
isi:
Finance membuat quotation.
\`\`\`

\`\`\`crustea-cards
judul: Prioritas Tiket
---
warna: merah
badge: P1 Kritis
judul: Mati Total
pic: Teknologi, Head TO
sla: ≤ 1 jam
isi:
Telepon piket segera.
\`\`\`

\`\`\`crustea-tabs
judul: Jalur Order
---
tab: Langsung
Bayar DP 50%.
---
tab: Program P4G
Sesuai skema hibah.
\`\`\`

\`\`\`crustea-checklist
judul: Cek Awal
catatan: Jangan langsung kirim teknisi.
- Cek kuota SIM
- Cek listrik
\`\`\`

\`\`\`crustea-internal
judul: Catatan Audit
Belum final untuk staf umum.
\`\`\`
`;

describe("parseProcedureVisuals", () => {
  it("memecah markdown dan 5 jenis blok visual dengan benar", () => {
    const segs = parseProcedureVisuals(SAMPLE_MD);
    expect(segs.map((s) => s.type)).toEqual([
      "markdown",
      "flow",
      "cards",
      "tabs",
      "checklist",
      "internal",
    ]);

    const flow = segs[1];
    expect(flow.type).toBe("flow");
    if (flow.type === "flow") {
      expect(flow.title).toBe("Alur 8 Tahap");
      expect(flow.rule).toBe("Satu Order Owner di semua tahap");
      expect(flow.steps).toHaveLength(2);
      expect(flow.steps[0].status).toBe("usulan");
      expect(flow.steps[1].status).toBe("berlaku");
      expect(flow.steps[1].pics).toEqual(["Finance", "Sales"]);
    }

    const checklist = segs[4];
    expect(checklist.type).toBe("checklist");
    if (checklist.type === "checklist") {
      expect(checklist.items).toEqual(["Cek kuota SIM", "Cek listrik"]);
      expect(checklist.note).toBe("Jangan langsung kirim teknisi.");
    }
  });

  it("mengekstrak daftar peran unik untuk filter Peran Saya", () => {
    const segs = parseProcedureVisuals(SAMPLE_MD);
    expect(extractProcedureRoles(segs)).toEqual([
      "Order Owner",
      "Sales",
      "Finance",
      "Teknologi",
      "Head TO",
    ]);
  });

  it("mendeteksi keberadaan blok visual dan menyembunyikan catatan internal di teks cuplikan staf", () => {
    expect(hasProcedureVisuals(SAMPLE_MD)).toBe(true);
    expect(hasProcedureVisuals("## SOP Biasa\nTeks saja.")).toBe(false);

    const staffText = stripVisualSyntaxForText(SAMPLE_MD, false);
    expect(staffText).toContain("Alur 8 Tahap");
    expect(staffText).not.toContain("crustea-flow");
    expect(staffText).not.toContain("Belum final untuk staf umum");

    const managerText = stripVisualSyntaxForText(SAMPLE_MD, true);
    expect(managerText).toContain("Belum final untuk staf umum");

    const publicMd = stripInternalBlocks(SAMPLE_MD);
    expect(publicMd).toContain("```crustea-flow");
    expect(publicMd).toContain("```crustea-cards");
    expect(publicMd).not.toContain("crustea-internal");
    expect(publicMd).not.toContain("Belum final untuk staf umum");
  });
});

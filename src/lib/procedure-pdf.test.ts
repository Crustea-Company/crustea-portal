import { describe, expect, it } from "vitest";
import { buildProcedurePdfFilename, parseMarkdownBlocks, stripInlineMarkdown } from "@/lib/procedure-pdf";

describe("procedure-pdf", () => {
  it("membersihkan format inline Markdown menjadi teks rapi", () => {
    expect(stripInlineMarkdown("**Wajib** buka [Portal](https://internal.crustea.id) dan cek `SOP-01`.")).toBe(
      "Wajib buka Portal dan cek SOP-01.",
    );
    expect(stripInlineMarkdown("![Alur kerja](/prosedur/gambar/alur.png)")).toBe("[Ilustrasi: Alur kerja]");
  });

  it("mengurai heading, daftar, kutipan, dan tabel Markdown secara terstruktur", () => {
    const md = [
      "## Tujuan",
      "Menjaga kualitas operasional.",
      "- Langkah pertama",
      "1. Langkah bernomor",
      "> Catatan penting",
      "| Peran | Tugas |",
      "| --- | --- |",
      "| CA | Verifikasi |",
    ].join("\n");

    const blocks = parseMarkdownBlocks(md);
    expect(blocks).toEqual([
      { type: "heading", level: 2, text: "Tujuan" },
      { type: "paragraph", text: "Menjaga kualitas operasional." },
      { type: "bullet", text: "Langkah pertama" },
      { type: "ordered", marker: "1.", text: "Langkah bernomor" },
      { type: "quote", text: "Catatan penting" },
      { type: "table", headers: ["Peran", "Tugas"], rows: [["CA", "Verifikasi"]] },
    ]);
  });

  it("membentuk nama file PDF yang bersih untuk 1 SOP maupun banyak SOP", () => {
    expect(
      buildProcedurePdfFilename([
        { sop_code: "SOP-04", title: "Cuti & Lembur Karyawan", dept_code: "CA", body: "" },
      ]),
    ).toBe("SOP-04-Cuti-Lembur-Karyawan.pdf");

    expect(
      buildProcedurePdfFilename(
        [
          { sop_code: "SOP-01", title: "A", dept_code: "CA", body: "" },
          { sop_code: "SOP-02", title: "B", dept_code: "FA", body: "" },
        ],
        "2026-12-25",
      ),
    ).toBe("Crustea-SOP-Terpilih-2026-12-25.pdf");
  });
});

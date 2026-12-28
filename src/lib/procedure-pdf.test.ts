import { describe, expect, it } from "vitest";
import { buildFlowchartBands, parseFlowStepLabel } from "@/lib/procedure-flowchart-pdf";
import {
  buildProcedurePdfFilename,
  buildProceduresPdfDocument,
  parseMarkdownBlocks,
  parseSummaryLines,
  sanitizePdfText,
  stripInlineMarkdown,
} from "@/lib/procedure-pdf";

describe("procedure-pdf", () => {
  it("membersihkan format inline Markdown menjadi teks rapi", () => {
    expect(stripInlineMarkdown("**Wajib** buka [Portal](https://internal.crustea.id) dan cek `SOP-01`.")).toBe(
      "Wajib buka Portal dan cek SOP-01.",
    );
    expect(stripInlineMarkdown("![Alur kerja](/prosedur/gambar/alur.png)")).toBe("[Ilustrasi: Alur kerja]");
  });

  it("mengonversi simbol Unicode (panah, perbandingan, minus) ke karakter aman WinAnsi tanpa merusak spasi", () => {
    expect(sanitizePdfText("Tanggal BAST → portal menghitung (+6 bulan)")).toBe(
      "Tanggal BAST -> portal menghitung (+6 bulan)",
    );
    expect(sanitizePdfText("Respon ≤ 1 jam, offline ≥ 24 jam, profit = jual − HPP")).toBe(
      "Respon <= 1 jam, offline >= 24 jam, profit = jual - HPP",
    );
    expect(sanitizePdfText("Baris satu.\nBaris dua.")).toBe("Baris satu. Baris dua.");
  });

  it("memecah ringkasan multi-baris menjadi daftar terpisah tanpa menggabungkan kalimat", () => {
    const summary = [
      "- Setiap order punya 1 Order Owner (/penjualan/tiket & /aset).",
      "- Batas waktu resmi: Quotation 3 jam, Invoice 3 jam.",
      "Saat perangkat offline, cek 4 hal dulu.",
    ].join("\n");

    expect(parseSummaryLines(summary)).toEqual([
      "Setiap order punya 1 Order Owner (/penjualan/tiket & /aset).",
      "Batas waktu resmi: Quotation 3 jam, Invoice 3 jam.",
      "Saat perangkat offline, cek 4 hal dulu.",
    ]);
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

  it("membangun PDF hitam-putih yang bebas encoding UTF-16 rusak dan menyembunyikan catatan internal", async () => {
    const body = `
## Tujuan & Aturan Satu Pintu

Tanggal BAST → portal menghitung otomatis (+6 bulan), respon ≤ 4 jam kerja.

\`\`\`crustea-cards
judul: 5 Aturan Emas Satu Pintu
---
warna: hijau
badge: Aturan 1
judul: 1 Order = 1 Order Owner
isi:
Namanya tertulis jelas di form order.
\`\`\`

\`\`\`crustea-flow
judul: Alur Kerja
aturan: Satu pintu komunikasi
---
langkah: 1. Order Masuk
pic: Sales, Order Owner
sla: ≤ 3 jam
status: berlaku
output: Form order
isi:
Terima permintaan dari customer.
\`\`\`

\`\`\`crustea-checklist
judul: Cek Awal
catatan: Lakukan sebelum kirim teknisi.
- Cek kuota SIM
- Cek sumber listrik
\`\`\`

\`\`\`crustea-internal
judul: Catatan Audit Rahasia
Catatan internal ini tidak boleh tampil di PDF.
\`\`\`
`;

    const { pdf, filename } = await buildProceduresPdfDocument(
      [
        {
          sop_code: "SOP-CRUSTEA-01",
          title: "SOP Order hingga After Sales",
          dept_code: null,
          summary: "Baris ringkasan 1.\nBaris ringkasan 2.",
          body,
          revision: 2,
          updated_at: "2026-12-26T00:00:00Z",
        },
      ],
      { kopSurat: null, todayYmd: "2026-12-26" },
    );

    expect(filename).toBe("SOP-CRUSTEA-01-SOP-Order-hingga-After-Sales.pdf");
    const raw = pdf.output();
    // Tidak boleh ada bug UTF-16BE yang menyebabkan teks renggang ("T a n g g a l")
    expect(raw).not.toContain("\\x00T\\x00a\\x00n");
    expect(raw).not.toContain("\x00T\x00a\x00n");
    // Teks panah dan perbandingan sudah dikonversi aman
    expect(raw).toContain("Tanggal BAST -> portal");
    expect(raw).toContain("<= 4 jam kerja");
    // Blok visual terstruktur masuk ke PDF, sedangkan catatan internal disembunyikan
    expect(raw).toContain("5 Aturan Emas Satu Pintu");
    expect(raw).toContain("1 Order = 1 Order Owner");
    expect(raw).toContain("Cek kuota SIM");
    expect(raw).not.toContain("Catatan Audit Rahasia");
    expect(raw).not.toContain("tidak boleh tampil di PDF");
    // Pastikan tidak memakai warna aksen teal (BRAND_HEX) maupun operator warna RGB (rg/RG) — hanya hitam putih / grayscale
    expect(raw).not.toContain("0.059 0.463 0.431");
    expect(raw).not.toMatch(/\n[\d.]+ [\d.]+ [\d.]+ rg\b/);
  });

  it("menyertakan halaman Daftar Isi dengan nomor halaman aktual saat mengekspor banyak SOP", async () => {
    const { pdf, filename } = await buildProceduresPdfDocument(
      [
        {
          sop_code: "SOP-01",
          title: "Prosedur Pertama",
          dept_code: "CA",
          dept_name: "Corporate Affairs",
          body: "## Bagian 1\nIsi pertama.",
          revision: 1,
          updated_at: "2026-12-26",
        },
        {
          sop_code: "SOP-02",
          title: "Prosedur Kedua",
          dept_code: "TO",
          dept_name: "TechOps",
          body: "## Bagian 2\nIsi kedua.",
          revision: 3,
          updated_at: "2026-12-26",
        },
      ],
      { kopSurat: null, todayYmd: "2026-12-26" },
    );

    expect(filename).toBe("Crustea-SOP-Terpilih-2026-12-26.pdf");
    expect(pdf.getNumberOfPages()).toBe(3); // Hal 1 Daftar Isi, Hal 2 SOP-01, Hal 3 SOP-02
    const raw = pdf.output();
    expect(raw).toContain("KUMPULAN PROSEDUR & STANDAR OPERASIONAL");
    expect(raw).toContain("Daftar Isi");
    expect(raw).toContain("Halaman 1 dari 3");
    expect(raw).toContain("Halaman 3 dari 3");
  });

  it("mengelompokkan langkah flowchart linear (8 tahap) dan bercabang (keputusan + 6a/6b + jalur opsional)", async () => {
    expect(parseFlowStepLabel("6a. Jika Masuk Garansi", 6)).toEqual({
      badge: "6a",
      label: "Jika Masuk Garansi",
    });
    expect(parseFlowStepLabel("+. Jalur Tambahan: Klaim Pabrikan", 11)).toEqual({
      badge: "+",
      label: "Jalur Tambahan: Klaim Pabrikan",
    });

    const mkStep = (title: string) => ({
      title,
      pics: ["Order Owner"],
      sla: "",
      status: "berlaku" as const,
      output: "",
      body: "",
    });

    // 8 tahap linear (seperti SOP-CRUSTEA-01) -> 2 baris x 4 kotak seimbang
    const linearBands = buildFlowchartBands(
      Array.from({ length: 8 }, (_, i) => mkStep(`${i + 1}. Tahap ${i + 1}`)),
      stripInlineMarkdown,
    );
    expect(linearBands.map((b) => (b.kind === "row" ? b.nodes.length : b.kind))).toEqual([4, 4]);

    // 14 node bercabang (seperti SOP-TO-01) -> row(4), decision, branch(2), row(3), optional, row(3)
    const branchedSteps = [
      mkStep("1. Scan QR"),
      mkStep("2. Terima Klaim"),
      mkStep("3. Kirim Foto"),
      mkStep("4. Verifikasi"),
      mkStep("5. Keputusan Awal: Masuk Garansi atau Tidak?"),
      mkStep("6a. Jika Masuk Garansi"),
      mkStep("6b. Jika Di Luar Garansi"),
      mkStep("7. Diagnosa"),
      mkStep("8. Perbaikan"),
      mkStep("9. Berita Acara"),
      mkStep("+. Jalur Tambahan: Klaim Pabrikan"),
      mkStep("10. Konfirmasi Hasil"),
      mkStep("11. Konfirmasi User"),
      mkStep("12. Penutupan"),
    ];
    const branchedBands = buildFlowchartBands(branchedSteps, stripInlineMarkdown);
    expect(branchedBands.map((b) => (b.kind === "row" || b.kind === "branch" ? `${b.kind}:${b.nodes.length}` : b.kind))).toEqual([
      "row:4",
      "decision",
      "branch:2",
      "row:3",
      "optional",
      "row:3",
    ]);

    // Pastikan diagram flowchart masuk ke output PDF (MULAI, SELESAI, DIAGRAM ALUR, KEPUTUSAN)
    const { pdf } = await buildProceduresPdfDocument(
      [
        {
          sop_code: "SOP-TO-01",
          title: "SOP Klaim Garansi",
          dept_code: "TO",
          body: [
            "```crustea-flow",
            "judul: Alur Klaim",
            "---",
            "langkah: 1. Scan QR",
            "pic: User",
            "---",
            "langkah: 2. Keputusan Awal: Masuk Garansi?",
            "pic: Teknologi",
            "---",
            "langkah: 3a. Masuk Garansi",
            "pic: Teknologi",
            "---",
            "langkah: 3b. Di Luar Garansi",
            "pic: Finance",
            "```",
          ].join("\n"),
        },
      ],
      { kopSurat: null, todayYmd: "2026-12-26" },
    );
    const raw = pdf.output();
    expect(raw).toContain("DIAGRAM ALUR \\(FLOWCHART\\)");
    expect(raw).toContain("(MULAI)");
    expect(raw).toContain("(SELESAI)");
    expect(raw).toContain("KEPUTUSAN");
    expect(raw).toContain("RINCIAN SETIAP TAHAP");
  });
});

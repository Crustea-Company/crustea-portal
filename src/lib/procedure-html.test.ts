import { describe, expect, it } from "vitest";
import {
  buildProcedureHtmlFilename,
  buildProcedureOfflineHtml,
  renderInlineMarkdownHtml,
  renderMarkdownToHtml,
} from "@/lib/procedure-html";

describe("procedure-html", () => {
  it("mengubah Markdown inline menjadi HTML aman dan mencegah injeksi tag", () => {
    expect(
      renderInlineMarkdownHtml("**Wajib** cek `SOP-01` di [Portal](https://internal.crustea.id) <script>alert(1)</script>"),
    ).toBe(
      '<strong>Wajib</strong> cek <code>SOP-01</code> di <a href="https://internal.crustea.id" target="_blank" rel="noopener noreferrer">Portal</a> &lt;script&gt;alert(1)&lt;/script&gt;',
    );
    expect(renderInlineMarkdownHtml("[Bahaya](javascript:alert(1))")).toBe("Bahaya");
  });

  it("merender blok heading, daftar, kutipan, dan tabel Markdown ke HTML", () => {
    const html = renderMarkdownToHtml(
      [
        "## FAQ Cuti",
        "- Ajukan H-3 sebelum cuti.",
        "1. Isi formulir di portal.",
        "> Disetujui atasan langsung.",
        "| Jenis | Kuota |",
        "| --- | --- |",
        "| Tahunan | 12 hari |",
      ].join("\n"),
    );

    expect(html).toContain("<h3>FAQ Cuti</h3>");
    expect(html).toContain("<ul><li>Ajukan H-3 sebelum cuti.</li></ul>");
    expect(html).toContain("<ol><li>Isi formulir di portal.</li></ol>");
    expect(html).toContain("<blockquote>Disetujui atasan langsung.</blockquote>");
    expect(html).toContain("<th>Jenis</th><th>Kuota</th>");
    expect(html).toContain("<td>Tahunan</td><td>12 hari</td>");
  });

  it("menghasilkan nama file HTML yang rapi untuk 1 SOP maupun banyak SOP", () => {
    expect(
      buildProcedureHtmlFilename([
        { sop_code: "FAQ-01", title: "Tanya Jawab HR & Cuti", dept_code: "CA", body: "" },
      ]),
    ).toBe("FAQ-01-Tanya-Jawab-HR-Cuti.html");

    expect(
      buildProcedureHtmlFilename(
        [
          { sop_code: "SOP-01", title: "A", dept_code: "CA", body: "" },
          { sop_code: "SOP-02", title: "B", dept_code: "FA", body: "" },
        ],
        "2026-12-25",
      ),
    ).toBe("Crustea-SOP-Offline-2026-12-25.html");
  });

  it("membangun file HTML offline mandiri dengan kotak cari, daftar isi, dan skrip valid", () => {
    const html = buildProcedureOfflineHtml(
      [
        {
          sop_code: "SOP-01",
          title: "Prosedur Cuti",
          dept_code: "CA",
          dept_name: "Corporate Affairs",
          summary: "Ringkasan cuti tahunan.",
          body: "## Langkah\nAjukan cuti lewat portal.",
          revision: 2,
          updated_at: "2026-12-20",
        },
        {
          sop_code: "SOP-02",
          title: "Prosedur Reimburse",
          dept_code: "FA",
          dept_name: "Finance",
          body: "Lampirkan struk asli.",
        },
      ],
      "2026-12-25",
    );

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain('id="q"');
    expect(html).toContain("Daftar Isi (2)");
    expect(html).toContain('data-dept-filter="CA"');
    expect(html).toContain('data-dept-filter="FA"');
    expect(html).toContain("Salin teks");

    // Pastikan blok <script> di dalam HTML bebas error sintaks.
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
    expect(scriptMatch).not.toBeNull();
    expect(() => new Function(scriptMatch![1])).not.toThrow();
  });
});

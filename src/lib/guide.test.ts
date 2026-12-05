import { describe, expect, it } from "vitest";
import { guideSteps, pickGuideSection } from "@/lib/guide";

const body = `> Buka menu **[Tugas](/tugas)**.

**Tujuan:** contoh.

### Menambahkan tugas

1. Tekan **+**.
2. Isi form:
   - **Judul**: apa saja.
   - **Deadline**: tanggal.
3. Tekan **Simpan**.

![Form](/prosedur/gambar/app02-tambah)

Paragraf lepas.

### Langkah

1. Satu.
2. Dua.
3. Tiga.
4. Empat.
5. Lima.
6. Enam.
7. Tujuh.

### Aturan penting

- Jangan.

Kata kunci: a, b`;

describe("pickGuideSection", () => {
  it("memilih bagian Langkah lebih dulu, lalu bagian pertama yang bukan aturan", () => {
    expect(pickGuideSection(body)?.heading).toBe("Langkah");
    expect(pickGuideSection(body.replace("### Langkah", "### Cara lain"))?.heading).toBe("Menambahkan tugas");
  });
  it("bagian bisa dipilih menurut awalan judul, tanpa nomor dan huruf besar", () => {
    expect(pickGuideSection(body, "MENAMBAHKAN")?.heading).toBe("Menambahkan tugas");
    expect(pickGuideSection("### 1. Catat peluang\n1. a", "catat")?.heading).toBe("1. Catat peluang");
    expect(pickGuideSection(body, "tidak ada")).toBeNull();
  });
});

describe("guideSteps", () => {
  it("membatasi jumlah butir dan memberi tanda masih ada lagi", () => {
    const r = guideSteps(body)!;
    expect(r.markdown.split("\n")).toHaveLength(6);
    expect(r.markdown).toContain("6. Enam.");
    expect(r.markdown).not.toContain("Tujuh");
    expect(r.more).toBe(true);
  });
  it("menyertakan butir bersarang, membuang gambar dan paragraf di bawah daftar", () => {
    const r = guideSteps(body, { section: "Menambahkan" })!;
    expect(r.markdown).toContain("   - **Deadline**: tanggal.");
    expect(r.markdown).toContain("3. Tekan **Simpan**.");
    expect(r.markdown).not.toContain("gambar");
    expect(r.markdown).not.toContain("Paragraf lepas");
    expect(r.more).toBe(false);
  });
  it("bagian yang langkahnya tabel: ambil tabelnya, lalu tandai bila masih ada butir lain", () => {
    const t = "### Langkah\n\n| Tahap | Siapa |\n|---|---|\n| 1 | A |\n| 2 | B |\n\n- Catatan lain.\n\n### Aturan penting\n- x";
    const r = guideSteps(t)!;
    expect(r.markdown).toBe("| Tahap | Siapa |\n|---|---|\n| 1 | A |\n| 2 | B |");
    expect(r.more).toBe(true);
    expect(guideSteps(t, { max: 1 })!.markdown.split("\n")).toHaveLength(3);
  });
  it("bagian tanpa daftar diambil paragrafnya; tidak ditemukan = null", () => {
    expect(guideSteps("### Cara\n\nIsi satu.\n\nIsi dua.")?.markdown).toBe("Isi satu.\n\nIsi dua.");
    expect(guideSteps("tanpa judul")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { planAttachmentSync, type StoredAttachment } from "@/lib/requests";

// Audit S-11: tombol yang diklik ulang tidak menyimpan lampiran dobel dan tidak menghapus file yang dipakai lagi.
const stored: StoredAttachment[] = [
  { id: "1", kind: "link", path: null, url: "https://drive/po" },
  { id: "2", kind: "file", path: "u/a.pdf", url: null },
];

describe("planAttachmentSync", () => {
  it("lampiran baru yang link/path-nya sudah tersimpan tidak ditambah lagi dan tidak dihapus", () => {
    const plan = planAttachmentSync(stored, [
      { kind: "link", url: " https://drive/po ", name: "PO" },
      { kind: "file", path: "u/a.pdf", name: "a.pdf", size_bytes: 1 },
    ]);
    expect(plan).toEqual({ removeIds: [], removePaths: [], removeDriveUploadIds: [], add: [] });
  });

  it("yang tidak ada di daftar dihapus (beserta file-nya); yang baru ditambah sekali", () => {
    const plan = planAttachmentSync(stored, [
      { id: "1", kind: "link", url: "https://drive/po", name: "PO" },
      { kind: "link", url: "https://drive/grn", name: "GRN" },
      { kind: "link", url: "https://drive/grn", name: "GRN lagi" },
    ]);
    expect(plan.removeIds).toEqual(["2"]);
    expect(plan.removePaths).toEqual(["u/a.pdf"]);
    expect(plan.removeDriveUploadIds).toEqual([]);
    expect(plan.add).toEqual([{ kind: "link", url: "https://drive/grn", name: "GRN" }]);
  });

  it("file Google Drive yang dibuang masuk removeDriveUploadIds, bukan removePaths Supabase Storage", () => {
    const plan = planAttachmentSync(
      [{ id: "3", kind: "file", path: "u/gdrive/up-1", url: null, drive_upload_id: "up-1" }],
      [],
    );
    expect(plan.removeIds).toEqual(["3"]);
    expect(plan.removePaths).toEqual([]);
    expect(plan.removeDriveUploadIds).toEqual(["up-1"]);
  });

  it("mode tambah saja (dokumen pengadaan): tidak pernah menghapus", () => {
    const plan = planAttachmentSync(stored, [{ kind: "link", url: "https://drive/invoice", name: "Invoice" }], false);
    expect(plan.removeIds).toEqual([]);
    expect(plan.add).toHaveLength(1);
  });
});

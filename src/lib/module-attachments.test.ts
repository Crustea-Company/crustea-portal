import { describe, expect, it } from "vitest";
import {
  detectAttachmentMediaKind,
  isLegacyUrlCovered,
  kpiItemRecordUuid,
  planModuleAttachmentSync,
  validateModuleAttachments,
  type StoredModuleAttachment,
} from "./module-attachments";

const stored: StoredModuleAttachment[] = [
  { id: "att-1", kind: "link", drive_upload_id: null, url: "https://drive.google.com/file/d/abc" },
  { id: "att-2", kind: "gdrive", drive_upload_id: "11111111-1111-1111-1111-111111111111", url: null },
];

describe("planModuleAttachmentSync", () => {
  it("tidak menambah ulang atau menghapus lampiran yang sudah tersimpan", () => {
    const plan = planModuleAttachmentSync(stored, [
      { kind: "link", url: " https://drive.google.com/file/d/abc ", name: "Nota" },
      { kind: "gdrive", drive_upload_id: "11111111-1111-1111-1111-111111111111", name: "foto.jpg" },
    ]);
    expect(plan).toEqual({ removeIds: [], removeDriveUploadIds: [], add: [] });
  });

  it("menandai file Google Drive yang dibuang ke removeDriveUploadIds dan menghilangkan duplikat masuk", () => {
    const plan = planModuleAttachmentSync(stored, [
      { kind: "link", url: "https://drive.google.com/file/d/abc", name: "Nota" },
      { kind: "gdrive", drive_upload_id: "22222222-2222-2222-2222-222222222222", name: "baru.pdf" },
      { kind: "gdrive", drive_upload_id: "22222222-2222-2222-2222-222222222222", name: "baru-duplikat.pdf" },
    ]);
    expect(plan.removeIds).toEqual(["att-2"]);
    expect(plan.removeDriveUploadIds).toEqual(["11111111-1111-1111-1111-111111111111"]);
    expect(plan.add).toEqual([
      { kind: "gdrive", drive_upload_id: "22222222-2222-2222-2222-222222222222", name: "baru.pdf" },
    ]);
  });

  it("mode tambah saja (replace=false) tidak pernah menghapus lampiran lama", () => {
    const plan = planModuleAttachmentSync(
      stored,
      [{ kind: "link", url: "https://example.com/dok.pdf", name: "Dok" }],
      false,
    );
    expect(plan.removeIds).toEqual([]);
    expect(plan.removeDriveUploadIds).toEqual([]);
    expect(plan.add).toHaveLength(1);
  });
});

describe("isLegacyUrlCovered", () => {
  it("mengenali link lama yang sama persis dan link /api/drive/file/<id> yang sudah ada di module_attachments", () => {
    expect(isLegacyUrlCovered("https://drive.google.com/file/d/abc", stored)).toBe(true);
    expect(
      isLegacyUrlCovered("https://internal.crustea.id/api/drive/file/11111111-1111-1111-1111-111111111111", stored),
    ).toBe(true);
    expect(isLegacyUrlCovered("/api/drive/file/11111111-1111-1111-1111-111111111111", stored)).toBe(true);
    expect(isLegacyUrlCovered("https://example.com/lama", stored)).toBe(false);
    expect(isLegacyUrlCovered("", stored)).toBe(true);
  });
});

describe("validateModuleAttachments & detectAttachmentMediaKind", () => {
  it("menolak link tanpa http/https dan menolak lebih dari 10 lampiran", () => {
    expect(validateModuleAttachments([{ kind: "link", url: "ftp://salah" }])).toBeTruthy();
    const tooMany = Array.from({ length: 11 }, (_, i) => ({ kind: "link" as const, url: `https://a.com/${i}` }));
    expect(validateModuleAttachments(tooMany)).toContain("Maksimal 10");
    expect(validateModuleAttachments([{ kind: "link", url: "https://a.com/ok" }])).toBeNull();
  });

  it("mendeteksi tipe media gambar, pdf, video, dan lainnya", () => {
    expect(detectAttachmentMediaKind("foto.JPG", null)).toBe("image");
    expect(detectAttachmentMediaKind("nota.bin", "application/pdf")).toBe("pdf");
    expect(detectAttachmentMediaKind("klip.mp4", null)).toBe("video");
    expect(detectAttachmentMediaKind("rekap.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("other");
  });

  it("menghasilkan UUID deterministik valid untuk kpiItemRecordUuid", () => {
    expect(kpiItemRecordUuid(1)).toBe("00000000-0000-4000-8000-000000000001");
    expect(kpiItemRecordUuid(42)).toBe("00000000-0000-4000-8000-00000000002a");
    expect(kpiItemRecordUuid(42)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});

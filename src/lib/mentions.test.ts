import { describe, expect, it } from "vitest";
import {
  allowedRequestMentionPeople,
  extractMentionedIds,
  filterMentionCandidates,
  findActiveMentionQuery,
  insertMention,
  splitMentionSegments,
  type MentionPerson,
} from "./mentions";

const PEOPLE: MentionPerson[] = [
  { id: "1", full_name: "Rafi Niffari Athar", dept_code: "CA", app_role: "admin" },
  { id: "2", full_name: "Reza Siskana Lia", dept_code: "FA", app_role: "head" },
  { id: "3", full_name: "Roikhanatun Nafi'ah", dept_code: "MGT", app_role: "ceo" },
  { id: "4", full_name: "Vio Arvendha", dept_code: "TO", app_role: "staff" },
  { id: "5", full_name: "Silviana Alyani Azy", dept_code: "AQ", app_role: "head" },
  { id: "6", full_name: "Dian Martha", dept_code: "BDS", app_role: "head" },
];

describe("mentions (@Mention rekan kerja)", () => {
  it("mendeteksi posisi query @mention dan mengabaikan alamat email", () => {
    expect(findActiveMentionQuery("Tolong cek @rez", 15)).toEqual({ start: 11, end: 15, query: "rez" });
    expect(findActiveMentionQuery("@", 1)).toEqual({ start: 0, end: 1, query: "" });
    // Alamat email tidak boleh memicu menu mention
    expect(findActiveMentionQuery("kirim ke info@crustea", 21)).toBeNull();
  });

  it("menyaring kandidat tanpa memasukkan diri sendiri dan menyisipkan @Nama Lengkap", () => {
    const hits = filterMentionCandidates(PEOPLE, "re", "1");
    expect(hits.map((p) => p.id)).toEqual(["2"]);

    const match = findActiveMentionQuery("Halo @re", 8)!;
    const { nextText, nextCursor } = insertMention("Halo @re", match, hits[0]);
    expect(nextText).toBe("Halo @Reza Siskana Lia ");
    expect(nextCursor).toBe(nextText.length);
  });

  it("mengekstrak ID karyawan disebut dan memecah segmen sorotan dengan benar", () => {
    const text = "Mohon cek @Reza Siskana Lia dan @Vio Arvendha, terima kasih!";
    expect(extractMentionedIds(text, PEOPLE, "1")).toEqual(["2", "4"]);
    // Tidak mengekstrak diri sendiri
    expect(extractMentionedIds("Halo @Rafi Niffari Athar", PEOPLE, "1")).toEqual([]);

    const segments = splitMentionSegments(text, PEOPLE);
    expect(segments.filter((s) => s.type === "mention").map((s) => s.value)).toEqual([
      "@Reza Siskana Lia",
      "@Vio Arvendha",
    ]);
  });

  it("membatasi daftar @Mention pada pengajuan privat hanya ke pihak yang berhak melihat", () => {
    // Reimburse oleh staf AQ (Silviana): hanya pemohon, FA, CEO, Admin — BUKAN BDS atau TO
    const allowedReimburse = allowedRequestMentionPeople(
      { kind: "reimburse", requester_id: "5", dept_code: "AQ", assigner_id: null },
      PEOPLE,
    );
    expect(allowedReimburse.map((p) => p.id).sort()).toEqual(["1", "2", "3", "5"]);

    // Pengadaan oleh BDS (Dian): ditambah TechOps (Vio)
    const allowedPr = allowedRequestMentionPeople(
      { kind: "procurement", requester_id: "6", dept_code: "BDS", assigner_id: null },
      PEOPLE,
    );
    expect(allowedPr.map((p) => p.id).sort()).toEqual(["1", "2", "3", "4", "6"]);
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { requestActionFor, type RequestKind, type RequestStatus } from "@/lib/requests";

// Audit D-6: aturan "siapa yang harus bertindak" tinggal satu di kode (requestActionFor); pasangannya di database
// (sync_notifications_for bagian 3). Tes ini mengunci perilakunya dan memeriksa tidak ada yang lepas dari SQL.
const P = {
  faStaff: { id: "fs", dept_code: "FA", app_role: "staff" },
  faHead: { id: "fh", dept_code: "FA", app_role: "head" },
  ceo: { id: "c", dept_code: "MGT", app_role: "ceo" },
  to: { id: "t", dept_code: "TO", app_role: "staff" },
  ca: { id: "ca", dept_code: "CA", app_role: "staff" },
  headBds: { id: "hb", dept_code: "BDS", app_role: "head" },
  assigner: { id: "as", dept_code: "BDS", app_role: "head" },
  staff: { id: "s", dept_code: "BDS", app_role: "staff" },
};
const row = (kind: RequestKind, status: RequestStatus, extra: Partial<Parameters<typeof requestActionFor>[1]> = {}) => ({
  kind,
  status,
  requester_id: "req",
  dept_code: "BDS",
  assigner_id: null,
  ...extra,
});

describe("requestActionFor", () => {
  it("F&A: reimburse/pembayaran/komisi/RAB di Diajukan dan Sedang di-review", () => {
    for (const k of ["reimburse", "payment", "commission", "aqua_plan"] as const) {
      expect(requestActionFor(P.faStaff, row(k, "submitted"))).toBe("Review F&A");
      expect(requestActionFor(P.faStaff, row(k, "in_review"))).toBe("Review F&A");
    }
    expect(requestActionFor(P.faStaff, row("payment", "approved"))).toBe("Tindak lanjut F&A");
    expect(requestActionFor(P.faStaff, row("aqua_plan", "approved"))).toBeNull();
    // Komisi Diterima dibayar lewat slip gaji (audit I-12), bukan ditransfer F&A.
    expect(requestActionFor(P.faStaff, row("commission", "approved"))).toBeNull();
  });

  it("F&A: dinas dan pengadaan hanya di tahap yang dipegang F&A", () => {
    expect(requestActionFor(P.faStaff, row("travel", "st_issued"))).toBe("Review F&A");
    expect(requestActionFor(P.faStaff, row("travel", "submitted"))).toBeNull();
    expect(requestActionFor(P.faStaff, row("procurement", "vendor_compared"))).toBe("Review F&A");
    expect(requestActionFor(P.faStaff, row("procurement", "head_approved"))).toBeNull();
    expect(requestActionFor(P.faStaff, row("procurement", "payment_approved"))).toBe("Tindak lanjut F&A");
  });

  it("Head F&A: pengadaan Diverifikasi dan Diterima; staf F&A tidak", () => {
    expect(requestActionFor(P.faHead, row("procurement", "fa_verified"))).toBe("Persetujuan Head F&A");
    expect(requestActionFor(P.faHead, row("procurement", "received"))).toBe("Persetujuan Head F&A");
    expect(requestActionFor(P.faStaff, row("procurement", "fa_verified"))).toBeNull();
  });

  it("CEO: hanya Menunggu CEO", () => {
    expect(requestActionFor(P.ceo, row("payment", "ceo_review"))).toBe("Persetujuan CEO");
    expect(requestActionFor(P.faStaff, row("payment", "ceo_review"))).toBeNull();
    expect(requestActionFor(P.ceo, row("payment", "submitted"))).toBeNull();
  });

  it("dinas: penugas dan HR (Corporate Affairs)", () => {
    expect(requestActionFor(P.assigner, row("travel", "submitted", { assigner_id: "as" }))).toBe("Persetujuan penugas");
    expect(requestActionFor(P.staff, row("travel", "submitted", { assigner_id: "as" }))).toBeNull();
    expect(requestActionFor(P.ca, row("travel", "assigner_approved"))).toBe("Surat tugas (HR)");
    expect(requestActionFor(P.staff, row("travel", "assigner_approved"))).toBeNull();
  });

  it("pengadaan: head departemen pemohon dan TechOps", () => {
    expect(requestActionFor(P.headBds, row("procurement", "submitted"))).toBe("Persetujuan head");
    expect(requestActionFor(P.headBds, row("procurement", "submitted", { dept_code: "AQ" }))).toBeNull();
    expect(requestActionFor(P.to, row("procurement", "head_approved"))).toBe("Perbandingan vendor (TechOps)");
  });

  it("pengajuan sendiri tidak pernah menunggu diri sendiri", () => {
    expect(requestActionFor({ ...P.faStaff, id: "req" }, row("payment", "submitted"))).toBeNull();
    expect(requestActionFor({ ...P.ceo, id: "req" }, row("payment", "ceo_review"))).toBeNull();
  });
});

// Setiap status yang membuat requestActionFor menjawab "ya" harus juga tertulis di pengingat SLA database
// (migrasi terbaru yang mendefinisikan sync_notifications_for). Mencegah kode dan database berbeda diam-diam.
describe("requestActionFor vs sync_notifications_for", () => {
  const dir = join(process.cwd(), "migrations");
  const latest = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .reverse()
    .find((f) => /create or replace function sync_notifications_for\(/i.test(readFileSync(join(dir, f), "utf8")));
  const sql = latest ? readFileSync(join(dir, latest), "utf8") : "";
  const start = sql.indexOf("-- 3. Pengajuan");
  const end = sql.indexOf("-- 4. Pemohon dinas");
  const section = sql.slice(start, end);

  it("menemukan bagian 3 di migrasi terbaru", () => {
    expect(latest).toBeTruthy();
    expect(section.length).toBeGreaterThan(200);
  });

  const personas = Object.values(P);
  const statuses: RequestStatus[] = [
    "submitted", "in_review", "ceo_review", "assigner_approved", "st_issued", "head_approved", "vendor_compared",
    "fa_verified", "fa_approved", "ceo_approved", "received", "payment_approved", "approved", "paid",
  ];
  const kinds: RequestKind[] = ["reimburse", "payment", "procurement", "travel", "commission", "aqua_plan"];

  it("status yang dipegang seseorang menurut kode tertulis di SQL", () => {
    const missing: string[] = [];
    for (const kind of kinds) {
      for (const status of statuses) {
        const holds = personas.some((me) => requestActionFor(me, row(kind, status, { assigner_id: me.id })) !== null);
        if (holds && !section.includes(`'${status}'`)) missing.push(`${kind}/${status}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

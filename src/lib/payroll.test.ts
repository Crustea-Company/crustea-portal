import { describe, expect, it } from "vitest";
import {
  ATS_ADJUSTMENT_LABEL,
  atsTopUpAmount,
  commissionIdsOf,
  commissionsFor,
  hasChangesAfterApproval,
  netPay,
  onPayroll,
  rowFromSlip,
  shiftPeriodMonth,
  slipFingerprint,
  slipOf,
  sortPayroll,
  sumAdjustments,
  type CommissionClaim,
  type PayrollRow,
} from "./payroll";

const row = (p: Partial<PayrollRow>): PayrollRow => ({
  employeeId: p.name ?? "x",
  kind: "ats",
  name: "X",
  dept: "CA",
  deptName: "Corporate Affairs",
  jobTitle: null,
  status: "PKWTT",
  active: true,
  totalHours: 100,
  expectedHours: 160,
  achievement: 0.625,
  imported: false,
  salary: 4_000_000,
  paid: 2_500_000,
  correctionHours: 0,
  adjustments: [],
  additions: 0,
  deductions: 0,
  net: 2_500_000,
  ...p,
});

describe("potongan & tambahan", () => {
  const list = [
    { kind: "deduction" as const, label: "BPJS", amount: 100_000 },
    { kind: "addition" as const, label: "Tunjangan", amount: 250_000 },
    { kind: "deduction" as const, label: "Kasbon", amount: 50_000 },
  ];
  it("menjumlah per jenis", () => {
    expect(sumAdjustments(list)).toEqual({
      additions: 250_000,
      deductions: 150_000,
    });
  });
  it("gaji bersih = dibayar + tambahan - potongan; kosong bila belum dihitung", () => {
    expect(netPay(2_500_000, list)).toBe(2_600_000);
    expect(netPay(null, list)).toBeNull();
  });
});

describe("urutkan rekap", () => {
  const rows = [
    row({ name: "Budi", dept: "TO", net: 1_000_000, achievement: 0.9 }),
    row({ name: "Ani", dept: "TO", net: null, salary: null, paid: null }),
    row({ name: "Citra", dept: "CA", net: 3_000_000, achievement: 0.2 }),
    row({
      name: "Dodi",
      dept: "MGT",
      kind: "noats",
      net: 5_000_000,
      achievement: 1,
    }),
  ];
  const names = (r: PayrollRow[]) => r.map((x) => x.name);
  it("bawaan per departemen lalu nama", () => {
    expect(names(sortPayroll(rows, "dept"))).toEqual([
      "Citra",
      "Dodi",
      "Ani",
      "Budi",
    ]);
  });
  it("gaji bersih terbesar, yang kosong di bawah", () => {
    expect(names(sortPayroll(rows, "bersih"))).toEqual([
      "Dodi",
      "Citra",
      "Budi",
      "Ani",
    ]);
  });
  it("ketercapaian terendah hanya dari snapshot; tidak wajib ATS di bawah", () => {
    expect(names(sortPayroll(rows, "capaian-rendah"))).toEqual([
      "Citra",
      "Ani",
      "Budi",
      "Dodi",
    ]);
  });
});

describe("slip", () => {
  it("tidak dibuat bila gaji belum diisi atau belum ada snapshot", () => {
    expect(
      slipOf(row({ salary: null, paid: null, net: null }), "2026-11-01"),
    ).toBeNull();
    expect(
      slipOf(row({ kind: "nosnap", paid: null, net: null }), "2026-11-01"),
    ).toBeNull();
  });
  it("menyalin angka rekap", () => {
    const s = slipOf(row({ name: "Ani" }), "2026-11-01")!;
    expect(s).toMatchObject({
      name: "Ani",
      period_month: "2026-11-01",
      paid: 2_500_000,
      net: 2_500_000,
      ats: "ats",
    });
  });
});

describe("slip tanpa lembur", () => {
  it("ketercapaian maks. 100% dan jam tercatat maks. jam ekspektasi", () => {
    const s = slipOf(
      row({ achievement: 1.35, totalHours: 216, expectedHours: 160, paid: 4_000_000, net: 4_000_000 }),
      "2026-11-01",
    )!;
    expect(s.achievement).toBe(1);
    expect(s.total_hours).toBe(160);
    expect(s.paid).toBe(4_000_000);
  });
});

describe("slip hasil impor", () => {
  it("baris dari slip impor menghasilkan slip yang sama (tidak dianggap berubah)", () => {
    const data = { ...slipOf(row({ name: "Ani", adjustments: [{ kind: "addition", label: "Penyesuaian", amount: 500 }], additions: 500, net: 2_500_500 }), "2026-07-01")!, source: "import" as const };
    const again = slipOf(rowFromSlip("x", data, true), "2026-07-01")!;
    expect(slipFingerprint(again)).toBe(slipFingerprint(data));
  });
});

describe("onPayroll (karyawan tanpa snapshot di rekap)", () => {
  it("aktif selalu masuk", () => {
    expect(onPayroll({ is_active: true, left_at: null }, "2026-11-01")).toBe(true);
  });
  it("keluar di tengah periode masuk periode itu", () => {
    // Periode Nov = 29 Okt - 28 Nov.
    expect(onPayroll({ is_active: false, left_at: "2026-11-15" }, "2026-11-01")).toBe(true);
    expect(onPayroll({ is_active: false, left_at: "2026-10-30" }, "2026-11-01")).toBe(true);
  });
  it("keluar sebelum periode tidak masuk", () => {
    expect(onPayroll({ is_active: false, left_at: "2026-10-28" }, "2026-11-01")).toBe(false);
  });
  it("keluar sesudah periode tetap masuk periode lama", () => {
    expect(onPayroll({ is_active: false, left_at: "2026-12-10" }, "2026-11-01")).toBe(true);
  });
  it("nonaktif tanpa tanggal keluar tidak masuk", () => {
    expect(onPayroll({ is_active: false, left_at: null }, "2026-11-01")).toBe(false);
  });
});

// Audit I-12 (migrasi 083): komisi dibayar lewat slip gaji.
describe("commissionsFor", () => {
  const c = (o: Partial<CommissionClaim>): CommissionClaim => ({
    id: "k1",
    number: "KM-2026-0001",
    requester_id: "e1",
    amount: 750_000,
    status: "approved",
    payroll_period: null,
    approved_at: "2026-11-20T03:00:00Z",
    ...o,
  });

  it("klaim Diterima yang belum masuk slip = baris Komisi di periode diterima dan sesudahnya", () => {
    const m = commissionsFor([c({})], "2026-11-01");
    expect(m.get("e1")).toEqual([
      { kind: "addition", label: "Komisi KM-2026-0001", amount: 750_000, note: null, request_id: "k1" },
    ]);
    expect(commissionsFor([c({})], "2026-12-01").get("e1")).toHaveLength(1);
    expect(commissionsFor([c({})], "2026-10-01").size).toBe(0);
  });

  it("tanggal diterima memakai WIB: 28 Nov 20.00 WIB masih periode Nov, 28 Nov 18.00 UTC (29 Nov WIB) = Des", () => {
    expect(commissionsFor([c({ approved_at: "2026-11-28T13:00:00Z" })], "2026-11-01").size).toBe(1);
    expect(commissionsFor([c({ approved_at: "2026-11-28T18:00:00Z" })], "2026-11-01").size).toBe(0);
  });

  it("yang sudah dibayar lewat slip hanya muncul di periodenya; belum Diterima/ditolak tidak muncul", () => {
    const paid = c({ status: "paid", payroll_period: "2026-11-01" });
    expect(commissionsFor([paid], "2026-11-01").size).toBe(1);
    expect(commissionsFor([paid], "2026-12-01").size).toBe(0);
    expect(commissionsFor([c({ status: "in_review" }), c({ status: "rejected" })], "2026-11-01").size).toBe(0);
    expect(commissionsFor([c({ approved_at: null })], "2026-11-01").size).toBe(0);
  });

  it("masuk gaji bersih dan slip; id klaim ikut slip untuk settle", () => {
    const adj = commissionsFor([c({}), c({ id: "k2", number: "KM-2026-0002", amount: 250_000 })], "2026-11-01").get("e1")!;
    expect(netPay(5_000_000, adj)).toBe(6_000_000);
    expect(commissionIdsOf([{ adjustments: adj }, { adjustments: [{ kind: "deduction", label: "Kasbon", amount: 1 }] }])).toEqual([
      "k1",
      "k2",
    ]);
  });
});

describe("onPayroll + tanggal masuk (audit P-1)", () => {
  it("belum masuk kerja di periode itu = tidak masuk rekap", () => {
    // Masuk 1 Des = periode Des; rekap Nov tidak memuatnya.
    expect(onPayroll({ is_active: true, left_at: null, joined_at: "2026-12-01" }, "2026-11-01")).toBe(false);
    // Masuk 29 Nov = sudah periode Des.
    expect(onPayroll({ is_active: true, left_at: null, joined_at: "2026-11-29" }, "2026-11-01")).toBe(false);
  });
  it("masuk di tengah periode = masuk rekap periode itu", () => {
    expect(onPayroll({ is_active: true, left_at: null, joined_at: "2026-11-15" }, "2026-11-01")).toBe(true);
    expect(onPayroll({ is_active: true, left_at: null, joined_at: "2026-10-29" }, "2026-11-01")).toBe(true);
  });
  it("tanggal masuk kosong = karyawan lama, tetap masuk", () => {
    expect(onPayroll({ is_active: true, left_at: null, joined_at: null }, "2026-07-01")).toBe(true);
  });
});

describe("review remunerasi HR & CEO (migrasi 126)", () => {
  it("atsTopUpAmount menghitung selisih gaji penuh dan menghindari dobel Adjustment ATS", () => {
    expect(atsTopUpAmount(row({ salary: 4_000_000, paid: 2_500_000, adjustments: [] }))).toBe(1_500_000);
    expect(
      atsTopUpAmount(
        row({
          salary: 4_000_000,
          paid: 2_500_000,
          adjustments: [{ kind: "addition", label: ATS_ADJUSTMENT_LABEL, amount: 1_500_000 }],
        }),
      ),
    ).toBe(0);
    expect(atsTopUpAmount(row({ kind: "noats", salary: 4_000_000, paid: 4_000_000 }))).toBe(0);
    expect(atsTopUpAmount(row({ salary: 4_000_000, paid: 4_000_000 }))).toBe(0);
  });

  it("shiftPeriodMonth menggeser bulan dengan benar lintas tahun", () => {
    expect(shiftPeriodMonth("2026-12-01", -1)).toBe("2026-11-01");
    expect(shiftPeriodMonth("2026-01-01", -1)).toBe("2025-12-01");
    expect(shiftPeriodMonth("2026-12-01", -12)).toBe("2025-12-01");
  });

  it("hasChangesAfterApproval mendeteksi penyesuaian setelah persetujuan CEO", () => {
    expect(hasChangesAfterApproval(null)).toBe(false);
    expect(
      hasChangesAfterApproval({
        hrSummary: null,
        hrUpdatedAt: null,
        ceoSummary: null,
        ceoUpdatedAt: null,
        ceoApprovedAt: "2026-12-28T10:00:00Z",
        ceoApprovedLabel: "CEO",
        lastAdjustedAt: "2026-12-28T09:00:00Z",
      }),
    ).toBe(false);
    expect(
      hasChangesAfterApproval({
        hrSummary: null,
        hrUpdatedAt: null,
        ceoSummary: null,
        ceoUpdatedAt: null,
        ceoApprovedAt: "2026-12-28T10:00:00Z",
        ceoApprovedLabel: "CEO",
        lastAdjustedAt: "2026-12-28T10:05:00Z",
      }),
    ).toBe(true);
  });
});

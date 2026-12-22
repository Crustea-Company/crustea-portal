import { describe, expect, it } from "vitest";
import {
  canSettleLead,
  computeLeadPaymentProgress,
  computeMonthlyCashIn,
  extractLeadPaymentLabel,
  formatLeadPaymentDescription,
  isLeadPaid,
  matchesSalesTab,
  paymentBadgeInfo,
  resolveSalesTab,
  type LeadPayment,
} from "./sales-payments";

const pay = (o: Partial<LeadPayment> = {}): LeadPayment => ({
  id: "rev-1",
  revenue_date: "2026-12-10",
  amount: 10_000_000,
  description: "PT Tambak (LD-2026-001) · DP 30%",
  status: "paid",
  allocation: "Penjualan Teknologi",
  ...o,
});

describe("computeLeadPaymentProgress", () => {
  it("menghitung DP sebagian sebelum lunas dengan benar", () => {
    const prog = computeLeadPaymentProgress(
      { stage: "won", value: 30_000_000, paid_on: null },
      [
        pay({ id: "r1", amount: 10_000_000, status: "paid" }),
        pay({ id: "r2", amount: 20_000_000, status: "unpaid" }),
      ],
    );
    expect(prog).toMatchObject({
      totalValue: 30_000_000,
      paidAmount: 10_000_000,
      plannedUnpaidAmount: 20_000_000,
      remainingAmount: 20_000_000,
      paidCount: 1,
      totalCount: 2,
      pct: 33,
      state: "dp",
      hasLinkedPaid: true,
    });
  });

  it("tetap mendeteksi DP yang masuk di tahap prospek (mis. kontrak/negosiasi)", () => {
    const prog = computeLeadPaymentProgress(
      { stage: "contract", value: 20_000_000, paid_on: null },
      [pay({ id: "r1", amount: 5_000_000, status: "paid" })],
    );
    expect(prog.state).toBe("dp");
    expect(prog.paidAmount).toBe(5_000_000);
    expect(prog.remainingAmount).toBe(15_000_000);
    expect(prog.pct).toBe(25);
  });

  it("lead lunas tanpa baris tertaut dihitung 100% dari nilai lead", () => {
    const prog = computeLeadPaymentProgress({ stage: "installed", value: 15_000_000, paid_on: "2026-11-20" }, []);
    expect(prog).toMatchObject({
      paidAmount: 15_000_000,
      remainingAmount: 0,
      pct: 100,
      state: "paid",
      hasLinkedPaid: false,
    });
  });

  it("lead tahap won tanpa DP berstatus unpaid", () => {
    const prog = computeLeadPaymentProgress({ stage: "won", value: 12_000_000, paid_on: null }, []);
    expect(prog).toMatchObject({
      paidAmount: 0,
      remainingAmount: 12_000_000,
      pct: 0,
      state: "unpaid",
    });
  });
});

describe("tab meja kerja penjualan", () => {
  it("memetakan parameter URL lama ke tab baru", () => {
    expect(resolveSalesTab("aktif")).toBe("prospek");
    expect(resolveSalesTab("closing")).toBe("tagihan");
    expect(resolveSalesTab("purna_jual")).toBe("purna_jual");
    expect(resolveSalesTab(undefined)).toBe("prospek");
  });

  it("memisahkan prospek murni vs prospek yang sudah masuk DP ke tab tagihan tanpa ganda", () => {
    const leadKontrak = { stage: "contract" as const, value: 10_000_000, paid_on: null };
    expect(matchesSalesTab(leadKontrak, [], "prospek")).toBe(true);
    expect(matchesSalesTab(leadKontrak, [], "tagihan")).toBe(false);

    const dp = [pay({ amount: 3_000_000, status: "paid" })];
    expect(matchesSalesTab(leadKontrak, dp, "prospek")).toBe(false);
    expect(matchesSalesTab(leadKontrak, dp, "tagihan")).toBe(true);
    expect(paymentBadgeInfo(leadKontrak, dp)).toEqual({ label: "DP / SEBAGIAN", state: "dp" });
  });

  it("lead tahap work_order / installed dengan DP 50% (paid_on null) tetap berstatus DP & bisa ditandai Lunas (migrasi 112)", () => {
    const dp50 = [pay({ amount: 15_000_000, status: "paid" })];
    const leadInstalledDp = { stage: "installed" as const, value: 30_000_000, paid_on: null };
    expect(isLeadPaid(leadInstalledDp)).toBe(false);
    expect(canSettleLead(leadInstalledDp)).toBe(true);
    expect(computeLeadPaymentProgress(leadInstalledDp, dp50)).toMatchObject({
      state: "dp",
      paidAmount: 15_000_000,
      remainingAmount: 15_000_000,
    });
    expect(matchesSalesTab(leadInstalledDp, dp50, "tagihan")).toBe(true);
    expect(matchesSalesTab(leadInstalledDp, dp50, "purna_jual")).toBe(true);

    const leadInstalledPaid = { stage: "installed" as const, value: 30_000_000, paid_on: "2026-12-22" };
    expect(isLeadPaid(leadInstalledPaid)).toBe(true);
    expect(canSettleLead(leadInstalledPaid)).toBe(false);
    expect(matchesSalesTab(leadInstalledPaid, dp50, "tagihan")).toBe(false);
    expect(matchesSalesTab(leadInstalledPaid, dp50, "purna_jual")).toBe(true);
  });
});

describe("format label keterangan pendapatan", () => {
  it("menyimpan customer + nomor lead untuk KPI dan memotong bersih saat diedit", () => {
    const desc = formatLeadPaymentDescription("PT Tambak", "LD-2026-015", "DP 30%");
    expect(desc).toBe("PT Tambak (LD-2026-015) · DP 30%");
    expect(extractLeadPaymentLabel(desc, "PT Tambak", "LD-2026-015")).toBe("DP 30%");
    // Keterangan impor lama tetap utuh.
    expect(extractLeadPaymentLabel("Beli 2 mini aerator (DP)", "Pak Sodikin", "LD-2026-002")).toBe(
      "Beli 2 mini aerator (DP)",
    );
  });
});

describe("computeMonthlyCashIn (sinkron KPI)", () => {
  it("menghitung DP pada bulan masuknya, tidak dobel untuk pembayaran gabungan, dan tetap menghitung lead lunas tanpa tautan", () => {
    const leads = [
      { id: "l1", sales_id: "s1", value: 30_000_000, paid_on: null }, // baru DP Des
      { id: "l2", sales_id: "s1", value: 15_000_000, paid_on: "2026-12-05" }, // lunas langsung Des
      { id: "l3", sales_id: "s2", value: 50_000_000, paid_on: "2026-12-01" }, // pembayaran gabungan dengan l4
      { id: "l4", sales_id: "s2", value: 20_000_000, paid_on: "2026-12-01" },
    ];
    const sharedPay = pay({ id: "rev-shared", revenue_date: "2026-12-01", amount: 70_000_000, shared: true });
    const paymentsByLead: Record<string, LeadPayment[]> = {
      l1: [
        pay({ id: "rev-dp", revenue_date: "2026-12-12", amount: 10_000_000, status: "paid" }),
        pay({ id: "rev-plan", revenue_date: "2026-12-28", amount: 20_000_000, status: "unpaid" }),
      ],
      l2: [],
      l3: [sharedPay],
      l4: [sharedPay],
    };

    const res = computeMonthlyCashIn(leads, paymentsByLead, "2026-12");
    expect(res.totalCashIn).toBe(95_000_000); // 10jt + 15jt + 70jt (tidak dobel)
    expect(res.cashInCount).toBe(3);
    expect(res.bySales.get("s1")).toBe(25_000_000);
    expect(res.bySales.get("s2")).toBe(70_000_000);
  });
});

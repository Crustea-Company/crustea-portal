import { describe, expect, it } from "vitest";
import {
  buildCustomerWhatsAppText,
  buildVendorWhatsAppText,
  canManageTicket,
  computeTicketSlaDue,
  countPrecheckDone,
  normalizePrecheck,
  ticketActionFor,
  ticketSlaAlertOf,
  type AfterSalesTicket,
} from "./after-sales";
import { canManageAssets, canPlaceAssets, canRegisterAssets } from "./sales";

describe("after-sales (Paket D: Tiket P1/P2/P3, L1/L2/L3, Cek Awal)", () => {
  it("menghitung checklist 4 cek awal sebelum kirim teknisi", () => {
    const p = normalizePrecheck({ sim_ok: true, power_ok: true, signal_ok: false });
    expect(p).toEqual({ sim_ok: true, power_ok: true, signal_ok: false, device_ok: false });
    expect(countPrecheckDone(p)).toBe(2);
  });

  it("menentukan hak pengelolaan tiket sesuai SOP & perluasan BDS", () => {
    const t = { opened_by: "u-open" };
    expect(canManageTicket({ id: "u-sales", app_role: "staff", dept_code: "BDS" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-bds-other", app_role: "staff", dept_code: "BDS" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-to", app_role: "staff", dept_code: "TO" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-aq", app_role: "staff", dept_code: "AQ" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-fa", app_role: "staff", dept_code: "FA" }, t, "u-sales")).toBe(false);
  });

  it("memberi akses penuh /aset untuk tim BDS (migrasi 124)", () => {
    const bdsStaff = { id: "u-bds", app_role: "staff", dept_code: "BDS" };
    expect(canManageAssets(bdsStaff)).toBe(true);
    expect(canRegisterAssets(bdsStaff)).toBe(true);
    expect(canPlaceAssets(bdsStaff)).toBe(true);
  });

  it("menghitung SLA otomatis PLTS (+14 hr) & Non-PLTS (+7 hr) serta aturan di luar garansi", () => {
    expect(
      computeTicketSlaDue({
        slaCategory: "plts",
        warrantyDecision: "in_warranty",
        servicePaidAt: null,
        baseDate: "2026-12-25",
      }),
    ).toBe("2027-01-08");
    expect(
      computeTicketSlaDue({
        slaCategory: "non_plts",
        warrantyDecision: "pending",
        servicePaidAt: null,
        baseDate: "2026-12-25",
      }),
    ).toBe("2027-01-01");
    expect(
      computeTicketSlaDue({
        slaCategory: "plts",
        warrantyDecision: "out_of_warranty",
        servicePaidAt: null,
        baseDate: "2026-12-25",
      }),
    ).toBeNull();
    expect(
      computeTicketSlaDue({
        slaCategory: "plts",
        warrantyDecision: "out_of_warranty",
        servicePaidAt: "2026-12-28",
        baseDate: "2026-12-25",
      }),
    ).toBe("2027-01-11");

    expect(
      ticketSlaAlertOf(
        {
          status: "in_progress",
          sla_due_on: "2026-12-20",
          sla_category: "plts",
          warranty_decision: "in_warranty",
          service_paid_at: null,
        },
        "2026-12-25",
      ),
    ).toMatchObject({ state: "overdue", daysLeft: -5 });

    expect(
      ticketSlaAlertOf(
        {
          status: "new",
          sla_due_on: null,
          sla_category: "plts",
          warranty_decision: "out_of_warranty",
          service_paid_at: null,
        },
        "2026-12-25",
      ),
    ).toMatchObject({ state: "waiting_payment" });
  });

  it("mengarahkan antrian tiket Beranda ke peran yang tepat (TO untuk L2, Head TO untuk L3, Order Owner saat Selesai)", () => {
    expect(
      ticketActionFor(
        { id: "u-to", app_role: "staff", dept_code: "TO" },
        { status: "new", level: "l2", priority: "p1", lead_sales_id: "u-sales" },
      ),
    ).toBe("Tangani tiket P1");

    expect(
      ticketActionFor(
        { id: "u-hto", app_role: "head", dept_code: "TO" },
        { status: "in_progress", level: "l3", priority: "p1", lead_sales_id: "u-sales" },
      ),
    ).toBe("Eskalasi L3 (P1)");

    expect(
      ticketActionFor(
        { id: "u-sales", app_role: "staff", dept_code: "BDS" },
        { status: "resolved", level: "l2", priority: "p2", lead_sales_id: "u-sales" },
      ),
    ).toBe("Konfirmasi customer & tutup tiket");

    expect(
      ticketActionFor(
        { id: "u-sales", app_role: "staff", dept_code: "BDS" },
        { status: "closed", level: "l2", priority: "p2", lead_sales_id: "u-sales" },
      ),
    ).toBeNull();
  });

  it("menyertakan ID Unit QR (device_uid) di template WA Vendor dan menyusun WA Pelanggan", () => {
    const sample: AfterSalesTicket = {
      id: "t1",
      number: "TK-2026-0009",
      lead_id: null,
      asset_id: "a1",
      priority: "p1",
      level: "l2",
      status: "in_progress",
      program_label: null,
      title: "Inverter mati",
      symptoms: "Error E04",
      precheck: {},
      opened_by: "u1",
      assigned_to: null,
      root_cause: null,
      resolution: null,
      survey_score: null,
      survey_benefit: null,
      survey_improve: null,
      survey_at: null,
      opened_at: "2026-12-25T08:00:00Z",
      updated_at: "2026-12-25T08:00:00Z",
      closed_at: null,
      sla_category: "plts",
      warranty_decision: "out_of_warranty",
      warranty_reason: "Lewat masa garansi 6 bulan",
      vendor_name: "HSP",
      wo_number: "WO-2026-09",
      service_quote_status: "sent",
      service_quote_amount: 1500000,
      service_quote_items: [],
      service_paid_at: null,
      sla_due_on: null,
      manufacturer_claim_status: "none",
      customer_name: "PT Royal Korindah",
      asset: { id: "a1", code: "AST-2026-001", name: "PLTS 20 kWp", device_uid: "PLTS26KDE01", imei: "86521305" },
    };
    const waVendor = buildVendorWhatsAppText(sample, "https://internal.crustea.id/vendor-tiket/tok");
    expect(waVendor).toContain("ID Unit (QR): PLTS26KDE01");
    expect(waVendor).toContain("WO-2026-09");
    expect(waVendor).toContain("https://internal.crustea.id/vendor-tiket/tok");

    const waCust = buildCustomerWhatsAppText(sample);
    expect(waCust).toContain("PT Royal Korindah");
    expect(waCust).toContain("PLTS26KDE01");
    expect(waCust).toContain("Non-PKP");
  });
});

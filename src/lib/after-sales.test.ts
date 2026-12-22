import { describe, expect, it } from "vitest";
import { canManageTicket, countPrecheckDone, normalizePrecheck, ticketActionFor } from "./after-sales";

describe("after-sales (Paket D: Tiket P1/P2/P3, L1/L2/L3, Cek Awal)", () => {
  it("menghitung checklist 4 cek awal sebelum kirim teknisi", () => {
    const p = normalizePrecheck({ sim_ok: true, power_ok: true, signal_ok: false });
    expect(p).toEqual({ sim_ok: true, power_ok: true, signal_ok: false, device_ok: false });
    expect(countPrecheckDone(p)).toBe(2);
  });

  it("menentukan hak pengelolaan tiket sesuai SOP", () => {
    const t = { opened_by: "u-open" };
    expect(canManageTicket({ id: "u-sales", app_role: "staff", dept_code: "BDS" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-to", app_role: "staff", dept_code: "TO" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-aq", app_role: "staff", dept_code: "AQ" }, t, "u-sales")).toBe(true);
    expect(canManageTicket({ id: "u-fa", app_role: "staff", dept_code: "FA" }, t, "u-sales")).toBe(false);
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
});

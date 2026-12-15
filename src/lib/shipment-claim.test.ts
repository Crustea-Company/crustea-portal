import { describe, expect, it } from "vitest";
import { REIMBURSE_CATEGORIES, REIMBURSE_TITLE_MAX } from "@/lib/requests";
import { canClaimShipment, reimburseDraft, shipmentJournalStatus, type ShipmentClaim } from "@/lib/shipment-claim";

// Audit I-3 (migrasi 082): reimburse ongkir dari kiriman + ongkir proyek ke jurnal.
const base: ShipmentClaim = {
  id: "s1",
  number: "K-031",
  purpose: "Kirim EBII ke Jepara",
  stage: "done",
  total_cost: 350000,
  paid_by: "employee",
  payer_name: "Budi",
  ship_date: "2026-12-01",
  received_on: "2026-12-03",
  nota_url: "https://contoh/nota",
};

describe("canClaimShipment (sama dengan check_request_shipment)", () => {
  it("hanya ongkir ditalangi karyawan, ada nilainya, kiriman tidak batal", () => {
    expect(canClaimShipment(base)).toBe(true);
    expect(canClaimShipment({ ...base, stage: "received" })).toBe(true);
    expect(canClaimShipment({ ...base, paid_by: "finance" })).toBe(false);
    expect(canClaimShipment({ ...base, paid_by: "customer" })).toBe(false);
    expect(canClaimShipment({ ...base, paid_by: null })).toBe(false);
    expect(canClaimShipment({ ...base, total_cost: 0 })).toBe(false);
    expect(canClaimShipment({ ...base, stage: "cancelled" })).toBe(false);
  });
});

describe("reimburseDraft", () => {
  it("mengisi uraian, nilai, kategori transportasi, tanpa mission report", () => {
    const d = reimburseDraft(base, "2026-12-05");
    expect(d.description).toBe("Ongkir K-031: Kirim EBII ke Jepara");
    expect(d.amount).toBe(350000);
    expect(d.transaction_date).toBe("2026-12-01");
    expect(d.categories).toEqual(["Biaya Transportasi"]);
    expect((REIMBURSE_CATEGORIES as readonly string[]).includes(d.categories[0])).toBe(true);
    expect(d.mission).toBeNull();
    expect(d.no_mission_reason).toContain("K-031");
  });
  it("tanggal kirim di masa depan / kosong = hari ini; uraian dipotong", () => {
    expect(reimburseDraft({ ...base, ship_date: "2026-12-09" }, "2026-12-05").transaction_date).toBe("2026-12-05");
    expect(reimburseDraft({ ...base, ship_date: null }, "2026-12-05").transaction_date).toBe("2026-12-05");
    expect(reimburseDraft({ ...base, purpose: "x".repeat(400) }, "2026-12-05").description.length).toBe(REIMBURSE_TITLE_MAX);
  });
});

describe("shipmentJournalStatus (sama dengan record_shipment_project_cost)", () => {
  it("Lunas bila dibayar F&A atau reimburse sudah ditransfer", () => {
    expect(shipmentJournalStatus("finance", false)).toBe("paid");
    expect(shipmentJournalStatus("employee", true)).toBe("paid");
    expect(shipmentJournalStatus("employee", false)).toBe("unpaid");
  });
});

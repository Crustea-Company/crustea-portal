// Reimburse ongkir dari kiriman + ongkir kiriman proyek ke jurnal (audit I-3, migrasi 082).
// Aturan resmi di database: check_request_shipment, record_shipment_project_cost.

import { REIMBURSE_TITLE_MAX, type ReimburseInput } from "./requests";

export type ShipmentClaim = {
  id: string;
  number: string | null;
  purpose: string;
  stage: string;
  total_cost: number | null;
  paid_by: string | null;
  payer_name: string | null;
  ship_date: string | null;
  received_on: string | null;
  nota_url: string | null;
};

export const SHIPMENT_CLAIM_COLUMNS =
  "id, number, purpose, stage, total_cost, paid_by, payer_name, ship_date, received_on, nota_url";

// Boleh diajukan reimburse: ongkir ditalangi karyawan, sudah ada nilainya, kiriman tidak batal.
export function canClaimShipment(s: Pick<ShipmentClaim, "paid_by" | "total_cost" | "stage">): boolean {
  return s.paid_by === "employee" && (s.total_cost ?? 0) > 0 && s.stage !== "cancelled";
}

// Isian awal form reimburse dari kiriman. Tanggal transaksi = tanggal kirim (tidak di masa depan).
export function reimburseDraft(s: ShipmentClaim, today: string): ReimburseInput {
  const date = s.ship_date && s.ship_date <= today ? s.ship_date : today;
  const label = s.number ?? "kiriman";
  return {
    transaction_date: date,
    description: `Ongkir ${label}: ${s.purpose}`.slice(0, REIMBURSE_TITLE_MAX),
    details: "",
    categories: ["Biaya Transportasi"],
    category_other: "",
    amount: s.total_cost ?? 0,
    mission: null,
    no_mission_reason: `Ongkir pengiriman ${label} (bukan kegiatan dinas).`,
  };
}

// Status baris jurnal ongkir (sama dengan record_shipment_project_cost).
export function shipmentJournalStatus(paidBy: string | null, reimbursePaid: boolean): "paid" | "unpaid" {
  return paidBy === "finance" || reimbursePaid ? "paid" : "unpaid";
}

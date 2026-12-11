import { describe, expect, it } from "vitest";
import {
  computePaymentProgress,
  extractLastRupiah,
  parseDetailsTextToItems,
  suggestPaymentItemsFromRequest,
  type PaymentItem,
} from "./payment-progress";

describe("payment-progress", () => {
  it("mengambil nominal rupiah terakhir pada baris transaksi termasuk pengurangan/sisa", () => {
    expect(extractLastRupiah("Pembelian Aset Demo: Sinar Subang 88 | 1x Stop Kontak Rol 15 m | Rp65.000")).toBe(65000);
    expect(extractLastRupiah("Toko Sumber Laris | 1x Tali rafia | Rp22.000")).toBe(22000);
    expect(
      extractLastRupiah(
        "Transportasi: Lalamove Bram | Jasa angkut | Rp800.000 - Rp500.000 (sudah dibayar Mba Reza) = Rp300.000",
      ),
    ).toBe(300000);
    expect(extractLastRupiah("1. Pembelian kartu flazz = Rp. 48.000")).toBe(48000);
    expect(extractLastRupiah("2. Pengisian e-money PP Cikarang - PIK 2 = 50.000")).toBe(50000);
  });

  it("memecah detail transaksi reimburse multi-baris menjadi daftar poin pembayaran", () => {
    const details = [
      "1. Pembelian Aset Demo: Sinar Subang 88 – Toko Listrik (Pasar Pujasera Subang) | 1x Stop Kontak Rol 15 m | Rp65.000",
      "2. Pembelian Aset Demo: Toko Sumber Laris (Karanganyar, Subang) | 1x Tali rafia | Rp22.000",
      "3. Transportasi: Lalamove Bram (diterima dari Rafi) | Jasa angkut dari Arcamanik ke Legonkulon | Rp800.000 - Rp500.000 (sudah dibayar Mba Reza) = Rp300.000",
    ].join("\n");

    const items = parseDetailsTextToItems(details);
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.amount)).toEqual([65000, 22000, 300000]);
    expect(items[0].label).not.toContain("1.");
    expect(items.every((i) => !i.paid)).toBe(true);
  });

  it("menghitung progres sebagian ditransfer dan sisa nominal dengan akurat", () => {
    const items: PaymentItem[] = [
      { id: "p-1", label: "Stop Kontak Rol 15 m", amount: 65000, paid: false, paid_on: null, note: "" },
      { id: "p-2", label: "Tali rafia", amount: 22000, paid: false, paid_on: null, note: "" },
      { id: "p-3", label: "Lalamove Bram", amount: 300000, paid: true, paid_on: "2026-12-11", note: "TF BCA" },
    ];
    const prog = computePaymentProgress(387000, "approved", null, items);
    expect(prog.state).toBe("partial");
    expect(prog.totalItems).toBe(3);
    expect(prog.paidItems).toBe(1);
    expect(prog.unpaidItems).toBe(2);
    expect(prog.paidAmount).toBe(300000);
    expect(prog.remainingAmount).toBe(87000);
    expect(prog.pct).toBe(78);

    const paid = computePaymentProgress(387000, "paid", "2026-12-11", items);
    expect(paid.state).toBe("paid");
    expect(paid.remainingAmount).toBe(0);
    expect(paid.pct).toBe(100);
  });

  it("memecah komponen biaya perjalanan dinas otomatis menjadi poin pembayaran", () => {
    const items = suggestPaymentItemsFromRequest({
      kind: "travel",
      title: "Dinas Serang",
      amount: 2250000,
      data: {
        calc: {
          days: 3,
          nights: 2,
          daily_total: 450000,
          hotel: 1000000,
          local_transport: 0,
          ticket: 800000,
          private_vehicle: 0,
          representation: 0,
        },
      },
    });
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.amount)).toEqual([450000, 1000000, 800000]);
  });
});

import { describe, expect, it } from "vitest";
import {
  addMonthsIso,
  dataPlanAlertOf,
  hasAssetIotInfo,
  hasAssetWarrantyInfo,
  normalizeCustomFields,
  shouldSeeDataPlanAlert,
  shouldSeeWarrantyAlert,
  warrantyAlertOf,
} from "./asset-iot";

describe("asset-iot (Paket C: Tracker Perangkat IoT & Pengingat Kuota H-7/H-2)", () => {
  it("mengklasifikasikan status kuota: habis, H-2, H-7, aktif, dan kosong", () => {
    const today = "2026-12-22";
    expect(dataPlanAlertOf(null, today).level).toBe("none");
    expect(dataPlanAlertOf("2026-12-20", today)).toMatchObject({ level: "expired", daysLeft: -2, needsAction: true });
    expect(dataPlanAlertOf("2026-12-22", today)).toMatchObject({ level: "h2", daysLeft: 0, needsAction: true });
    expect(dataPlanAlertOf("2026-12-24", today)).toMatchObject({ level: "h2", daysLeft: 2, needsAction: true });
    expect(dataPlanAlertOf("2026-12-27", today)).toMatchObject({ level: "h7", daysLeft: 5, needsAction: true });
    expect(dataPlanAlertOf("2027-01-15", today)).toMatchObject({ level: "active", needsAction: false });
  });

  it("menentukan penerima peringatan kuota sesuai penanggung biaya di SOP", () => {
    expect(shouldSeeDataPlanAlert({ app_role: "staff", dept_code: "TO" }, "customer")).toBe(true);
    expect(shouldSeeDataPlanAlert({ app_role: "staff", dept_code: "FA" }, "crustea")).toBe(true);
    expect(shouldSeeDataPlanAlert({ app_role: "staff", dept_code: "FA" }, "customer")).toBe(false);
    expect(shouldSeeDataPlanAlert({ app_role: "staff", dept_code: "BDS" }, "customer")).toBe(true);
    expect(shouldSeeDataPlanAlert({ app_role: "staff", dept_code: "BDS" }, "crustea")).toBe(false);
    expect(shouldSeeDataPlanAlert({ app_role: "staff", dept_code: "DM" }, "crustea")).toBe(false);
  });

  it("mendeteksi apakah aset memiliki informasi IoT/SIM", () => {
    expect(hasAssetIotInfo({})).toBe(false);
    expect(hasAssetIotInfo({ sim_number: "08123456789" })).toBe(true);
  });

  it("menghitung tanggal habis garansi +6 bulan otomatis dari BAST dan status peringatannya", () => {
    expect(addMonthsIso("2026-01-31", 6)).toBe("2026-07-31");
    expect(addMonthsIso("2026-08-31", 6)).toBe("2027-02-28");
    const today = "2026-12-25";
    expect(warrantyAlertOf(null, today).level).toBe("none");
    expect(warrantyAlertOf("2026-12-20", today)).toMatchObject({ level: "expired", daysLeft: -5, needsAction: true });
    expect(warrantyAlertOf("2026-12-30", today)).toMatchObject({ level: "h7", daysLeft: 5, needsAction: true });
    expect(warrantyAlertOf("2027-01-05", today)).toMatchObject({ level: "h14", daysLeft: 11, needsAction: true });
    expect(warrantyAlertOf("2027-03-01", today)).toMatchObject({ level: "active", needsAction: false });
    expect(shouldSeeWarrantyAlert({ app_role: "staff", dept_code: "BDS" })).toBe(true);
    expect(shouldSeeWarrantyAlert({ app_role: "staff", dept_code: "TO" })).toBe(true);
    expect(shouldSeeWarrantyAlert({ app_role: "staff", dept_code: "DM" })).toBe(false);
  });

  it("menormalkan kolom bebas aset dan mendeteksi info garansi/perangkat", () => {
    expect(normalizeCustomFields([{ label: " Inverter ", value: " Growatt 20kW " }, { label: "", value: "" }])).toEqual([
      { label: "Inverter", value: "Growatt 20kW" },
    ]);
    expect(hasAssetWarrantyInfo({})).toBe(false);
    expect(hasAssetWarrantyInfo({ imei: "86521305" })).toBe(true);
    expect(hasAssetWarrantyInfo({ custom_fields: [{ label: "MCB", value: "32A" }] })).toBe(true);
  });
});

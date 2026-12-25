// Pelacakan perangkat IoT, kartu SIM/kuota, kepemilikan, garansi, IMEI, vendor, & komponen (migrasi 111 & 124).
// Mengikuti SOP Order hingga After Sales (Hal. 5, 7–8) & kesepakatan 25 Des 2026:
// pengingat masa aktif paket data H-7 / H-2 serta pengingat masa garansi H-14 / H-7 / habis (+6 bulan otomatis dari BAST).

export type ConnectionType = "sim" | "wifi" | "none" | "other";
export type DataPlanPayer = "crustea" | "customer" | "program";
export type OwnershipType = "crustea" | "customer" | "grant_program" | "lease";

export type AssetCustomField = {
  label: string;
  value: string;
};

export type AssetComponentSwap = {
  id: number;
  asset_id: string;
  swapped_on: string;
  component_name: string;
  old_serial: string | null;
  new_serial: string | null;
  vendor_name: string | null;
  ticket_id: string | null;
  note: string | null;
  created_at: string;
  creator?: { full_name: string } | null;
  ticket?: { id: string; number: string } | null;
};

export type AssetIotFields = {
  device_uid: string | null;
  connection_type: ConnectionType | null;
  sim_number: string | null;
  sim_operator: string | null;
  data_plan_expires_on: string | null;
  data_plan_payer: DataPlanPayer | null;
  ownership_type: OwnershipType | null;
};

export type AssetWarrantyFields = {
  imei: string | null;
  warranty_expires_on: string | null;
  vendor_name: string | null;
  custom_fields: AssetCustomField[];
};

export const CONNECTION_TYPES: Record<ConnectionType, string> = {
  sim: "Kartu SIM / Seluler",
  wifi: "Wi-Fi",
  none: "Tanpa internet (offline)",
  other: "Lainnya",
};

export const DATA_PLAN_PAYERS: Record<DataPlanPayer, string> = {
  crustea: "Ditanggung Crustea (Finance)",
  customer: "Ditanggung Customer (via Order Owner)",
  program: "Anggaran Program (CSR / P4G)",
};

export const OWNERSHIP_TYPES: Record<OwnershipType, string> = {
  crustea: "Milik Crustea",
  customer: "Milik Customer",
  grant_program: "Hibah / Program (CSR / P4G)",
  lease: "Pinjam pakai / Sewa",
};

export type DataPlanAlertLevel = "expired" | "h2" | "h7" | "active" | "none";

export type DataPlanAlert = {
  level: DataPlanAlertLevel;
  daysLeft: number | null;
  label: string;
  badgeStyle: string;
  needsAction: boolean;
};

export type WarrantyAlertLevel = "expired" | "h7" | "h14" | "active" | "none";

export type WarrantyAlert = {
  level: WarrantyAlertLevel;
  daysLeft: number | null;
  label: string;
  badgeStyle: string;
  needsAction: boolean;
};

export const DEFAULT_WARRANTY_MONTHS = 6;

export function isConnectionType(v: unknown): v is ConnectionType {
  return v === "sim" || v === "wifi" || v === "none" || v === "other";
}

export function isDataPlanPayer(v: unknown): v is DataPlanPayer {
  return v === "crustea" || v === "customer" || v === "program";
}

export function isOwnershipType(v: unknown): v is OwnershipType {
  return v === "crustea" || v === "customer" || v === "grant_program" || v === "lease";
}

export function normalizeCustomFields(raw: unknown): AssetCustomField[] {
  if (!Array.isArray(raw)) return [];
  const out: AssetCustomField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const label = typeof o.label === "string" ? o.label.trim() : "";
    const value = typeof o.value === "string" ? o.value.trim() : "";
    if (!label && !value) continue;
    out.push({ label: label || "Detail", value });
  }
  return out;
}

// Tambah N bulan ke tanggal YYYY-MM-DD (dipakai untuk hitung otomatis garansi +6 bulan dari BAST).
export function addMonthsIso(ymd: string | null | undefined, months = DEFAULT_WARRANTY_MONTHS): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const ny = Math.floor(totalMonths / 12);
  const nm = (totalMonths % 12) + 1;
  const maxDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const nd = Math.min(d, maxDay);
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

function diffDaysIso(targetIso: string, todayIso: string): number {
  const [ty, tm, td] = targetIso.split("-").map(Number);
  const [ny, nm, nd] = todayIso.split("-").map(Number);
  const a = Date.UTC(ty, tm - 1, td);
  const b = Date.UTC(ny, nm - 1, nd);
  return Math.round((a - b) / 86_400_000);
}

// Hitung status peringatan masa aktif paket data sesuai SOP Hal. 7 (pengingat H-7 dan H-2).
export function dataPlanAlertOf(expiresOn: string | null | undefined, today: string): DataPlanAlert {
  if (!expiresOn || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
    return { level: "none", daysLeft: null, label: "", badgeStyle: "", needsAction: false };
  }
  const daysLeft = diffDaysIso(expiresOn, today);
  if (daysLeft < 0) {
    return {
      level: "expired",
      daysLeft,
      label: `Kuota habis (${Math.abs(daysLeft)} hr lalu)`,
      badgeStyle: "bg-red-100 text-red-800 border border-red-200",
      needsAction: true,
    };
  }
  if (daysLeft <= 2) {
    return {
      level: "h2",
      daysLeft,
      label: daysLeft === 0 ? "Kuota habis hari ini!" : `Kuota H-${daysLeft} (segera perpanjang!)`,
      badgeStyle: "bg-orange-100 text-orange-900 border border-orange-300",
      needsAction: true,
    };
  }
  if (daysLeft <= 7) {
    return {
      level: "h7",
      daysLeft,
      label: `Kuota H-${daysLeft}`,
      badgeStyle: "bg-amber-100 text-amber-900 border border-amber-200",
      needsAction: true,
    };
  }
  return {
    level: "active",
    daysLeft,
    label: `Kuota aktif (${daysLeft} hr)`,
    badgeStyle: "bg-brand-50 text-brand-800 border border-brand-200",
    needsAction: false,
  };
}

// Hitung status peringatan masa garansi perangkat (mirip pengingat kuota SIM: H-14, H-7, dan habis).
export function warrantyAlertOf(expiresOn: string | null | undefined, today: string): WarrantyAlert {
  if (!expiresOn || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
    return { level: "none", daysLeft: null, label: "", badgeStyle: "", needsAction: false };
  }
  const daysLeft = diffDaysIso(expiresOn, today);
  if (daysLeft < 0) {
    return {
      level: "expired",
      daysLeft,
      label: `Garansi habis (${Math.abs(daysLeft)} hr lalu)`,
      badgeStyle: "bg-red-100 text-red-800 border border-red-200",
      needsAction: true,
    };
  }
  if (daysLeft <= 7) {
    return {
      level: "h7",
      daysLeft,
      label: daysLeft === 0 ? "Garansi habis hari ini!" : `Garansi H-${daysLeft}`,
      badgeStyle: "bg-orange-100 text-orange-900 border border-orange-300",
      needsAction: true,
    };
  }
  if (daysLeft <= 14) {
    return {
      level: "h14",
      daysLeft,
      label: `Garansi H-${daysLeft}`,
      badgeStyle: "bg-amber-100 text-amber-900 border border-amber-200",
      needsAction: true,
    };
  }
  return {
    level: "active",
    daysLeft,
    label: `Garansi aktif (${daysLeft} hr)`,
    badgeStyle: "bg-brand-50 text-brand-800 border border-brand-200",
    needsAction: false,
  };
}

export function hasAssetIotInfo(a: Partial<AssetIotFields>): boolean {
  return Boolean(
    a.device_uid ||
      a.connection_type ||
      a.sim_number ||
      a.sim_operator ||
      a.data_plan_expires_on ||
      a.data_plan_payer ||
      a.ownership_type,
  );
}

export function hasAssetWarrantyInfo(a: Partial<AssetWarrantyFields>): boolean {
  return Boolean(
    a.imei ||
      a.warranty_expires_on ||
      a.vendor_name ||
      (Array.isArray(a.custom_fields) && a.custom_fields.length > 0),
  );
}

// Siapa yang menerima peringatan kuota di Beranda (SOP Hal. 7):
// - Tim Teknologi (TO), Admin, CEO: pantau semua perangkat.
// - Finance (FA): perangkat yang ditanggung Crustea atau Program.
// - Sales (BDS) & Aquaculture (AQ): perangkat yang ditanggung Customer atau Program.
export function shouldSeeDataPlanAlert(
  me: { app_role: string; dept_code?: string | null },
  payer: DataPlanPayer | null | undefined,
): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo" || me.dept_code === "TO") return true;
  if (me.dept_code === "FA") return payer === "crustea" || payer === "program" || !payer;
  if (me.dept_code === "BDS" || me.dept_code === "AQ") return payer === "customer" || payer === "program";
  return false;
}

// Siapa yang menerima peringatan garansi habis di Beranda:
// Tim Teknologi (TO), Sales (BDS), Admin, CEO, dan Aquaculture (AQ).
export function shouldSeeWarrantyAlert(me: { app_role: string; dept_code?: string | null }): boolean {
  return (
    me.app_role === "admin" ||
    me.app_role === "ceo" ||
    me.dept_code === "TO" ||
    me.dept_code === "BDS" ||
    me.dept_code === "AQ"
  );
}

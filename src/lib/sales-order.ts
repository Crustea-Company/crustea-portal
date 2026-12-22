// Aturan & pembantu Paket A SOP Order hingga After Sales pada modul Penjualan (migrasi 110):
// Jalur Order & Order Owner, Data Teknis/Baseline Tambak, Persetujuan Data UU PDP, & Jadwal Onboarding.

export type OrderChannel = "direct" | "csr_grant" | "p4g" | "lease_other";
export type DataConsentStatus = "pending" | "granted" | "revoked";
export type OnboardingKey = "h1" | "h7" | "h30" | "cycle_end";
export type BenefitStatus = "terbukti" | "belum_terbukti";

export type PondSpecs = {
  commodity?: string;
  pond_count?: string;
  pond_area_m2?: string;
  power_source?: string;
  power_capacity?: string;
  signal_quality?: string;
  baseline_energy?: string;
  baseline_production?: string;
};

export type OnboardingCheckEntry = {
  done_at: string;
  done_by?: string;
  done_by_name?: string;
  note?: string;
  benefit_status?: BenefitStatus | null;
};

export type OnboardingChecks = Partial<Record<OnboardingKey, OnboardingCheckEntry>>;

export const ORDER_CHANNELS: Record<
  OrderChannel,
  {
    label: string;
    shortLabel: string;
    ownerRole: string;
    hint: string;
    badgeStyle: string;
  }
> = {
  direct: {
    label: "Pembelian langsung",
    shortLabel: "Langsung",
    ownerRole: "Sales",
    hint: "Petambak sebagai pembeli & pengguna; Order Owner = Sales.",
    badgeStyle: "bg-slate-100 text-slate-700",
  },
  csr_grant: {
    label: "Program CSR / Proyek lembaga",
    shortLabel: "CSR / Proyek",
    ownerRole: "Koordinator Program",
    hint: "Pemberi program membayar, petambak penerima menggunakan; Order Owner = Koordinator Program.",
    badgeStyle: "bg-sky-100 text-sky-900",
  },
  p4g: {
    label: "Champion Farmer P4G",
    shortLabel: "Program P4G",
    ownerRole: "Koordinator Program P4G",
    hint: "Mengikuti skema & laporan dampak triwulanan P4G; Order Owner = Koordinator Program P4G.",
    badgeStyle: "bg-violet-100 text-violet-900",
  },
  lease_other: {
    label: "Sewa / Pembiayaan / Skema lain",
    shortLabel: "Sewa / Lainnya",
    ownerRole: "Order Owner",
    hint: "Skema sewa, Solar-as-a-Service, atau pembiayaan petambak dengan perjanjian tambahan.",
    badgeStyle: "bg-amber-100 text-amber-900",
  },
};

export const DATA_CONSENT_OPTIONS: Record<
  DataConsentStatus,
  { label: string; style: string; note: string }
> = {
  pending: {
    label: "Belum ada persetujuan tertulis",
    style: "bg-slate-100 text-slate-700",
    note: "Tanpa persetujuan tertulis, data/foto customer wajib dianonimkan bila dipakai untuk konten atau laporan publik.",
  },
  granted: {
    label: "Disetujui tertulis (UU PDP)",
    style: "bg-brand-100 text-brand-900",
    note: "Customer telah menyetujui penggunaan data tambak/foto/testimoni sesuai ruang lingkup izin.",
  },
  revoked: {
    label: "Persetujuan dicabut customer",
    style: "bg-red-100 text-red-800",
    note: "Jangan gunakan nama, foto, atau data customer untuk konten. Koordinasikan takedown via corporate@crustea.id.",
  },
};

export const POWER_SOURCES = [
  "PLN 1 Fasa (220V)",
  "PLN 3 Fasa (380V)",
  "PLTS / Panel Surya",
  "Genset",
  "Campuran (PLN + PLTS/Genset)",
  "Belum dicek / Lainnya",
] as const;

export const SIGNAL_QUALITIES = [
  "Baik (4G stabil)",
  "Sedang (cukup untuk sensor)",
  "Lemah / Perlu antena penguat",
  "Belum dicek",
] as const;

export const ONBOARDING_MILESTONES: {
  key: OnboardingKey;
  title: string;
  offsetDays: number | null;
  description: string;
  picLabel: string;
  supportsBenefit: boolean;
}[] = [
  {
    key: "h1",
    title: "Cek H+1 — Data masuk",
    offsetDays: 1,
    description: "Pastikan perangkat online, data sensor masuk stabil ke dashboard EBII, dan paket data aktif.",
    picLabel: "Tim Teknologi",
    supportsBenefit: false,
  },
  {
    key: "h7",
    title: "Cek H+7 — Alarm & dashboard",
    offsetDays: 7,
    description: "Pastikan customer sudah membuka dashboard, memahami cara baca alarm, dan tindak lanjut awal.",
    picLabel: "Tim Teknologi & Order Owner",
    supportsBenefit: false,
  },
  {
    key: "h30",
    title: "Cek H+30 — Manfaat awal & survei",
    offsetDays: 30,
    description: "Bandingkan data 30 hari vs baseline pra-pasang, buat laporan manfaat awal, dan jalankan survei kepuasan 1–5.",
    picLabel: "Tim Teknologi & Order Owner",
    supportsBenefit: true,
  },
  {
    key: "cycle_end",
    title: "Akhir Siklus — Laporan manfaat siklus",
    offsetDays: null,
    description: "Susun laporan manfaat 1 halaman di akhir siklus budidaya (energi, SR, panen) sebagai dasar testimoni & dampak.",
    picLabel: "Tim Teknologi & Order Owner",
    supportsBenefit: true,
  },
];

export function isOrderChannel(v: unknown): v is OrderChannel {
  return v === "direct" || v === "csr_grant" || v === "p4g" || v === "lease_other";
}

export function isDataConsentStatus(v: unknown): v is DataConsentStatus {
  return v === "pending" || v === "granted" || v === "revoked";
}

export function normalizePondSpecs(raw: unknown): PondSpecs {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const clean = (k: keyof PondSpecs) => {
    const val = typeof o[k] === "string" ? o[k].trim() : "";
    return val || undefined;
  };
  return {
    commodity: clean("commodity"),
    pond_count: clean("pond_count"),
    pond_area_m2: clean("pond_area_m2"),
    power_source: clean("power_source"),
    power_capacity: clean("power_capacity"),
    signal_quality: clean("signal_quality"),
    baseline_energy: clean("baseline_energy"),
    baseline_production: clean("baseline_production"),
  };
}

export function hasPondSpecs(specs: PondSpecs | null | undefined): boolean {
  if (!specs) return false;
  return Object.values(specs).some((v) => typeof v === "string" && v.trim().length > 0);
}

export function normalizeOnboardingChecks(raw: unknown): OnboardingChecks {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const out: OnboardingChecks = {};
  for (const m of ONBOARDING_MILESTONES) {
    const entry = o[m.key];
    if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).done_at === "string") {
      const e = entry as Record<string, unknown>;
      out[m.key] = {
        done_at: String(e.done_at),
        done_by: typeof e.done_by === "string" ? e.done_by : undefined,
        done_by_name: typeof e.done_by_name === "string" ? e.done_by_name : undefined,
        note: typeof e.note === "string" ? e.note : undefined,
        benefit_status:
          e.benefit_status === "terbukti" || e.benefit_status === "belum_terbukti"
            ? e.benefit_status
            : null,
      };
    }
  }
  return out;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export type MilestoneScheduleState = "done" | "overdue" | "due_today" | "upcoming" | "flexible";

export type OnboardingMilestoneView = {
  key: OnboardingKey;
  title: string;
  description: string;
  picLabel: string;
  supportsBenefit: boolean;
  dueDate: string | null;
  state: MilestoneScheduleState;
  entry: OnboardingCheckEntry | null;
};

// Hitung jadwal & status tiap titik Onboarding berdasarkan tanggal instalasi (BAST) dan hari ini (WIB).
export function buildOnboardingSchedule(
  installedOn: string | null,
  checks: OnboardingChecks,
  today: string,
): OnboardingMilestoneView[] {
  return ONBOARDING_MILESTONES.map((m) => {
    const entry = checks[m.key] ?? null;
    const dueDate = installedOn && m.offsetDays !== null ? addDaysIso(installedOn, m.offsetDays) : null;
    let state: MilestoneScheduleState;
    if (entry) state = "done";
    else if (!dueDate) state = "flexible";
    else if (dueDate < today) state = "overdue";
    else if (dueDate === today) state = "due_today";
    else state = "upcoming";

    return {
      key: m.key,
      title: m.title,
      description: m.description,
      picLabel: m.picLabel,
      supportsBenefit: m.supportsBenefit,
      dueDate,
      state,
      entry,
    };
  });
}

// Hak mencatat progres Onboarding (harus cocok dengan RPC update_lead_onboarding di migrasi 110).
export function canUpdateLeadOnboarding(
  me: { id: string; app_role: string; dept_code?: string | null },
  lead: { sales_id: string; created_by: string | null },
): boolean {
  const isManager =
    (me.app_role === "head" && me.dept_code === "BDS") ||
    me.app_role === "ceo" ||
    me.app_role === "admin";
  return (
    lead.sales_id === me.id ||
    lead.created_by === me.id ||
    isManager ||
    me.dept_code === "TO" ||
    me.dept_code === "AQ"
  );
}

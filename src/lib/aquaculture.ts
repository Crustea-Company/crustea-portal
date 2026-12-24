// Aquaculture > Project Management (migrasi 015, docs/fase-2-3/10-aquaculture.md).
// Aturan alur resmi ada di database (change_aqua_stage, change_request_status); di sini label, hak akses
// untuk tampilan, dan rumus kelayakan finansial + RAB (sama dengan template Excel RAB Aquagrowth).

type Me = { id: string; dept_code: string | null; app_role: string };

// ---------- Proyek & Ruang Kerja ----------

export const PROJECT_TYPES = ["workspace", "aquagrowth", "mini_ras", "workshop", "training", "grant", "csr", "other"] as const;
export const PIPELINE_PROJECT_TYPES = ["aquagrowth", "mini_ras", "workshop", "training", "grant", "csr", "other"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const TYPE_LABEL: Record<ProjectType, string> = {
  workspace: "Ruang Kerja / Program",
  aquagrowth: "Aquagrowth",
  mini_ras: "Mini RAS",
  workshop: "Workshop",
  training: "Pelatihan",
  grant: "Grant",
  csr: "CSR",
  other: "Proyek lain",
};

export const TYPE_SHORT: Record<ProjectType, string> = {
  workspace: "Program",
  aquagrowth: "AQ",
  mini_ras: "RAS",
  workshop: "WS",
  training: "Latih",
  grant: "Grant",
  csr: "CSR",
  other: "Proyek",
};

// Warna default per departemen saat membuat ruang kerja baru (tetap bebas diganti pengguna).
export const DEPT_DEFAULT_COLOR: Record<string, ProjectColor> = {
  AQ: "brand",
  BDS: "blue",
  DM: "pink",
  TO: "orange",
  FA: "amber",
  CA: "purple",
  MGT: "slate",
};

export const PROJECT_COLORS = ["brand", "blue", "purple", "amber", "pink", "orange", "red", "slate"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export const PROJECT_COLOR_LABEL: Record<ProjectColor, string> = {
  brand: "Hijau Crustea",
  blue: "Biru",
  purple: "Ungu",
  amber: "Kuning",
  pink: "Merah Muda",
  orange: "Oranye",
  red: "Merah",
  slate: "Abu-abu",
};

export const PROJECT_COLOR_DOT: Record<ProjectColor, string> = {
  brand: "bg-brand-600",
  blue: "bg-sky-500",
  purple: "bg-violet-500",
  amber: "bg-amber-500",
  pink: "bg-pink-500",
  orange: "bg-orange-500",
  red: "bg-red-500",
  slate: "bg-slate-400",
};

export const PROJECT_COLOR_BADGE: Record<ProjectColor, string> = {
  brand: "bg-brand-50 text-brand-800 border-brand-200",
  blue: "bg-sky-50 text-sky-800 border-sky-200",
  purple: "bg-violet-50 text-violet-800 border-violet-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  pink: "bg-pink-50 text-pink-800 border-pink-200",
  orange: "bg-orange-50 text-orange-800 border-orange-200",
  red: "bg-red-50 text-red-700 border-red-200",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
};

export const PROJECT_PRIORITY_LABEL: Record<number, string> = { 1: "Tinggi", 2: "Sedang", 3: "Rendah" };
export const PROJECT_PRIORITY_STYLE: Record<number, string> = {
  1: "bg-red-100 text-red-700",
  2: "bg-amber-100 text-amber-800",
  3: "bg-slate-100 text-slate-700",
};

export const PROJECT_HEALTH_LABEL = {
  on_track: "Sesuai jadwal",
  at_risk: "Berisiko",
  off_track: "Terlambat",
} as const;
export type ProjectHealth = keyof typeof PROJECT_HEALTH_LABEL;
export const PROJECT_HEALTH_STYLE: Record<ProjectHealth, string> = {
  on_track: "bg-brand-100 text-brand-800",
  at_risk: "bg-amber-100 text-amber-800",
  off_track: "bg-red-100 text-red-700",
};

// Saran kategori Proyek lain (boleh diketik bebas).
export const OTHER_CATEGORIES = ["Aquatour", "Webinar", "Smallholder", "Event P4G", "Krasty Food"];

// Ruang Kerja / Program (migrasi 119): ruang kolaborasi ringan fokus tugas, milestone & laporan status.
export const isWorkspaceType = (t: ProjectType) => t === "workspace";

// Workspace, Grant, CSR (migrasi 024) dan Proyek lain (027): tanpa kelayakan finansial/RAB dan kontrak; alur sendiri (stagesOf).
export const isSimpleType = (t: ProjectType) => t === "workspace" || t === "grant" || t === "csr" || t === "other";

export const WORKSPACE_STAGES = ["planned", "execution", "on_hold", "completed"] as const;

export const AQUA_STAGES = [
  "opportunity",
  "plan",
  "fa_review",
  "ceo_review",
  "approved",
  "negotiation",
  "contract",
  "signed",
  "execution",
  "harvest",
  "completed",
] as const;

export const GRANT_STAGES = ["opportunity", "proposal", "submitted", "execution", "reporting", "completed"] as const;
// Proyek lain: tanpa "Proposal diajukan" (sama dengan simple_stages() di database).
export const OTHER_STAGES = ["opportunity", "proposal", "execution", "reporting", "completed"] as const;

export type AquaStage = (typeof WORKSPACE_STAGES)[number] | (typeof AQUA_STAGES)[number] | (typeof GRANT_STAGES)[number] | "cancelled";

export const stagesOf = (t: ProjectType): readonly AquaStage[] =>
  t === "workspace"
    ? WORKSPACE_STAGES
    : t === "other"
      ? OTHER_STAGES
      : isSimpleType(t)
        ? GRANT_STAGES
        : AQUA_STAGES.filter((s) => s !== "harvest" || t === "aquagrowth" || t === "mini_ras");

export const STAGE_LABEL: Record<AquaStage, string> = {
  planned: "Direncanakan",
  on_hold: "Ditunda",
  opportunity: "Identifikasi peluang",
  plan: "Kelayakan & RAB",
  fa_review: "Review F&A",
  ceo_review: "Menunggu CEO",
  approved: "Disetujui CEO",
  negotiation: "Presentasi & negosiasi",
  contract: "Proses kontrak",
  signed: "Kontrak ditandatangani",
  execution: "Eksekusi & monitoring",
  harvest: "Panen & penjualan hasil",
  completed: "Selesai",
  cancelled: "Batal",
  proposal: "Konsep & proposal",
  submitted: "Proposal diajukan",
  reporting: "Laporan & pertanggungjawaban",
};

export const WORKSPACE_STAGE_LABEL: Record<string, string> = {
  planned: "Direncanakan",
  execution: "Berjalan",
  on_hold: "Ditunda",
  completed: "Selesai",
  cancelled: "Batal",
};

export function stageLabelFor(type: ProjectType, stage: AquaStage): string {
  if (type === "workspace" && stage in WORKSPACE_STAGE_LABEL) return WORKSPACE_STAGE_LABEL[stage];
  return STAGE_LABEL[stage] ?? stage;
}

// Penjelasan singkat tiap tahap dari SOP Aquaculture.
export const STAGE_HINT: Partial<Record<AquaStage, string>> = {
  planned: "Ruang kerja sedang direncanakan; susun anggota tim, milestone, dan daftar tugas awal.",
  on_hold: "Ruang kerja ditunda sementara.",
  opportunity: "Lengkapi data peluang, lalu susun paket kelayakan finansial & RAB.",
  plan: "Susun RAB + kelayakan finansial, lalu kirim ke F&A.",
  fa_review: "Review F&A (catatan lintas tim TechOps/DM boleh ditambahkan di paket).",
  ceo_review: "Menunggu persetujuan CEO atas rencana usaha.",
  approved: "Presentasikan & negosiasikan dengan mitra, investor, atau peserta.",
  negotiation: "Setelah sepakat, isi Form Permohonan Kontrak (ke CA).",
  contract: "CA memproses perjanjian; catat tanggal tanda tangan.",
  signed: "Mulai eksekusi sesuai rencana.",
  execution: "Isi laporan bulanan di akhir bulan (ke MGT).",
  harvest: "Jual langsung atau lewat Busdev (Trading/Krasty Food).",
  proposal: "Susun konsep/proposal; simpan link dokumennya di catatan.",
  submitted: "Menunggu keputusan pemberi dana / mitra.",
  reporting: "Susun laporan & pertanggungjawaban penggunaan dana.",
};

export const STAGE_STYLE: Record<AquaStage, string> = {
  planned: "bg-slate-100 text-slate-700",
  on_hold: "bg-violet-100 text-violet-800",
  opportunity: "bg-slate-100 text-slate-700",
  plan: "bg-amber-100 text-amber-800",
  fa_review: "bg-violet-100 text-violet-800",
  ceo_review: "bg-sky-100 text-sky-800",
  approved: "bg-brand-100 text-brand-800",
  negotiation: "bg-amber-100 text-amber-800",
  contract: "bg-indigo-100 text-indigo-800",
  signed: "bg-brand-100 text-brand-800",
  execution: "bg-brand-100 text-brand-800",
  harvest: "bg-brand-700 text-white",
  completed: "bg-brand-800 text-white",
  cancelled: "bg-red-100 text-red-700",
  proposal: "bg-amber-100 text-amber-800",
  submitted: "bg-sky-100 text-sky-800",
  reporting: "bg-indigo-100 text-indigo-800",
};

// Tahap yang hanya digerakkan status paket RAB (bukan tombol tahap).
export const PLAN_STAGES: AquaStage[] = ["plan", "fa_review", "ceo_review"];

// Urutan gabungan semua alur (untuk perbandingan "sudah melewati tahap X").
export const STAGE_ORDER: readonly AquaStage[] = [
  "planned", "opportunity", "proposal", "submitted", "plan", "fa_review", "ceo_review", "approved", "negotiation",
  "contract", "signed", "execution", "on_hold", "reporting", "harvest", "completed",
];
export const stageRank = (s: AquaStage) => STAGE_ORDER.indexOf(s);

export type Investor = { name: string; capital: number; percent: number };

export type ProjectMember = {
  employee_id: string;
  role: string | null;
  is_lead: boolean;
  employee: { full_name: string; dept_code?: string | null } | null;
};

export type ProjectMilestone = {
  id: number;
  title: string;
  due_date: string | null;
  pic_id: string | null;
  done_at: string | null;
  pic: { full_name: string } | null;
};

export type ProjectUpdate = {
  id: number;
  project_id: string;
  health: ProjectHealth;
  body: string;
  created_at: string;
  author: { full_name: string } | null;
};

export type AquaProject = {
  id: string;
  number: string;
  type: ProjectType;
  name: string;
  dept_code?: string | null; // Folder departemen di sidebar (null = Lintas Divisi)
  location: string | null;
  partner: string | null;
  contact: string | null;
  source: string | null;
  description: string | null;
  estimated_value: number;
  estimated_start: string | null;
  start_date?: string | null;
  end_date?: string | null;
  pic_id: string;
  stage: AquaStage;
  stage_since: string;
  plan_id: string | null;
  investors: Investor[];
  contract_number: string | null;
  contract_signed_on: string | null;
  contract_value: number | null;
  cancel_reason: string | null;
  category: string | null; // Proyek lain: Aquatour, Webinar, Smallholder, dll.
  priority?: number; // 1 Tinggi, 2 Sedang, 3 Rendah
  sort_order?: number;
  health?: ProjectHealth;
  color?: ProjectColor;
  created_at: string;
  updated_at?: string;
  pic?: { full_name: string } | null;
  project_members?: ProjectMember[];
  project_milestones?: ProjectMilestone[];
};

export const PROJECT_COLUMNS =
  "id, number, type, name, dept_code, location, partner, contact, source, description, estimated_value, estimated_start, start_date, end_date, pic_id, stage, stage_since, plan_id, investors, contract_number, contract_signed_on, contract_value, cancel_reason, category, priority, sort_order, health, color, created_at, updated_at, pic:employees!aqua_projects_pic_id_fkey(full_name)";

export const WORKSPACE_PROJECT_COLUMNS =
  `${PROJECT_COLUMNS}, ` +
  "project_members(employee_id, role, is_lead, employee:employees(full_name, dept_code)), " +
  "project_milestones(id, title, due_date, pic_id, done_at, pic:employees!project_milestones_pic_id_fkey(full_name))";

// Sama dengan is_aqua_editor() di database: departemen AQ, admin, CEO.
export function isAquaEditor(me: Me): boolean {
  return me.dept_code === "AQ" || me.app_role === "admin" || me.app_role === "ceo";
}

// Sama dengan is_aqua_manager(): head AQ, admin, CEO.
export function isAquaManager(me: Me): boolean {
  return (me.app_role === "head" && me.dept_code === "AQ") || me.app_role === "admin" || me.app_role === "ceo";
}

// Hak buat proyek / ruang kerja baru (migrasi 119):
// Semua karyawan aktif boleh membuat di departemennya sendiri; Head juga boleh Lintas Divisi; Admin/CEO/AQ boleh semua.
export function canCreateProjectInDept(deptCode: string | null, me: Me): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo" || me.dept_code === "AQ") return true;
  if (me.app_role === "head") return deptCode === null || deptCode === me.dept_code;
  return deptCode !== null && deptCode === me.dept_code;
}

export function isProjectMember(
  p: Pick<AquaProject, "pic_id" | "project_members">,
  me: Pick<Me, "id">,
): boolean {
  if (p.pic_id === me.id) return true;
  return (p.project_members ?? []).some((m) => m.employee_id === me.id);
}

export function isProjectLead(
  p: Pick<AquaProject, "pic_id" | "project_members">,
  me: Pick<Me, "id">,
): boolean {
  if (p.pic_id === me.id) return true;
  return (p.project_members ?? []).some((m) => m.employee_id === me.id && m.is_lead);
}

// Sama dengan can_manage_project() di migrasi 119.
export function canManageProject(
  p: Pick<AquaProject, "pic_id" | "dept_code" | "type" | "project_members">,
  me: Me,
): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (isProjectLead(p, me)) return true;
  if (me.app_role === "head" && p.dept_code && p.dept_code === me.dept_code) return true;
  if (me.dept_code === "AQ" && ["aquagrowth", "mini_ras", "workshop", "training"].includes(p.type)) return true;
  return false;
}

// Sama dengan can_prioritize_project() di migrasi 119.
export function canPrioritizeProject(deptCode: string | null | undefined, me: Me): boolean {
  if (me.app_role === "admin" || me.app_role === "ceo") return true;
  if (me.app_role === "head" && ["TO", "BDS"].includes(me.dept_code ?? "")) return true;
  if (me.app_role === "head" && deptCode && deptCode === me.dept_code) return true;
  return false;
}

export function sortProjectsByPriority<T extends Pick<AquaProject, "priority" | "sort_order" | "name">>(list: T[]): T[] {
  return [...list].sort(
    (a, b) => (a.priority ?? 2) - (b.priority ?? 2) || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "id"),
  );
}

export function projectMembersPayload(
  members: { employee_id: string; role: string; is_lead: boolean }[],
): { employee_id: string; role: string | null; is_lead: boolean }[] {
  return [...new Map(members.map((m) => [m.employee_id, m])).values()].map((m) => ({
    employee_id: m.employee_id,
    role: m.role.trim() || null,
    is_lead: m.is_lead,
  }));
}

// Label alokasi bawaan dana masuk (target_sources.alloc_label "Aquagrowth Project").
export const DEFAULT_ALLOCATION = "Aquagrowth";

// ---------- Kelayakan finansial + RAB ----------

export type CostLine = { desc: string; qty: number; uom: string; volume: number; price: number; note: string };
export type CapexLine = CostLine & { salvage: number; lifetime_months: number };
export type RevenueLine = { commodity: string; desc: string; qty: number; uom: string; price: number; note: string };

export type RabData = {
  project_id: string;
  general: { project_name: string; location: string; period: string; commodity: string; ponds: string; area_per_pond: string };
  commodity: {
    name: string;
    area_m2: number;
    density: number; // ekor/m2
    survival_pct: number;
    size_per_kg: number; // ekor/kg
    fcr: number;
    cycle_months: number;
    cycles_per_year: number;
  };
  capex: CapexLine[];
  workcap: CostLine[];
  opex: CostLine[];
  revenue: RevenueLine[];
  params: { bonus_pct: number; zakat_pct: number; investor_pct: number; bep_unit: string };
  timeline: { activity: string; when: string }[];
  summary: string;
};

export function emptyRab(projectId: string, type: ProjectType, name: string, location: string): RabData {
  const aquagrowth = type === "aquagrowth";
  return {
    project_id: projectId,
    general: { project_name: name, location, period: "", commodity: "", ponds: "", area_per_pond: "" },
    commodity: {
      name: "",
      area_m2: 0,
      density: 0,
      survival_pct: 0,
      size_per_kg: 0,
      fcr: 0,
      cycle_months: 0,
      cycles_per_year: 1,
    },
    capex: [],
    workcap: [],
    opex: [],
    revenue: [],
    params: { bonus_pct: 10, zakat_pct: 2.5, investor_pct: aquagrowth ? 70 : 0, bep_unit: aquagrowth ? "kg" : "" },
    timeline: [],
    summary: "",
  };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

// Sama dengan aqua_plan_total() di database: qty x volume x harga satuan, dibulatkan per baris.
export function lineTotal(l: Pick<CostLine, "qty" | "volume" | "price">): number {
  return Math.round(num(l.qty) * (l.volume === undefined || l.volume === null ? 1 : num(l.volume)) * num(l.price));
}

export const revenueTotal = (l: Pick<RevenueLine, "qty" | "price">) => Math.round(num(l.qty) * num(l.price));

// (total - harga sisa) / lifetime bulan
export function monthlyDepreciation(l: CapexLine): number {
  const months = num(l.lifetime_months);
  return months > 0 ? Math.max(0, (lineTotal(l) - num(l.salvage)) / months) : 0;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const div = (a: number, b: number) => (b !== 0 && Number.isFinite(b) ? a / b : null);

export type Scenario = { name: string; remark: string; revenue: number; cost: number; operating: number; other: number; net: number };

export type RabResult = {
  commodity: { stocking: number; population: number; biomass: number; feed: number };
  capex: number;
  depreciation: number; // per bulan
  workcap: number;
  opex: number;
  capital: number; // D = A + B + C
  revenue: number; // E per siklus
  grossProfit: number; // F = E - (B + C)
  bonus: number;
  zakat: number;
  otherExpense: number;
  netProfit: number; // H
  investorShare: number;
  crusteaShare: number;
  grossMargin: number | null;
  netMargin: number | null;
  cyclesPerYear: number;
  investorReturnYear: number;
  roiYear: number | null;
  paybackYears: number | null;
  bep: {
    unit: string;
    units: number;
    price: number | null; // rata-rata harga per unit
    variablePerUnit: number | null;
    otherRevenue: number;
    fixedCost: number;
    breakEvenUnits: number | null; // BEP unit
    rupiah: number | null; // BEP Rp
    breakEvenPrice: number | null; // BEP harga
  };
  scenarios: Scenario[];
};

export function computeRab(d: RabData): RabResult {
  const c = d.commodity;
  const stocking = num(c.area_m2) * num(c.density);
  const population = stocking * (num(c.survival_pct) / 100);
  const biomass = num(c.size_per_kg) > 0 ? population / num(c.size_per_kg) : 0;
  const feed = biomass * num(c.fcr);

  const capex = sum(d.capex.map(lineTotal));
  const depreciation = sum(d.capex.map(monthlyDepreciation));
  const workcap = sum(d.workcap.map(lineTotal));
  const opex = sum(d.opex.map(lineTotal));
  const capital = capex + workcap + opex;
  const revenue = sum(d.revenue.map(revenueTotal));

  const p = d.params;
  const otherPct = (num(p.bonus_pct) + num(p.zakat_pct)) / 100;
  const grossProfit = revenue - (workcap + opex);
  // Bonus & zakat hanya dari laba (rugi = 0), sama dengan dashboard realisasi (profitReport; audit S-22).
  const bonus = (Math.max(0, grossProfit) * num(p.bonus_pct)) / 100;
  const zakat = (Math.max(0, grossProfit) * num(p.zakat_pct)) / 100;
  const otherExpense = bonus + zakat;
  const netProfit = grossProfit - otherExpense;
  const investorShare = (netProfit * num(p.investor_pct)) / 100;
  const crusteaShare = netProfit - investorShare;

  const cyclesPerYear = num(c.cycles_per_year) || 1;
  // Tanpa investor: payback & ROI memakai laba bersih.
  const investorReturnYear = (num(p.investor_pct) > 0 ? investorShare : netProfit) * cyclesPerYear;
  const roiYear = div(investorReturnYear, capital);
  const paybackYears = investorReturnYear > 0 ? capital / investorReturnYear : null;

  // BEP: unit utama = baris pendapatan bersatuan bep_unit; pendapatan lain mengurangi biaya yang harus ditutup.
  const unit = (p.bep_unit || d.revenue[0]?.uom || "").trim().toLowerCase();
  const unitLines = d.revenue.filter((l) => l.uom.trim().toLowerCase() === unit);
  const units = sum(unitLines.map((l) => num(l.qty)));
  const unitRevenue = sum(unitLines.map(revenueTotal));
  const otherRevenue = revenue - unitRevenue;
  const price = div(unitRevenue, units);
  const variablePerUnit = div(workcap, units);
  const fixedCost = capex + opex;
  const margin = price !== null && variablePerUnit !== null ? price - variablePerUnit : null;
  const bepUnits = margin !== null && margin > 0 ? Math.max(0, fixedCost - otherRevenue) / margin : null;

  const scenario = (name: string, remark: string, revFactor: number, costFactor: number): Scenario => {
    const rev = revenue * revFactor;
    const cost = (workcap + opex) * costFactor;
    const operating = rev - cost;
    const other = Math.max(0, operating) * otherPct;
    return { name, remark, revenue: rev, cost, operating, other, net: operating - other };
  };

  return {
    commodity: { stocking, population, biomass, feed },
    capex,
    depreciation,
    workcap,
    opex,
    capital,
    revenue,
    grossProfit,
    bonus,
    zakat,
    otherExpense,
    netProfit,
    investorShare,
    crusteaShare,
    grossMargin: div(grossProfit, revenue),
    netMargin: div(netProfit, revenue),
    cyclesPerYear,
    investorReturnYear,
    roiYear,
    paybackYears,
    bep: {
      unit,
      units,
      price,
      variablePerUnit,
      otherRevenue,
      fixedCost,
      breakEvenUnits: bepUnits,
      rupiah: bepUnits !== null && price !== null ? bepUnits * price : null,
      breakEvenPrice: div(Math.max(0, capital - otherRevenue), units),
    },
    scenarios: [
      scenario("Optimis", "Pendapatan +15%, efisiensi biaya 5%", 1.15, 0.95),
      scenario("Normal", "Sesuai RAB", 1, 1),
      scenario("Pesimis", "Pendapatan −10%, biaya naik 5%", 0.9, 1.05),
    ],
  };
}

// Persentase investor harus total 100 (sama dengan change_aqua_stage).
export function investorPercentTotal(list: Investor[]): number {
  return Math.round(sum(list.map((i) => num(i.percent))) * 100) / 100;
}

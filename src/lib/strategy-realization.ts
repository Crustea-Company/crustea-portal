// Realisasi otomatis untuk rincian strategi di Target Kuartal (/kpi/target):
// - Bisa ditautkan langsung ke Produk (/produk), Kelompok Teknologi, Proyek (/projects), atau Jenis Proyek.
// - Strategi lama (seperti "10 unit Solar panel", "110 unit Brush aerator", "CSR", "Grant") juga dideteksi otomatis.
// - Tautan disimpan rapi di kolom `note` memakai marker `[auto:...]` sehingga langsung bekerja tanpa migrasi SQL.

import { PROJECT_TYPES, TYPE_LABEL, type ProjectType } from "./aquaculture";
import { isInvestorCapital, type TargetSource, type TargetStrategy } from "./kpi";
import { TECH_FAMILIES, techFamilies, type LeadItem, type TechFamily } from "./sales";

export type StrategyLink =
  | { kind: "product"; code: string }
  | { kind: "family"; family: TechFamily }
  | { kind: "project"; id: string }
  | { kind: "project_type"; type: ProjectType };

export type StrategyProductOption = { code: string; name: string };
export type StrategyProjectOption = { id: string; number: string; name: string; type: ProjectType; stage: string };

export type StrategyLeadLite = {
  id: string;
  number: string;
  customer: string;
  value: number;
  units: number;
  product_code: string | null;
  items: LeadItem[];
  notes: string | null;
  stage: string;
  paid_on: string | null;
};

export type StrategyRevenueRow = {
  id: string;
  revenue_date: string;
  amount: number;
  allocation: string | null;
  status: "paid" | "unpaid";
  description: string;
  aqua_project_id?: string | null;
  project?: { id?: string; number?: string | null; name?: string | null; type: string } | null;
  lead_links?: { lead: StrategyLeadLite | null }[];
};

export type StrategyPaidLeadRow = StrategyLeadLite & {
  linked: boolean;
};

export type StrategyRealizationResult = {
  value: number | null; // null = manual & belum diisi
  mode: "manual" | "auto" | "none";
  link: StrategyLink | null;
  inferred: boolean; // true = terdeteksi otomatis dari nama strategi (belum dipilih manual)
  linkLabel: string | null;
  linkHref: string | null;
  autoSummary: string | null; // mis. "1 unit (DP) · PT Royal Korindah"
  cleanNote: string;
};

const AUTO_MARKER_RE = /\s*\[auto:(product|family|project|project_type):([^\]]+)\]\s*/i;

export function parseStrategyLinkValue(raw: string): StrategyLink | null {
  const s = raw.trim();
  if (!s) return null;
  const idx = s.indexOf(":");
  if (idx < 0) return null;
  const kind = s.slice(0, idx).toLowerCase();
  const val = s.slice(idx + 1).trim();
  if (!val) return null;
  if (kind === "product") return { kind: "product", code: val };
  if (kind === "family" && val in TECH_FAMILIES) return { kind: "family", family: val as TechFamily };
  if (kind === "project") return { kind: "project", id: val };
  if (kind === "project_type" && (PROJECT_TYPES as readonly string[]).includes(val)) {
    return { kind: "project_type", type: val as ProjectType };
  }
  return null;
}

export function serializeStrategyLink(link: StrategyLink | null): string {
  if (!link) return "";
  switch (link.kind) {
    case "product":
      return `product:${link.code}`;
    case "family":
      return `family:${link.family}`;
    case "project":
      return `project:${link.id}`;
    case "project_type":
      return `project_type:${link.type}`;
  }
}

export function parseStrategyNote(rawNote: string | null | undefined): { link: StrategyLink | null; cleanNote: string } {
  const text = rawNote ?? "";
  const m = text.match(AUTO_MARKER_RE);
  if (!m) return { link: null, cleanNote: text.trim() };
  const link = parseStrategyLinkValue(`${m[1]}:${m[2]}`);
  const cleanNote = text.replace(AUTO_MARKER_RE, "\n").trim();
  return { link, cleanNote };
}

export function composeStrategyNote(cleanNote: string, link: StrategyLink | null): string {
  const clean = cleanNote.replace(AUTO_MARKER_RE, "").trim();
  const serialized = serializeStrategyLink(link);
  if (!serialized) return clean;
  return clean ? `${clean}\n[auto:${serialized}]` : `[auto:${serialized}]`;
}

// Deteksi otomatis untuk strategi lama yang namanya sudah menyebut teknologi / jenis proyek / proyek tertentu.
export function inferStrategyLink(
  source: Pick<TargetSource, "from_sales" | "division">,
  strategyName: string,
  projects: StrategyProjectOption[],
): StrategyLink | null {
  const s = strategyName.trim().toLowerCase();
  if (!s) return null;

  if (source.from_sales) {
    if (s.includes("solar") || s.includes("plts") || s.includes("panel surya")) {
      return { kind: "family", family: "solar" };
    }
    if (s.includes("brush") || s.includes("paddle")) {
      return { kind: "family", family: "brush" };
    }
    if (s.includes("mini aerator") || /\bmini\b/.test(s)) {
      return { kind: "family", family: "mini" };
    }
    if (s.includes("ebii")) {
      return { kind: "family", family: "ebii" };
    }
    if (s.includes("smart energy")) {
      return { kind: "family", family: "smart_energy" };
    }
    if (s.includes("ecoaerator") || s.includes("full set")) {
      return { kind: "family", family: "bundle" };
    }
    return null;
  }

  // Untuk sumber proyek (Aquaculture / TechOps / Grant / CSR): cek kecocokan proyek spesifik terlebih dulu.
  for (const p of projects) {
    const num = p.number.toLowerCase();
    const name = p.name.trim().toLowerCase();
    if ((num && s.includes(num)) || (name.length >= 5 && s.includes(name))) {
      return { kind: "project", id: p.id };
    }
  }
  if (/\bcsr\b/.test(s)) return { kind: "project_type", type: "csr" };
  if (/\bgrant/.test(s)) return { kind: "project_type", type: "grant" };
  if (s.includes("mini ras") || /\bras\b/.test(s)) return { kind: "project_type", type: "mini_ras" };
  if (s.includes("workshop")) return { kind: "project_type", type: "workshop" };
  if (s.includes("pelatihan") || s.includes("training")) return { kind: "project_type", type: "training" };
  return null;
}

export function describeStrategyLink(
  link: StrategyLink | null,
  products: StrategyProductOption[],
  projects: StrategyProjectOption[],
): { label: string | null; href: string | null } {
  if (!link) return { label: null, href: null };
  switch (link.kind) {
    case "product": {
      const p = products.find((x) => x.code === link.code);
      return { label: p ? p.name : link.code, href: "/produk" };
    }
    case "family":
      return { label: TECH_FAMILIES[link.family], href: "/produk" };
    case "project": {
      const p = projects.find((x) => x.id === link.id);
      return { label: p ? `${p.number} · ${p.name}` : "Proyek", href: `/projects/${link.id}` };
    }
    case "project_type":
      return { label: `Proyek ${TYPE_LABEL[link.type]}`, href: `/projects?jenis=${link.type}` };
  }
}

function normalizeLeadItems(lead: StrategyLeadLite): LeadItem[] {
  const arr = Array.isArray(lead.items) ? lead.items : [];
  if (arr.length > 0) {
    return arr.map((it) => ({
      product_code: it.product_code || null,
      units: Number(it.units) || 0,
      value: Number(it.value) || 0,
    }));
  }
  return [{ product_code: lead.product_code || null, units: Number(lead.units) || 1, value: Number(lead.value) || 0 }];
}

function itemMatchesSalesLink(
  it: LeadItem,
  notes: string | null,
  link: Extract<StrategyLink, { kind: "product" | "family" }>,
): boolean {
  if (link.kind === "product") return it.product_code === link.code;
  return techFamilies({ items: [it], notes }).includes(link.family);
}

// Hitung kontribusi rupiah & unit dari satu lead terhadap tautan produk/kelompok teknologi tertentu.
function leadMatchShare(
  lead: StrategyLeadLite,
  cashAmount: number,
  link: Extract<StrategyLink, { kind: "product" | "family" }>,
): { amount: number; units: number } {
  const items = normalizeLeadItems(lead);
  const matched = items.filter((it) => itemMatchesSalesLink(it, lead.notes, link));
  if (matched.length === 0) return { amount: 0, units: 0 };

  const totalItemVal = items.reduce((s, it) => s + Math.max(0, it.value), 0);
  const matchedVal = matched.reduce((s, it) => s + Math.max(0, it.value), 0);
  const totalUnits = items.reduce((s, it) => s + Math.max(0, it.units), 0);
  const matchedUnits = matched.reduce((s, it) => s + Math.max(0, it.units), 0);

  let ratio = 1;
  if (matched.length < items.length) {
    if (totalItemVal > 0 && matchedVal > 0) ratio = matchedVal / totalItemVal;
    else if (totalUnits > 0) ratio = matchedUnits / totalUnits;
    else ratio = matched.length / items.length;
  }

  return {
    amount: Math.round(cashAmount * ratio),
    units: matchedUnits,
  };
}

export function computeStrategyRealization(
  source: Pick<TargetSource, "from_sales" | "division" | "alloc_label">,
  strategy: Pick<TargetStrategy, "strategy" | "note" | "realization" | "realization_note">,
  revenues: StrategyRevenueRow[],
  leads: StrategyPaidLeadRow[],
  products: StrategyProductOption[],
  projects: StrategyProjectOption[],
): StrategyRealizationResult {
  const { link: explicitLink, cleanNote } = parseStrategyNote(strategy.note);
  const inferredLink = explicitLink ? null : inferStrategyLink(source, strategy.strategy, projects);
  const effectiveLink = explicitLink ?? inferredLink;
  const inferred = !explicitLink && Boolean(inferredLink);
  const { label: linkLabel, href: linkHref } = describeStrategyLink(effectiveLink, products, projects);

  // Jika admin mengisi angka manual secara eksplisit, nilai manual selalu menang.
  if (strategy.realization != null) {
    return {
      value: strategy.realization,
      mode: "manual",
      link: effectiveLink,
      inferred,
      linkLabel,
      linkHref,
      autoSummary: null,
      cleanNote,
    };
  }

  if (!effectiveLink) {
    return {
      value: null,
      mode: "none",
      link: null,
      inferred: false,
      linkLabel: null,
      linkHref: null,
      autoSummary: null,
      cleanNote,
    };
  }

  // 1. Realisasi otomatis dari Penjualan (DP di revenues tertaut + Lead lunas tanpa tautan).
  if (effectiveLink.kind === "product" || effectiveLink.kind === "family") {
    let totalAmount = 0;
    let paidUnits = 0;
    let dpUnits = 0;
    const customers = new Set<string>();
    const countedPaidLeadIds = new Set<string>();

    // a) Dari pendapatan lunas (DP / termin / pelunasan) yang tertaut ke lead.
    for (const r of revenues) {
      if (r.status !== "paid" || isInvestorCapital(r)) continue;
      const linkedLeads = (r.lead_links ?? []).map((x) => x.lead).filter((l): l is StrategyLeadLite => Boolean(l));
      if (linkedLeads.length === 0) continue;

      const totalLeadVal = linkedLeads.reduce((s, l) => s + Math.max(0, Number(l.value) || 0), 0);
      for (const lead of linkedLeads) {
        const weight =
          linkedLeads.length === 1
            ? 1
            : totalLeadVal > 0
              ? Math.max(0, Number(lead.value) || 0) / totalLeadVal
              : 1 / linkedLeads.length;
        const share = leadMatchShare(lead, r.amount * weight, effectiveLink);
        if (share.amount > 0) {
          totalAmount += share.amount;
          customers.add(lead.customer);
          if (!countedPaidLeadIds.has(lead.id)) {
            countedPaidLeadIds.add(lead.id);
            if (lead.paid_on) paidUnits += share.units;
            else dpUnits += share.units;
          }
        }
      }
    }

    // b) Dari lead lunas di kuartal ini yang tidak punya pendapatan tertaut (tidak dobel).
    for (const lead of leads) {
      if (lead.linked || !lead.paid_on) continue;
      const share = leadMatchShare(lead, Number(lead.value) || 0, effectiveLink);
      if (share.amount > 0) {
        totalAmount += share.amount;
        customers.add(lead.customer);
        if (!countedPaidLeadIds.has(lead.id)) {
          countedPaidLeadIds.add(lead.id);
          paidUnits += share.units;
        }
      }
    }

    const parts: string[] = [];
    if (paidUnits > 0) parts.push(`${paidUnits} unit lunas`);
    if (dpUnits > 0) parts.push(`${dpUnits} unit (DP)`);
    const custList = [...customers];
    if (custList.length > 0) {
      parts.push(custList.length <= 2 ? custList.join(", ") : `${custList.slice(0, 2).join(", ")} +${custList.length - 2}`);
    }

    return {
      value: totalAmount,
      mode: "auto",
      link: effectiveLink,
      inferred,
      linkLabel,
      linkHref,
      autoSummary: totalAmount > 0 ? parts.join(" · ") : "Belum ada penjualan / DP masuk di kuartal ini",
      cleanNote,
    };
  }

  // 2. Realisasi otomatis dari Proyek (/projects -> pendapatan lunas yang terhubung ke proyek).
  let totalAmount = 0;
  let txCount = 0;
  const projectNames = new Set<string>();

  for (const r of revenues) {
    if (r.status !== "paid" || isInvestorCapital(r)) continue;
    if (!r.aqua_project_id) continue;
    const match =
      effectiveLink.kind === "project"
        ? r.aqua_project_id === effectiveLink.id
        : r.project?.type === effectiveLink.type;
    if (!match) continue;
    totalAmount += Number(r.amount) || 0;
    txCount += 1;
    if (r.project?.name) projectNames.add(r.project.name);
  }

  let autoSummary: string;
  if (totalAmount > 0) {
    const names = [...projectNames];
    autoSummary = `${txCount} pemasukan lunas${names.length ? ` · ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}` : ""}`;
  } else if (effectiveLink.kind === "project_type" && effectiveLink.type === "aquagrowth") {
    autoSummary = "Modal investor Aquagrowth tidak masuk target; hanya bagi hasil Crustea yang dihitung";
  } else {
    autoSummary = "Belum ada pemasukan lunas proyek ini di kuartal ini";
  }

  return {
    value: totalAmount,
    mode: "auto",
    link: effectiveLink,
    inferred,
    linkLabel,
    linkHref,
    autoSummary,
    cleanNote,
  };
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import SalesPaymentPanel from "@/components/sales/SalesPaymentPanel";
import { clearPageFilters, loadPageFilters, savePageFilters } from "@/lib/filter-storage";
import { formatDate, formatNumber } from "@/lib/format";
import { showToast } from "@/lib/toast";
import { groupItemsByPic } from "@/lib/group-by-pic";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  STAGE_LABEL,
  STAGE_STYLE,
  TECH_FAMILIES,
  WON_RANK,
  daysSince,
  itemLabel,
  leadSlaStatus,
  stageRank,
  techFamilies,
  techLabel,
  type Lead,
  type LeadStage,
  type TechFamily,
} from "@/lib/sales";
import {
  SALES_WORKBENCH_TABS,
  computeLeadPaymentProgress,
  isLeadPaid,
  matchesSalesTab,
  paymentBadgeInfo,
  type LeadPayment,
  type SalesWorkbenchTab,
} from "@/lib/sales-payments";
import { ORDER_CHANNELS, isOrderChannel, type OrderChannel } from "@/lib/sales-order";
import BulkLeadSheet from "./BulkLeadSheet";
import LeadForm, { leadToFormInitial, type LeadFormOptions } from "./LeadForm";
import { markLeadPaidWithSync } from "./actions";
import { StagePanel } from "./[id]/StagePanel";

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;

type ViewMode = "table" | "cards" | "pic";
const VIEW_KEY = "crustea_sales_view";

const SORTS = {
  kerja: "Urutan kerja (bawaan)",
  diperbarui: "Terakhir diperbarui",
  terbaru: "Terbaru masuk",
  sisa_tinggi: "Sisa tagihan terbesar",
  nilai_tinggi: "Nilai tertinggi",
  nilai_rendah: "Nilai terendah",
  lama: "Paling lama di tahap",
  tahap: "Tahap (awal → akhir)",
  az: "Customer A–Z",
  za: "Customer Z–A",
  pic: "PIC A–Z",
} as const;
type Sort = keyof typeof SORTS;

const ALL_STAGES: LeadStage[] = [...LEAD_STAGES, "lost"];
const STAGE_ORDER = (s: LeadStage) => (s === "lost" ? 99 : stageRank(s));
const ORDER_CHANNEL_OPTIONS = (Object.keys(ORDER_CHANNELS) as OrderChannel[])
  .map((c) => ({ value: c, label: ORDER_CHANNELS[c].label }))
  .sort((a, b) => a.label.localeCompare(b.label, "id"));

const selectClass =
  "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export type BoardInitial = {
  tab: SalesWorkbenchTab;
  mine: boolean;
  q: string;
  stage: string;
  tech: string;
  channel: string;
  pic: string;
  sort: string;
};

function PaymentStatusBadge({ lead, payments }: { lead: Lead; payments: LeadPayment[] }) {
  const info = paymentBadgeInfo(lead, payments);
  if (info.state === "prospect") return null;
  const style =
    info.state === "paid"
      ? "bg-emerald-100 text-emerald-900 border-emerald-200"
      : info.state === "dp"
        ? "bg-amber-100 text-amber-900 border-amber-300"
        : info.state === "unpaid"
          ? "bg-sky-100 text-sky-900 border-sky-200"
          : "bg-red-100 text-red-800 border-red-200";
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide ${style}`}>
      {info.label}
    </span>
  );
}

// Ringkasan tahap & progres pembayaran DP yang langsung terbaca di baris utama (tanpa mengulang nominal).
function SalesProgressSummaryCell({ lead, payments }: { lead: Lead; payments: LeadPayment[] }) {
  const prog = computeLeadPaymentProgress(lead, payments);
  const showBar = lead.stage !== "lost" && (prog.state === "dp" || prog.state === "unpaid" || payments.length > 0);
  const age = daysSince(lead.stage_since);
  const quotationSla = leadSlaStatus(lead.stage, lead.stage_since);

  return (
    <div className="flex flex-col gap-1.5 text-xs md:text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <PaymentStatusBadge lead={lead} payments={payments} />
        <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold md:text-xs ${STAGE_STYLE[lead.stage]}`}>
          {STAGE_LABEL[lead.stage]}
        </span>
        {lead.order_channel !== "direct" && (
          <span
            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${ORDER_CHANNELS[lead.order_channel].badgeStyle}`}
          >
            {ORDER_CHANNELS[lead.order_channel].shortLabel}
          </span>
        )}
        {quotationSla ? (
          <span
            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              quotationSla.overdue ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"
            }`}
          >
            {quotationSla.label}
          </span>
        ) : lead.paid_on && prog.state === "paid" ? (
          <span className="font-medium text-emerald-800">{formatDate(lead.paid_on)}</span>
        ) : (
          lead.stage !== "lost" && (
            <span className={age >= 14 ? "font-semibold text-amber-800" : "text-slate-500"}>{age} hari</span>
          )
        )}
      </div>

      {showBar && prog.state !== "paid" && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] md:text-xs">
            <span className="font-semibold text-emerald-800">
              {prog.paidAmount > 0 ? `Masuk ${rp(prog.paidAmount)} (${prog.pct}%)` : "Belum ada pembayaran"}
            </span>
            {lead.value > 0 && (
              <span className="font-bold tabular-nums text-amber-800">Sisa {rp(prog.remainingAmount)}</span>
            )}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`anim-bar-grow h-full rounded-full transition-[width,background-color] duration-300 ease-out ${prog.paidAmount > 0 ? "bg-amber-500" : "bg-slate-300"}`}
              style={{ width: `${prog.pct}%` }}
            />
          </div>
        </div>
      )}

      {lead.stage === "lost" && lead.lost_reason && (
        <p className="line-clamp-1 text-[11px] text-red-700 md:text-xs">Alasan: {lead.lost_reason}</p>
      )}
    </div>
  );
}

// Isi lengkap saat baris dibuka: panel DP/pembayaran, info lead & produk, ubah tahap cepat, dan tautan detail.
function ExpandedLeadBody({
  lead: l,
  payments,
  names,
  formProps,
  today,
  meId,
  manager,
  canRecordPayment,
  canMarkPaid,
  isTechOps,
  canUploadAnyDoc,
  onCollapse,
  onFeedback,
}: {
  lead: Lead;
  payments: LeadPayment[];
  names: Map<string, string>;
  formProps: LeadFormOptions;
  today: string;
  meId: string;
  manager: boolean;
  canRecordPayment: boolean;
  canMarkPaid: boolean;
  isTechOps: boolean;
  canUploadAnyDoc: boolean;
  onCollapse: () => void;
  onFeedback: (ok: boolean, text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const editFormRef = useRef<HTMLDivElement>(null);
  const closed = l.stage !== "lost" && stageRank(l.stage) >= WON_RANK;
  const items = l.items.map((it) => ({ ...it, label: itemLabel(it, l.notes, names) }));
  const prog = computeLeadPaymentProgress(l, payments);
  const canEdit = manager || l.sales_id === meId || l.created_by === meId;
  const own = l.sales_id === meId || manager;

  return (
    <div className="anim-page-in flex items-stretch gap-2.5 text-xs md:text-sm" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={onCollapse}
        title="Tutup rincian"
        aria-label={`Tutup rincian ${l.number}`}
        className="group flex w-6 shrink-0 flex-col items-center pt-0.5 focus:outline-none"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-xs font-bold leading-none text-slate-600 group-hover:border-brand-600 group-hover:bg-brand-50 group-hover:text-brand-800">
          −
        </span>
        <span className="mt-1 w-0.5 flex-1 rounded-full bg-slate-200 group-hover:bg-brand-600" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {/* 1. Panel Progres Pembayaran DP & Pelunasan (langsung sinkron ke KPI) */}
        <SalesPaymentPanel
          leadId={l.id}
          leadNumber={l.number}
          customer={l.customer}
          stage={l.stage}
          totalValue={l.value}
          paidOn={l.paid_on}
          payments={payments}
          today={today}
          canRecord={canRecordPayment}
          canMarkPaid={canMarkPaid}
          onFeedback={onFeedback}
        />

        {/* 2. Info lengkap lead & tabel produk (atau editor inline) */}
        {editing ? (
          <div ref={editFormRef} className="anim-page-in flex flex-col gap-3 rounded-xl border-2 border-brand-600/35 bg-white p-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <p className="text-sm font-bold text-slate-900">Ubah data lead · {l.number}</p>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
            </div>
            <LeadForm
              meId={meId}
              today={today}
              {...formProps}
              initial={leadToFormInitial(l)}
              onDone={() => {
                setEditing(false);
                onFeedback(true, `${l.number} · Data lead diperbarui.`);
              }}
              onCancel={() => setEditing(false)}
            />
          </div>
        ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-xs sm:grid-cols-4 md:text-sm">
            <InfoItem label="Sumber">
              {LEAD_SOURCES[l.source]}
              {l.referral_code ? ` · ${l.referral_code}` : ""}
            </InfoItem>
            <InfoItem label="PIC sales">{l.sales?.full_name ?? "-"}</InfoItem>
            <InfoItem label="Lead masuk">{formatDate(l.lead_date)}</InfoItem>
            <InfoItem label="Di tahap ini">{daysSince(l.stage_since)} hari</InfoItem>
            <InfoItem label="Kontak">{l.contact || "-"}</InfoItem>
            <InfoItem label="Lokasi">{l.location || "-"}</InfoItem>
            {l.so_number && <InfoItem label="No. SO / Invoice">{l.so_number}</InfoItem>}
            {l.closed_on && <InfoItem label="Tanggal closing">{formatDate(l.closed_on)}</InfoItem>}
            {closed && (
              <InfoItem label="Status bayar">
                {l.paid_on
                  ? `Lunas ${formatDate(l.paid_on)}`
                  : prog.paidAmount > 0
                    ? `Masuk ${rp(prog.paidAmount)} · Sisa ${rp(prog.remainingAmount)}`
                    : "Belum ada pembayaran"}
              </InfoItem>
            )}
            {l.installed_on && <InfoItem label="Instalasi & BAST">{formatDate(l.installed_on)}</InfoItem>}
            {l.stage === "lost" && l.lost_reason && <InfoItem label="Alasan gagal">{l.lost_reason}</InfoItem>}
          </dl>

          <div className="overflow-x-auto border-t border-slate-100 pt-2">
            <table className="w-full text-xs md:text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1.5 pr-2 font-semibold">Produk</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Unit</th>
                  <th className="py-1.5 text-right font-semibold">Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it, i) => (
                  <tr key={i}>
                    <td className="py-1.5 pr-2 text-slate-900">{it.label}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums text-slate-700">{formatNumber(it.units)}</td>
                    <td className="py-1.5 text-right font-medium tabular-nums text-slate-900">
                      {it.value ? rp(it.value) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
              {items.length > 1 && (
                <tfoot>
                  <tr className="border-t border-slate-200 font-bold text-slate-900">
                    <td className="pt-1.5 pr-2">Total</td>
                    <td className="pt-1.5 pr-2 text-right tabular-nums">{formatNumber(l.units)}</td>
                    <td className="pt-1.5 text-right tabular-nums">{rp(l.value)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {l.notes && (
            <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 md:text-sm">{l.notes}</p>
          )}
        </div>
        )}

        {/* 3. Ubah tahap cepat (persis ReviewPanel compact di Review Finance) */}
        <StagePanel
          key={`${l.id}-${l.stage}-${l.paid_on ?? ""}`}
          id={l.id}
          leadNumber={l.number}
          customer={l.customer}
          employeeId={meId}
          canUploadDocs={canUploadAnyDoc || l.sales_id === meId}
          stage={l.stage}
          stageSince={l.stage_since}
          today={today}
          own={own}
          manager={manager}
          finance={canMarkPaid}
          techops={isTechOps}
          paidOn={l.paid_on}
          paidAmount={prog.paidAmount}
          remainingAmount={prog.remainingAmount}
          compact
          onDone={(text) => onFeedback(true, `${l.number} · ${text}`)}
        />

        {/* 4. Tautan aksi lanjutan */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Link
            href={`/penjualan/${l.id}`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-600 hover:text-brand-800 md:text-sm"
          >
            Lihat detail, dokumen &amp; riwayat lengkap
          </Link>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                const next = !editing;
                setEditing(next);
                if (next) {
                  requestAnimationFrame(() => editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
                }
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition md:text-sm ${
                editing
                  ? "border-brand-600 bg-brand-50 text-brand-800 hover:bg-brand-100"
                  : "border-slate-300 bg-white text-slate-700 hover:border-brand-600 hover:text-brand-800"
              }`}
            >
              {editing ? "Tutup ubah data" : "Ubah data lead"}
            </button>
          )}
          <a
            href={`/penjualan/${l.id}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-brand-600 hover:text-brand-800 md:text-sm"
          >
            Buka di tab baru ↗
          </a>
        </div>
      </div>
    </div>
  );
}

export default function LeadBoard({
  leads,
  paymentsByLead,
  productNames,
  meId,
  manager,
  canRecordPayment,
  canMarkPaid,
  isTechOps,
  canUploadAnyDoc,
  employees,
  formProps,
  meName,
  today,
  initial,
}: {
  leads: Lead[];
  paymentsByLead: Record<string, LeadPayment[]>;
  productNames: Record<string, string>;
  meId: string;
  manager: boolean;
  canRecordPayment: boolean; // F&A, Admin, CEO
  canMarkPaid: boolean; // F&A, Admin
  isTechOps: boolean;
  canUploadAnyDoc: boolean;
  employees: { id: string; full_name: string }[];
  formProps: LeadFormOptions;
  meName: string;
  today: string;
  initial: BoardInitial;
}) {
  const router = useRouter();
  const names = useMemo(() => new Map(Object.entries(productNames)), [productNames]);
  const [tab, setTab] = useState<SalesWorkbenchTab>(initial.tab);
  const [mine, setMine] = useState(initial.mine);
  const [q, setQ] = useState(initial.q);
  const [stages, setStages] = useState<LeadStage[]>(() =>
    initial.stage ? (initial.stage.split(",").filter((s) => ALL_STAGES.includes(s as LeadStage)) as LeadStage[]) : [],
  );
  const [techs, setTechs] = useState<TechFamily[]>(() =>
    initial.tech ? (initial.tech.split(",").filter((t) => t in TECH_FAMILIES) as TechFamily[]) : [],
  );
  const [channels, setChannels] = useState<OrderChannel[]>(() =>
    initial.channel ? (initial.channel.split(",").filter(isOrderChannel) as OrderChannel[]) : [],
  );
  const [pics, setPics] = useState<string[]>(() => (initial.pic ? initial.pic.split(",").filter(Boolean) : []));
  const [payFilter, setPayFilter] = useState<"" | "belum" | "dp" | "lunas">("");
  const [sort, setSort] = useState<Sort>(initial.sort in SORTS ? (initial.sort as Sort) : "kerja");
  const [view, setView] = useState<ViewMode>("table");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [showBulk, setShowBulk] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!flashId) return;
    const t = setTimeout(() => setFlashId(null), 950);
    return () => clearTimeout(t);
  }, [flashId]);

  const [filterHydrated, setFilterHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "table" || saved === "cards" || saved === "pic") setView(saved);
      else if (window.innerWidth < 768) setView("cards");
    } catch {
      // Abaikan.
    }
    // Pulihkan filter terakhir hanya jika halaman dibuka tanpa parameter URL khusus.
    const hasUrlFilter = new URLSearchParams(window.location.search).toString().length > 0;
    if (!hasUrlFilter) {
      const savedFilters = loadPageFilters<{
        tab: SalesWorkbenchTab;
        mine: boolean;
        stages: LeadStage[];
        techs: TechFamily[];
        channels?: OrderChannel[];
        pics: string[];
        payFilter: "" | "belum" | "dp" | "lunas";
        sort: Sort;
      }>("penjualan");
      if (savedFilters) {
        if (savedFilters.tab && SALES_WORKBENCH_TABS.some((t) => t.key === savedFilters.tab)) setTab(savedFilters.tab);
        if (typeof savedFilters.mine === "boolean") setMine(savedFilters.mine);
        if (Array.isArray(savedFilters.stages)) setStages(savedFilters.stages.filter((s) => ALL_STAGES.includes(s)));
        if (Array.isArray(savedFilters.techs)) setTechs(savedFilters.techs.filter((t) => t in TECH_FAMILIES));
        if (Array.isArray(savedFilters.channels)) setChannels(savedFilters.channels.filter(isOrderChannel));
        if (Array.isArray(savedFilters.pics)) setPics(savedFilters.pics);
        if (savedFilters.payFilter && ["belum", "dp", "lunas"].includes(savedFilters.payFilter)) setPayFilter(savedFilters.payFilter);
        if (savedFilters.sort && savedFilters.sort in SORTS) setSort(savedFilters.sort);
      }
    }
    setFilterHydrated(true);
  }, []);

  // Simpan pilihan di alamat halaman & localStorage supaya tetap sama saat kembali.
  useEffect(() => {
    if (!filterHydrated) return;
    savePageFilters("penjualan", { tab, mine, stages, techs, channels, pics, payFilter, sort });
    const p = new URLSearchParams(window.location.search);
    const set = (k: string, v: string | null) => (v ? p.set(k, v) : p.delete(k));
    set("tab", tab === "prospek" ? null : tab);
    set("saya", mine ? "1" : null);
    set("q", q.trim() || null);
    set("tahap", stages.length > 0 ? stages.join(",") : null);
    set("tek", techs.length > 0 ? techs.join(",") : null);
    set("jalur", channels.length > 0 ? channels.join(",") : null);
    set("pic", pics.length > 0 ? pics.join(",") : null);
    set("urut", sort === "kerja" ? null : sort);
    const qs = p.toString();
    window.history.replaceState(window.history.state, "", qs ? `?${qs}` : window.location.pathname);
  }, [filterHydrated, tab, mine, q, stages, techs, channels, pics, payFilter, sort]);

  const chooseView = (next: ViewMode) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Abaikan.
    }
  };

  const switchTab = (next: SalesWorkbenchTab) => {
    setTab(next);
    setStages([]);
    setPayFilter("");
  };

  const toggleRow = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openRow = (id: string) => {
    setExpanded((prev) => new Set(prev).add(id));
  };

  const notify = (ok: boolean, text: string, leadId?: string) => {
    setFeedback({ ok, text });
    if (ok && leadId) setFlashId(leadId);
  };

  const quickMarkPaid = async (l: Lead) => {
    setBusyId(l.id);
    setFeedback(null);
    const res = await markLeadPaidWithSync(l.id, today);
    setBusyId(null);
    if (!res.ok) return notify(false, res.message);
    notify(
      true,
      res.autoSettledAmount > 0
        ? `${l.number} ditandai LUNAS (${formatDate(today)}) & sisa ${rp(res.autoSettledAmount)} dicatat ke KPI.`
        : `${l.number} ditandai LUNAS (${formatDate(today)}).`,
      l.id,
    );
    router.refresh();
  };

  const people = useMemo(
    () =>
      [...new Map(leads.map((l) => [l.sales_id, l.sales?.full_name ?? "-"])).entries()].sort((a, b) =>
        a[1].localeCompare(b[1], "id"),
      ),
    [leads],
  );

  // Filter bersama (sebelum tab & filter tahap) untuk angka pada 5 kartu tab.
  const base = useMemo(() => {
    const terms = searchTerms(q);
    return leads.filter((l) => {
      if (mine && l.sales_id !== meId && l.referral_id !== meId) return false;
      if (techs.length > 0 && !techs.some((t) => techFamilies(l).includes(t))) return false;
      if (channels.length > 0 && !channels.includes(l.order_channel)) return false;
      if (pics.length > 0 && !pics.includes(l.sales_id)) return false;
      if (terms.length) {
        const payText = (paymentsByLead[l.id] ?? []).map((p) => p.description).join(" ");
        const hay = normalizeText(
          `${l.number} ${l.customer} ${l.location ?? ""} ${l.so_number ?? ""} ${l.referral_code ?? ""} ${techLabel(l, names)} ${l.sales?.full_name ?? ""} ${payText}`,
        );
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [leads, paymentsByLead, mine, meId, techs, channels, pics, q, names]);

  const tabStats = useMemo(() => {
    const out = {} as Record<SalesWorkbenchTab, { count: number; total: number }>;
    for (const t of SALES_WORKBENCH_TABS) {
      let count = 0;
      let total = 0;
      for (const l of base) {
        const pays = paymentsByLead[l.id] ?? [];
        if (matchesSalesTab(l, pays, t.key)) {
          count += 1;
          const prog = computeLeadPaymentProgress(l, pays);
          // Di tab Menunggu Bayar / DP, tampilkan total SISA yang belum dibayar!
          total += t.key === "tagihan" ? prog.remainingAmount : l.value;
        }
      }
      out[t.key] = { count, total };
    }
    return out;
  }, [base, paymentsByLead]);

  const list = useMemo(() => {
    const rows = base.filter((l) => {
      const pays = paymentsByLead[l.id] ?? [];
      if (!matchesSalesTab(l, pays, tab)) return false;
      if (stages.length > 0 && !stages.includes(l.stage)) return false;
      if (payFilter) {
        const prog = computeLeadPaymentProgress(l, pays);
        if (payFilter === "lunas" && prog.state !== "paid") return false;
        if (payFilter === "dp" && prog.state !== "dp") return false;
        if (payFilter === "belum" && (prog.state === "paid" || prog.state === "dp" || l.stage === "lost")) return false;
      }
      return true;
    });

    const progOf = (l: Lead) => computeLeadPaymentProgress(l, paymentsByLead[l.id] ?? []);
    const by = (f: (a: Lead, b: Lead) => number) =>
      rows.sort((a, b) => f(a, b) || b.created_at.localeCompare(a.created_at));

    switch (sort) {
      case "kerja":
        if (tab === "tagihan") {
          // Taruh yang sudah ada DP paling atas agar langsung dilanjutkan penagihan pelunasannya!
          return by((a, b) => {
            const pa = progOf(a);
            const pb = progOf(b);
            const dpA = pa.state === "dp" ? 0 : 1;
            const dpB = pb.state === "dp" ? 0 : 1;
            if (dpA !== dpB) return dpA - dpB;
            return pb.remainingAmount - pa.remainingAmount;
          });
        }
        if (tab === "purna_jual") {
          return by((a, b) => (b.paid_on ?? b.stage_since).localeCompare(a.paid_on ?? a.stage_since));
        }
        return by((a, b) => STAGE_ORDER(b.stage) - STAGE_ORDER(a.stage) || b.lead_date.localeCompare(a.lead_date));
      case "sisa_tinggi":
        return by((a, b) => progOf(b).remainingAmount - progOf(a).remainingAmount);
      case "az":
        return by((a, b) => a.customer.localeCompare(b.customer, "id"));
      case "za":
        return by((a, b) => b.customer.localeCompare(a.customer, "id"));
      case "nilai_tinggi":
        return by((a, b) => b.value - a.value);
      case "nilai_rendah":
        return by((a, b) => a.value - b.value);
      case "pic":
        return by((a, b) => (a.sales?.full_name ?? "").localeCompare(b.sales?.full_name ?? "", "id"));
      case "tahap":
        return by((a, b) => STAGE_ORDER(a.stage) - STAGE_ORDER(b.stage));
      case "diperbarui":
        return by((a, b) =>
          (b.updated_at ?? b.stage_since ?? b.created_at).localeCompare(a.updated_at ?? a.stage_since ?? a.created_at),
        );
      case "lama":
        return by((a, b) => a.stage_since.localeCompare(b.stage_since));
      default:
        return by((a, b) => b.lead_date.localeCompare(a.lead_date));
    }
  }, [base, paymentsByLead, tab, stages, payFilter, sort]);

  const stageChoices = ALL_STAGES.filter((s) =>
    base.some((l) => l.stage === s && matchesSalesTab(l, paymentsByLead[l.id] ?? [], tab)),
  );
  const filtered = Boolean(
    q.trim() || stages.length > 0 || techs.length > 0 || channels.length > 0 || pics.length > 0 || mine || payFilter,
  );
  const currentTabMeta = SALES_WORKBENCH_TABS.find((t) => t.key === tab)!;

  const groupedByPic = useMemo(() => {
    if (view !== "pic") return [];
    return groupItemsByPic(list, {
      getPic: (l) => ({
        key: l.sales_id,
        name: l.sales?.full_name ?? null,
      }),
      unassignedLabel: "Belum ada PIC Sales",
      sort: (a, b) => {
        const sumA = a.items.reduce(
          (s, l) => s + (tab === "tagihan" ? computeLeadPaymentProgress(l, paymentsByLead[l.id] ?? []).remainingAmount : l.value),
          0,
        );
        const sumB = b.items.reduce(
          (s, l) => s + (tab === "tagihan" ? computeLeadPaymentProgress(l, paymentsByLead[l.id] ?? []).remainingAmount : l.value),
          0,
        );
        return sumB - sumA || b.items.length - a.items.length;
      },
    });
  }, [view, list, tab, paymentsByLead]);

  const totals = useMemo(() => {
    let units = 0;
    let value = 0;
    let paid = 0;
    let remaining = 0;
    for (const l of list) {
      units += l.units;
      value += l.value;
      const prog = computeLeadPaymentProgress(l, paymentsByLead[l.id] ?? []);
      if (l.stage !== "lost") {
        paid += prog.paidAmount;
        if (prog.state === "dp" || prog.state === "unpaid") {
          remaining += prog.remainingAmount;
        }
      }
    }
    return { units, value, paid, remaining };
  }, [list, paymentsByLead]);

  const renderQuickActions = (l: Lead, payments: LeadPayment[]) => {
    const busy = busyId === l.id;
    const prog = computeLeadPaymentProgress(l, payments);
    const stagePaid = isLeadPaid(l);
    const hasPartialDp = prog.paidAmount > 0 && prog.remainingAmount > 0;
    const readyForPayment = stageRank(l.stage) >= stageRank("contract") || payments.length > 0;

    if (l.stage === "lost" || stagePaid) return null;

    // Bila sudah ada DP sebagian, tampilkan satu tombol saja (sebelumnya "Edit DP / Bayar" dan "Lunasi sisa" melakukan aksi yang sama).
    if (hasPartialDp && (canRecordPayment || canMarkPaid)) {
      return (
        <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => openRow(l.id)}
            title="Buka panel pembayaran untuk mencatat termin atau melunasi sisa"
            className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 md:text-sm"
          >
            Bayar / Lunasi
          </button>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {canRecordPayment && readyForPayment && (
          <button
            type="button"
            onClick={() => openRow(l.id)}
            title="Catat uang masuk DP / termin (otomatis masuk KPI)"
            className="rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 md:text-sm"
          >
            Catat DP
          </button>
        )}
        {canMarkPaid && l.stage === "won" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => quickMarkPaid(l)}
            title={`Tandai seluruhnya lunas hari ini (${formatDate(today)})`}
            className="rounded-lg bg-brand-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50 md:text-sm"
          >
            {busy ? "..." : "Lunas"}
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="flex flex-col gap-3.5">
      {/* 5 Kartu Tab Kerja Ringkas (pola Meja Kerja Finance /pengajuan/review) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="tablist" aria-label="Kelompok pipeline penjualan">
        {SALES_WORKBENCH_TABS.map((t) => {
          const active = tab === t.key;
          const st = tabStats[t.key];
          const accent =
            t.key === "tagihan" && st.count > 0
              ? active
                ? "border-amber-600 bg-amber-50/90 ring-2 ring-amber-500/30"
                : "border-amber-300 bg-white hover:border-amber-500"
              : active
                ? "border-brand-700 bg-brand-50/80 ring-2 ring-brand-600/25"
                : "border-slate-200 bg-white hover:border-brand-500/60";
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              title={t.hint}
              onClick={() => switchTab(t.key)}
              className={`card-hover flex flex-col items-start rounded-2xl border p-3 text-left transition-all ${accent}`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className={`text-xs font-bold md:text-sm ${active ? "text-slate-900" : "text-slate-700"}`}>{t.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                    active
                      ? "bg-brand-700 text-white"
                      : t.key === "tagihan" && st.count > 0
                        ? "bg-amber-100 text-amber-900"
                        : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {formatNumber(st.count)}
                </span>
              </div>
              <span className="mt-1.5 text-sm font-bold tabular-nums text-slate-900 md:text-base">{rp(st.total)}</span>
              {t.key === "tagihan" && (
                <span className="text-[11px] text-amber-800 md:text-xs">sisa belum dibayar</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bilah Filter Ringkas */}
      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari customer, no. lead, SO, lokasi, produk..."
            aria-label="Cari penjualan"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 sm:col-span-2"
          />

          <SearchableMultiSelect
            values={stages}
            onChange={(vals) => setStages(vals as LeadStage[])}
            placeholder="Semua tahap"
            selectedLabel={(n) => `${n} tahap`}
            ariaLabel="Filter tahap"
            searchable={false}
            className={selectClass}
            options={stageChoices.map((s) => ({ value: s, label: STAGE_LABEL[s] }))}
          />

          <SearchableMultiSelect
            values={techs}
            onChange={(vals) => setTechs(vals as TechFamily[])}
            placeholder="Semua teknologi"
            selectedLabel={(n) => `${n} teknologi`}
            ariaLabel="Filter teknologi"
            searchable={false}
            className={selectClass}
            options={(Object.keys(TECH_FAMILIES) as TechFamily[]).map((t) => ({
              value: t,
              label: TECH_FAMILIES[t],
            }))}
          />

          <SearchableMultiSelect
            values={channels}
            onChange={(vals) => setChannels(vals as OrderChannel[])}
            placeholder="Semua jalur"
            selectedLabel={(n) => `${n} jalur`}
            ariaLabel="Filter jalur order"
            searchable={false}
            className={selectClass}
            options={ORDER_CHANNEL_OPTIONS}
          />

          <SearchableMultiSelect
            values={pics}
            onChange={setPics}
            placeholder="Semua PIC sales"
            selectedLabel={(n) => `${n} PIC sales`}
            ariaLabel="Filter PIC sales"
            searchPlaceholder="Cari PIC sales…"
            className={selectClass}
            options={people.map(([id, name]) => ({ value: id, label: name }))}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setMine((v) => !v)}
              className={`rounded-full border px-2.5 py-1 font-semibold ${
                mine
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {mine ? "✓ Lead saya" : "Lead saya (PIC / referral)"}
            </button>

            {(tab === "tagihan" || tab === "semua") && (
              <>
                <span className="ml-1 font-medium text-slate-500">Bayar:</span>
                {(
                  [
                    ["", "Semua"],
                    ["belum", "Belum bayar"],
                    ["dp", "Ada DP"],
                    ...(tab === "semua" ? ([["lunas", "Lunas"]] as const) : []),
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v || "all-pay"}
                    type="button"
                    onClick={() => setPayFilter(v)}
                    className={`rounded-full border px-2.5 py-1 font-semibold ${
                      payFilter === v
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </>
            )}

            {filtered && (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setStages([]);
                  setTechs([]);
                  setChannels([]);
                  setPics([]);
                  setMine(false);
                  setPayFilter("");
                  setSort("kerja");
                  clearPageFilters("penjualan");
                  showToast("Filter penjualan direset", { variant: "info" });
                }}
                className="ml-1 font-semibold text-brand-700 hover:underline"
              >
                Reset filter
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as Sort)}
              ariaLabel="Urutkan daftar"
              searchable={false}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand-600"
              options={(Object.keys(SORTS) as Sort[]).map((s) => ({
                value: s,
                label: SORTS[s],
              }))}
            />

            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => chooseView("table")}
                aria-pressed={view === "table"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  view === "table" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Tabel
              </button>
              <button
                type="button"
                onClick={() => chooseView("cards")}
                aria-pressed={view === "cards"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  view === "cards" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Kartu
              </button>
              <button
                type="button"
                onClick={() => chooseView("pic")}
                aria-pressed={view === "pic"}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  view === "pic" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                Per PIC
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowBulk((v) => !v)}
              aria-expanded={showBulk}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                showBulk
                  ? "border-brand-700 bg-brand-50 text-brand-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Excel massal
            </button>
          </div>
        </div>

        {showBulk && (
          <div className="anim-page-in flex flex-col gap-2 border-t border-slate-100 pt-2.5">
            <p className="text-xs text-slate-500">
              Ekspor {formatNumber(list.length)} lead yang sedang tampil, ubah atau tambah di Excel, lalu impor kembali. Tahap lead tidak diubah lewat file.
            </p>
            <BulkLeadSheet
              leads={list}
              ctx={{ products: [...names].map(([code, name]) => ({ code, name })), employees }}
              exportedBy={meName}
              today={today}
            />
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`anim-pop-in flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            Tutup
          </button>
        </div>
      )}

      {/* Ringkasan singkat di atas daftar (di mode Tabel, nominal total tampil di footer tabel agar tidak dobel) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 md:text-sm">
        <p>
          <span className="font-semibold text-slate-900">{formatNumber(list.length)} lead</span> ·{" "}
          {formatNumber(totals.units)} unit
          {(view === "cards" || view === "pic") && (
            <>
              {" · nilai "}
              <span className="font-bold tabular-nums text-brand-800">{rp(totals.value)}</span>
              {totals.paid > 0 && (
                <>
                  {" · "}
                  <span className="font-bold tabular-nums text-emerald-800">masuk {rp(totals.paid)}</span>
                </>
              )}
              {totals.remaining > 0 && (
                <>
                  {" · "}
                  <span className="font-bold tabular-nums text-amber-800">sisa {rp(totals.remaining)}</span>
                </>
              )}
            </>
          )}
        </p>
        <p className="text-slate-500">
          {view === "cards"
            ? "Klik kartu atau Detail untuk rincian, pembayaran, dan ubah tahap."
            : "Klik baris untuk rincian, pembayaran, dan ubah tahap."}
        </p>
      </div>

      {/* Konten Utama: Tabel 4 Kolom atau Kartu */}
      {list.length === 0 ? (
        <div key={`${tab}-empty`} className="anim-fade-in rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          {q.trim()
            ? `Tidak ada penjualan yang cocok dengan "${q.trim()}" di tab ${currentTabMeta.label}.`
            : `Tidak ada data penjualan di tab ${currentTabMeta.label}.`}
        </div>
      ) : view === "pic" ? (
        <div key={`${tab}-pic`} className="anim-page-in flex flex-col gap-3">
          {groupedByPic.map((g) => {
            const gUnits = g.items.reduce((s, l) => s + l.units, 0);
            const gValue = g.items.reduce((s, l) => s + l.value, 0);
            const gRemaining = g.items.reduce(
              (s, l) => s + (l.stage === "lost" ? 0 : computeLeadPaymentProgress(l, paymentsByLead[l.id] ?? []).remainingAmount),
              0,
            );
            return (
              <PicGroupCard
                key={g.key}
                name={g.name}
                unassigned={g.isUnassigned}
                countLabel={`${formatNumber(g.items.length)} lead · ${formatNumber(gUnits)} unit`}
                metric={tab === "tagihan" ? rp(gRemaining) : rp(gValue)}
                metricSub={
                  tab === "tagihan"
                    ? `sisa tagihan · total ${rp(gValue)}`
                    : gRemaining > 0 && gRemaining !== gValue
                      ? `sisa ${rp(gRemaining)}`
                      : undefined
                }
              >
                <ul className="divide-y divide-slate-100">
                  {g.items.map((l) => {
                    const pays = paymentsByLead[l.id] ?? [];
                    const open = expanded.has(l.id);
                    const prog = computeLeadPaymentProgress(l, pays);
                    return (
                      <li key={l.id} className={`px-4 py-3 transition-colors ${flashId === l.id ? "anim-flash" : ""}`}>
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={open}
                          onClick={() => toggleRow(l.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleRow(l.id);
                            }
                          }}
                          className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border font-mono text-[11px] leading-none ${
                                open
                                  ? "border-brand-600 bg-brand-50 text-brand-800"
                                  : "border-slate-300 bg-slate-50 text-slate-500"
                              }`}
                              aria-hidden
                            >
                              {open ? "−" : "+"}
                            </span>
                            <span className="font-mono text-xs font-semibold text-brand-800">{l.number}</span>
                            <span className="truncate font-semibold text-slate-900">{l.customer}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STAGE_STYLE[l.stage]}`}>
                              {STAGE_LABEL[l.stage]}
                            </span>
                            <PaymentStatusBadge lead={l} payments={pays} />
                          </div>
                          <div className="flex flex-wrap items-center gap-3" onClick={(e) => e.stopPropagation()}>
                            <div className="text-right">
                              <span className="font-bold tabular-nums text-slate-900">
                                {tab === "tagihan" ? rp(prog.remainingAmount) : rp(l.value)}
                              </span>
                              <span className="ml-1.5 text-xs text-slate-500">({formatNumber(l.units)} unit)</span>
                            </div>
                            {renderQuickActions(l, pays)}
                            <Link
                              href={`/penjualan/${l.id}`}
                              className="text-xs font-medium text-slate-500 hover:text-brand-800 hover:underline"
                            >
                              Detail →
                            </Link>
                          </div>
                        </div>
                        {open && (
                          <div className="mt-3 border-t border-slate-100 pt-3">
                            <ExpandedLeadBody
                              lead={l}
                              payments={pays}
                              names={names}
                              formProps={formProps}
                              today={today}
                              meId={meId}
                              manager={manager}
                              canRecordPayment={canRecordPayment}
                              canMarkPaid={canMarkPaid}
                              isTechOps={isTechOps}
                              canUploadAnyDoc={canUploadAnyDoc}
                              onCollapse={() => toggleRow(l.id)}
                              onFeedback={(ok, text) => notify(ok, text, l.id)}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </PicGroupCard>
            );
          })}
        </div>
      ) : view === "cards" ? (
        <ul key={`${tab}-cards`} className="anim-page-in grid grid-cols-1 gap-3 lg:grid-cols-2">
          {list.map((l) => {
            const pays = paymentsByLead[l.id] ?? [];
            const open = expanded.has(l.id);
            const prog = computeLeadPaymentProgress(l, pays);
            const items = l.items.map((it) => ({ ...it, label: itemLabel(it, l.notes, names) }));
            return (
              <li
                key={l.id}
                className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition-colors ${
                  flashId === l.id ? "anim-flash " : ""
                }${
                  open
                    ? "border-brand-600 lg:col-span-2"
                    : prog.state === "dp"
                      ? "card-hover border-amber-300"
                      : "card-hover border-slate-200 hover:border-slate-300"
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={open}
                  onClick={() => toggleRow(l.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleRow(l.id);
                    }
                  }}
                  className="flex flex-1 cursor-pointer flex-col gap-2.5 p-4 text-left"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[11px] font-bold leading-none ${
                          open
                            ? "border-brand-600 bg-brand-50 text-brand-800"
                            : "border-slate-300 bg-slate-50 text-slate-500"
                        }`}
                        aria-hidden
                      >
                        {open ? "−" : "+"}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 md:text-base">{l.customer}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-semibold text-brand-800">
                            {l.sales?.full_name ?? "-"}
                          </span>
                          {l.location && <span className="truncate text-slate-500">· {l.location}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {l.value ? (
                        <span className="block text-sm font-bold tabular-nums text-brand-800 md:text-base">
                          {rp(l.value)}
                        </span>
                      ) : (
                        <span className="block text-xs font-medium text-slate-400">Nilai belum diisi</span>
                      )}
                      <span className="text-[11px] text-slate-500 md:text-xs">{formatNumber(l.units)} unit</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pl-6">
                    {items.slice(0, 2).map((it, i) => (
                      <span
                        key={i}
                        className="max-w-full truncate rounded-md bg-logo-lime/25 px-2 py-0.5 text-xs font-medium text-slate-800"
                      >
                        {it.label} <span className="font-bold">×{formatNumber(it.units)}</span>
                      </span>
                    ))}
                    {items.length > 2 && (
                      <span className="text-xs font-semibold text-slate-500">+{items.length - 2} produk</span>
                    )}
                  </div>

                  <div className="pl-6">
                    <SalesProgressSummaryCell lead={l} payments={pays} />
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    <span className="truncate text-xs tabular-nums text-slate-400">
                      {l.number}
                      {l.so_number ? ` · SO ${l.so_number}` : ""} · {formatDate(l.lead_date)}
                    </span>
                    <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <Link
                        href={`/penjualan/${l.id}`}
                        className="text-xs font-medium text-slate-500 hover:text-brand-800 hover:underline md:text-sm"
                      >
                        Detail →
                      </Link>
                      {renderQuickActions(l, pays)}
                    </div>
                  </div>
                </div>

                {open && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-4">
                    <ExpandedLeadBody
                      lead={l}
                      payments={pays}
                      names={names}
                      formProps={formProps}
                      today={today}
                      meId={meId}
                      manager={manager}
                      canRecordPayment={canRecordPayment}
                      canMarkPaid={canMarkPaid}
                      isTechOps={isTechOps}
                      canUploadAnyDoc={canUploadAnyDoc}
                      onCollapse={() => toggleRow(l.id)}
                      onFeedback={(ok, text) => notify(ok, text, l.id)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        /* Mode Tabel Ringkas & Bebas Clutter (4 Kolom Utama, persis /pengajuan/review) */
        <div key={`${tab}-table`} className="anim-page-in overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 md:text-sm">
                <th className="px-3.5 py-3 font-semibold">Customer &amp; Produk</th>
                <th className="whitespace-nowrap px-3.5 py-3 font-semibold">Nilai</th>
                <th className="px-3.5 py-3 font-semibold">Tahap &amp; Pembayaran</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((l) => {
                const pays = paymentsByLead[l.id] ?? [];
                const open = expanded.has(l.id);
                const prog = computeLeadPaymentProgress(l, pays);
                const items = l.items.map((it) => ({ ...it, label: itemLabel(it, l.notes, names) }));
                return (
                  <Fragment key={l.id}>
                    <tr
                      onClick={() => toggleRow(l.id)}
                      className={`cursor-pointer align-top transition-colors hover:bg-brand-50/40 ${
                        flashId === l.id
                          ? "anim-flash"
                          : open
                            ? "bg-brand-50/40"
                            : prog.state === "dp"
                              ? "bg-amber-50/20"
                              : ""
                      }`}
                    >
                      {/* 1. Customer, PIC, Produk, Kode */}
                      <td className="max-w-[360px] px-3.5 py-3.5">
                        <div className="flex items-start gap-2">
                          <span
                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold leading-none ${
                              open
                                ? "border-brand-600 bg-brand-50 text-brand-800"
                                : "border-slate-300 bg-slate-50 text-slate-500"
                            }`}
                            aria-hidden
                          >
                            {open ? "−" : "+"}
                          </span>
                          <p className="min-w-0 text-sm font-bold text-slate-900 md:text-[15px]">{l.customer}</p>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-7 text-xs md:text-[13px]">
                          <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-semibold text-brand-800">
                            {l.sales?.full_name ?? "-"}
                          </span>
                          {l.location && <span className="text-slate-500">· {l.location}</span>}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-7">
                          {items.slice(0, 2).map((it, i) => (
                            <span
                              key={i}
                              className="max-w-full truncate rounded-md bg-logo-lime/25 px-2 py-0.5 text-xs font-medium text-slate-800"
                            >
                              {it.label} <span className="font-bold">×{formatNumber(it.units)}</span>
                            </span>
                          ))}
                          {items.length > 2 && (
                            <span className="text-xs font-semibold text-slate-500">+{items.length - 2} lagi</span>
                          )}
                        </div>

                        <p
                          className="mt-1 truncate pl-7 text-xs tabular-nums text-slate-400"
                          title={`${l.number}${l.so_number ? ` · SO ${l.so_number}` : ""} · ${formatDate(l.lead_date)}`}
                        >
                          {l.number}
                          {l.so_number ? ` · SO ${l.so_number}` : ""} · {formatDate(l.lead_date)}
                        </p>
                      </td>

                      {/* 2. Nilai Deal */}
                      <td className="whitespace-nowrap px-3.5 py-3.5 text-xs md:text-sm">
                        <p className="text-sm font-bold tabular-nums text-brand-800 md:text-base">{l.value ? rp(l.value) : "-"}</p>
                        <p className="mt-0.5 text-xs text-slate-500 md:text-[13px]">{formatNumber(l.units)} unit</p>
                      </td>

                      {/* 3. Tahap & Pembayaran */}
                      <td className="min-w-[260px] max-w-[360px] px-3.5 py-3.5">
                        <SalesProgressSummaryCell lead={l} payments={pays} />
                      </td>

                      {/* 4. Aksi */}
                      <td className="whitespace-nowrap px-3.5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col items-end gap-1.5">
                          {renderQuickActions(l, pays)}
                          <Link
                            href={`/penjualan/${l.id}`}
                            className="text-xs font-medium text-slate-500 hover:text-brand-800 hover:underline md:text-[13px]"
                          >
                            Detail →
                          </Link>
                        </div>
                      </td>
                    </tr>

                    {open && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={4} className="px-3.5 py-3.5">
                          <ExpandedLeadBody
                            lead={l}
                            payments={pays}
                            names={names}
                            formProps={formProps}
                            today={today}
                            meId={meId}
                            manager={manager}
                            canRecordPayment={canRecordPayment}
                            canMarkPaid={canMarkPaid}
                            isTechOps={isTechOps}
                            canUploadAnyDoc={canUploadAnyDoc}
                            onCollapse={() => toggleRow(l.id)}
                            onFeedback={(ok, text) => notify(ok, text, l.id)}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className="px-3.5 py-3 text-xs uppercase tracking-wide text-slate-600 md:text-sm">
                  Total ({formatNumber(list.length)} lead · {formatNumber(totals.units)} unit)
                </td>
                <td className="whitespace-nowrap px-3.5 py-3 text-sm font-bold tabular-nums text-brand-800 md:text-base">
                  {rp(totals.value)}
                </td>
                <td colSpan={2} className="px-3.5 py-3 text-xs md:text-sm">
                  {totals.paid > 0 && (
                    <span className="mr-3 font-semibold tabular-nums text-emerald-800">
                      Masuk {rp(totals.paid)}
                    </span>
                  )}
                  {totals.remaining > 0 && (
                    <span className="font-semibold tabular-nums text-amber-800">
                      Sisa {rp(totals.remaining)}
                    </span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

function InfoItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="font-semibold text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-slate-900">{children}</dd>
    </div>
  );
}

"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import DatePreview from "@/components/DatePreview";
import Highlight from "@/components/Highlight";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import {
  PRECHECK_ITEMS,
  TICKET_LEVELS,
  TICKET_PRIORITIES,
  TICKET_SLA_CATEGORIES,
  TICKET_STATUSES,
  WARRANTY_DECISIONS,
  computeTicketSlaDue,
  countPrecheckDone,
  ticketCustomerLabel,
  ticketSlaAlertOf,
  type AfterSalesTicket,
  type TicketLevel,
  type TicketPrecheck,
  type TicketPriority,
  type TicketSlaCategory,
  type TicketStatus,
  type WarrantyDecision,
} from "@/lib/after-sales";
import { warrantyAlertOf } from "@/lib/asset-iot";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { TICKET_SORTS, sortTickets, type TicketSort } from "@/lib/list-sort";
import { formItemsToModuleAttachments } from "@/lib/module-attachments";
import { normalizeText, searchTerms } from "@/lib/search";
import { createAfterSalesTicket } from "../ticket-actions";

export type TicketTab = "open" | "closed" | "all";

export type TicketLeadOption = { id: string; number: string; customer: string; customer_id: string | null };
export type TicketAssetOption = {
  id: string;
  code: string | null;
  name: string;
  device_uid?: string | null;
  category: string;
  lead_id: string | null;
  customer_id: string | null;
  holder: string | null;
  vendor_name?: string | null;
  warranty_expires_on?: string | null;
};
export type TicketCustomerOption = { id: string; name: string };

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

type Props = {
  tickets: AfterSalesTicket[];
  today: string;
  employeeId: string;
  leads: TicketLeadOption[];
  assets: TicketAssetOption[];
  customers: TicketCustomerOption[];
  initialOpenCreate: boolean;
  prefillAssetId: string;
  prefillLeadId: string;
  prefillCustomerId: string;
  initialTab: TicketTab;
  initialPriority: TicketPriority | "";
  initialLevel: TicketLevel | "";
  initialStatus: TicketStatus | "";
  initialPicId: string;
  initialQ: string;
  initialSort: TicketSort;
};

export default function TicketList({
  tickets,
  today,
  employeeId,
  leads,
  assets,
  customers,
  initialOpenCreate,
  prefillAssetId,
  prefillLeadId,
  prefillCustomerId,
  initialTab,
  initialPriority,
  initialLevel,
  initialStatus,
  initialPicId,
  initialQ,
  initialSort,
}: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<TicketTab>(initialTab);
  const [prioFilters, setPrioFilters] = useState<TicketPriority[]>(initialPriority ? [initialPriority] : []);
  const [levelFilters, setLevelFilters] = useState<TicketLevel[]>(initialLevel ? [initialLevel] : []);
  const [statusFilters, setStatusFilters] = useState<TicketStatus[]>(initialStatus ? [initialStatus] : []);
  const [picIds, setPicIds] = useState<string[]>(initialPicId ? [initialPicId] : []);
  const [slaOnlyOverdue, setSlaOnlyOverdue] = useState(false);
  const [q, setQ] = useState(initialQ);
  const [sort, setSort] = useState<TicketSort>(initialSort);
  const [filterOpen, setFilterOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // State form buka tiket baru langsung dari /penjualan/tiket (poin 2, 6, 7).
  const initialAsset = useMemo(() => assets.find((a) => a.id === prefillAssetId) ?? null, [assets, prefillAssetId]);
  const initialSlaCat: TicketSlaCategory =
    initialAsset && (initialAsset.category === "solar" || initialAsset.category === "smart_energy") ? "plts" : "non_plts";
  const initialWarranty: WarrantyDecision = (() => {
    if (!initialAsset?.warranty_expires_on) return "pending";
    const w = warrantyAlertOf(initialAsset.warranty_expires_on, today);
    if (w.level === "expired") return "out_of_warranty";
    if (w.level !== "none") return "in_warranty";
    return "pending";
  })();

  const [createOpen, setCreateOpen] = useState(
    initialOpenCreate || Boolean(prefillAssetId || prefillLeadId || prefillCustomerId),
  );
  const initialLeadId = prefillLeadId || initialAsset?.lead_id || "";
  const initialLeadCustomerId = leads.find((l) => l.id === initialLeadId)?.customer_id ?? "";
  const [assetId, setAssetId] = useState(prefillAssetId);
  const [leadId, setLeadId] = useState(initialLeadId);
  const [customerId, setCustomerId] = useState(initialLeadCustomerId || prefillCustomerId || initialAsset?.customer_id || "");
  const [customerName, setCustomerName] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("p2");
  const [slaCategory, setSlaCategory] = useState<TicketSlaCategory>(initialSlaCat);
  const [warrantyDecision, setWarrantyDecision] = useState<WarrantyDecision>(initialWarranty);
  const [warrantyReason, setWarrantyReason] = useState("");
  const [vendorName, setVendorName] = useState(initialAsset?.vendor_name ?? "");
  const [woNumber, setWoNumber] = useState("");
  const [servicePaidAt, setServicePaidAt] = useState("");
  const [slaDueOn, setSlaDueOn] = useState(
    () =>
      computeTicketSlaDue({
        slaCategory: initialSlaCat,
        warrantyDecision: initialWarranty,
        servicePaidAt: null,
        baseDate: today,
      }) ?? "",
  );
  const [slaDueManual, setSlaDueManual] = useState(false);
  const [slaCalcMsg, setSlaCalcMsg] = useState("");
  const [programLabel, setProgramLabel] = useState("");
  const [title, setTitle] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [precheck, setPrecheck] = useState<TicketPrecheck>({});
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const selectedAsset = useMemo(() => assets.find((a) => a.id === assetId) ?? null, [assets, assetId]);
  const selectedAssetWarranty = selectedAsset ? warrantyAlertOf(selectedAsset.warranty_expires_on, today) : null;

  function recalcDueIfAuto(
    nextCat: TicketSlaCategory,
    nextWar: WarrantyDecision,
    nextPaid: string,
    opts?: { force?: boolean; showFeedback?: boolean },
  ) {
    if (!opts?.force && slaDueManual) return;
    const due = computeTicketSlaDue({
      slaCategory: nextCat,
      warrantyDecision: nextWar,
      servicePaidAt: nextPaid || null,
      baseDate: today,
    });
    setSlaDueOn(due ?? "");
    if (opts?.showFeedback) {
      const days = nextCat === "plts" ? 14 : 7;
      const catText = nextCat === "plts" ? "PLTS" : "Non-PLTS";
      if (due) {
        const baseLabel =
          nextWar === "out_of_warranty" && nextPaid
            ? `tgl bayar servis ${formatDate(nextPaid)}`
            : `hari ini ${formatDate(today)}`;
        setSlaCalcMsg(`✓ Dihitung otomatis: ${formatDate(due)} (+${days} hari ${catText} dari ${baseLabel}).`);
      } else {
        setSlaCalcMsg(
          `Status Di Luar Garansi: isi "Tgl bayar biaya servis" di bawah dulu agar target SLA (+${days} hari ${catText}) bisa dihitung otomatis.`,
        );
      }
    }
  }

  function onSelectAsset(nextAssetId: string) {
    setAssetId(nextAssetId);
    const found = assets.find((a) => a.id === nextAssetId);
    if (!found) return;
    if (found.lead_id) {
      setLeadId(found.lead_id);
      const leadCust = leads.find((l) => l.id === found.lead_id)?.customer_id;
      if (leadCust) setCustomerId(leadCust);
      else if (found.customer_id) setCustomerId(found.customer_id);
    } else if (found.customer_id) {
      setCustomerId(found.customer_id);
    }
    if (found.vendor_name) setVendorName(found.vendor_name);
    const nextCat: TicketSlaCategory =
      found.category === "solar" || found.category === "smart_energy" ? "plts" : "non_plts";
    setSlaCategory(nextCat);
    let nextWar = warrantyDecision;
    if (found.warranty_expires_on) {
      const w = warrantyAlertOf(found.warranty_expires_on, today);
      if (w.level === "expired") nextWar = "out_of_warranty";
      else if (w.level !== "none") nextWar = "in_warranty";
      setWarrantyDecision(nextWar);
    }
    recalcDueIfAuto(nextCat, nextWar, servicePaidAt);
  }

  function onSelectLead(nextLeadId: string) {
    setLeadId(nextLeadId);
    const found = leads.find((l) => l.id === nextLeadId);
    if (found?.customer_id) {
      setCustomerId(found.customer_id);
      setCustomerName("");
    }
  }

  const selectedLead = useMemo(() => leads.find((l) => l.id === leadId) ?? null, [leads, leadId]);
  const leadLinkedAssets = useMemo(
    () => (leadId ? assets.filter((a) => a.lead_id === leadId) : []),
    [assets, leadId],
  );

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (uploading) return setFormError("Tunggu unggahan file selesai terlebih dahulu.");
    if (!leadId && !assetId && !customerId && !customerName.trim()) {
      return setFormError("Pilih minimal salah satu: Penjualan/Lead, Aset, Pelanggan, atau isi nama pelanggan.");
    }
    setFormError(null);
    startTransition(async () => {
      const res = await createAfterSalesTicket({
        leadId: leadId || null,
        assetId: assetId || null,
        customerId: customerId || null,
        customerName: customerName.trim() || null,
        priority,
        title,
        symptoms,
        precheck,
        programLabel,
        slaCategory,
        warrantyDecision,
        warrantyReason,
        vendorName,
        woNumber,
        servicePaidAt: servicePaidAt || undefined,
        slaDueOn: slaDueOn || undefined,
        attachments: formItemsToModuleAttachments(attachments),
      });
      if (!res.ok) return setFormError(res.message);
      setTitle("");
      setSymptoms("");
      setPrecheck({});
      setAttachments([]);
      setCreateOpen(false);
      if (res.id) {
        router.push(`/penjualan/tiket/${res.id}`);
      } else {
        router.refresh();
      }
    });
  }

  const openAll = useMemo(() => tickets.filter((t) => t.status !== "closed"), [tickets]);
  const p1Open = useMemo(() => openAll.filter((t) => t.priority === "p1").length, [openAll]);
  const slaOverdueOpen = useMemo(
    () =>
      openAll.filter((t) => {
        const s = ticketSlaAlertOf(t, today).state;
        return s === "overdue" || s === "soon";
      }).length,
    [openAll, today],
  );
  const l3Open = useMemo(() => openAll.filter((t) => t.level === "l3").length, [openAll]);

  const pics = useMemo(
    () =>
      [
        ...new Map(
          tickets.flatMap((t) =>
            t.assigned_to && t.assignee?.full_name ? [[t.assigned_to, t.assignee.full_name] as const] : [],
          ),
        ).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1], "id")),
    [tickets],
  );

  const terms = useMemo(() => searchTerms(q), [q]);

  const visible = useMemo(() => {
    const filtered = tickets.filter((t) => {
      if (tab === "open" && t.status === "closed") return false;
      if (tab === "closed" && t.status !== "closed") return false;
      if (prioFilters.length > 0 && !prioFilters.includes(t.priority)) return false;
      if (levelFilters.length > 0 && !levelFilters.includes(t.level)) return false;
      if (statusFilters.length > 0 && !statusFilters.includes(t.status)) return false;
      if (slaOnlyOverdue) {
        const st = ticketSlaAlertOf(t, today).state;
        if (st !== "overdue" && st !== "soon") return false;
      }
      if (picIds.length > 0) {
        const matchesPic = picIds.some((id) => (id === "__none__" ? t.assigned_to === null : t.assigned_to === id));
        if (!matchesPic) return false;
      }
      if (!terms.length) return true;
      const hay = normalizeText(
        `${t.number} ${t.wo_number ?? ""} ${t.vendor_name ?? ""} ${t.title} ${t.symptoms} ${t.program_label ?? ""} ${t.lead?.number ?? ""} ${ticketCustomerLabel(t)} ${t.asset?.device_uid ?? ""} ${t.asset?.name ?? ""} ${t.asset?.code ?? ""} ${t.assignee?.full_name ?? ""} ${t.opener?.full_name ?? ""}`,
      );
      return terms.every((term) => hay.includes(term));
    });
    return sortTickets(filtered, sort);
  }, [tickets, tab, prioFilters, levelFilters, statusFilters, slaOnlyOverdue, picIds, terms, sort, today]);

  const activeFilterCount =
    (prioFilters.length > 0 ? 1 : 0) +
    (levelFilters.length > 0 ? 1 : 0) +
    (statusFilters.length > 0 ? 1 : 0) +
    (picIds.length > 0 ? 1 : 0) +
    (slaOnlyOverdue ? 1 : 0);
  const hasChanges = activeFilterCount > 0 || Boolean(q.trim()) || sort !== "sla";

  function handleTabChange(next: TicketTab) {
    setTab(next);
    if (next === "open") setStatusFilters((prev) => prev.filter((s) => s !== "closed"));
    if (next === "closed") {
      setStatusFilters([]);
      setSlaOnlyOverdue(false);
    }
  }

  function resetFilters() {
    setQ("");
    setPrioFilters([]);
    setLevelFilters([]);
    setStatusFilters([]);
    setPicIds([]);
    setSlaOnlyOverdue(false);
    setSort("sla");
  }

  return (
    <>
      {/* Tombol & Form Buka Tiket Baru langsung di /penjualan/tiket */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCreateOpen((v) => !v)}
          className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-brand-800"
        >
          {createOpen ? "Tutup form tiket baru" : "+ Buka tiket baru"}
        </button>
        <p className="text-xs text-slate-500">
          Bisa dihubungkan ke Penjualan, Aset (mis. PLTS lama / CSR), atau Pelanggan langsung.
        </p>
      </div>

      {createOpen && (
        <form
          onSubmit={handleCreate}
          className="flex flex-col gap-4 rounded-2xl border-2 border-brand-200 bg-white p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Buka Tiket Keluhan / After Sales Baru</h2>
              <p className="text-xs text-slate-500">
                Jika memilih Aset yang sudah terhubung ke Penjualan atau punya info garansi/vendor, sistem otomatis mengisinya.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              ✕ Tutup
            </button>
          </div>

          {/* 1. Hubungkan ke Aset / Penjualan / Pelanggan */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Perangkat / Aset terkait (opsional)</span>
              <SearchableSelect
                value={assetId}
                onChange={onSelectAsset}
                ariaLabel="Perangkat atau aset"
                searchPlaceholder="Cari ID Unit QR (PLTS...), kode, atau nama aset…"
                className={inputCls}
                options={[
                  { value: "", label: "— Tidak memilih aset —" },
                  ...assets.map((a) => ({
                    value: a.id,
                    label: `${[a.device_uid, a.code].filter(Boolean).join(" · ") ? `[${[a.device_uid, a.code].filter(Boolean).join(" · ")}] ` : ""}${a.name}${a.holder ? ` (${a.holder})` : ""}`,
                  })),
                ]}
              />
              {selectedAssetWarranty && selectedAssetWarranty.level !== "none" && (
                <span className={`mt-0.5 self-start rounded-full px-2 py-0.5 text-[11px] font-semibold ${selectedAssetWarranty.badgeStyle}`}>
                  🛡️ Aset ini: {selectedAssetWarranty.label} (s/d {formatDate(selectedAsset?.warranty_expires_on)})
                </span>
              )}
              {!assetId && leadLinkedAssets.length > 0 && (
                <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] font-normal text-amber-900">
                  <span>Lead ini punya aset terdaftar, pilih cepat:</span>
                  {leadLinkedAssets.slice(0, 3).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectAsset(a.id)}
                      className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-brand-800 hover:bg-amber-100"
                    >
                      {[a.code, a.name].filter(Boolean).join(" · ")}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Penjualan / Lead terkait (opsional)</span>
              <SearchableSelect
                value={leadId}
                onChange={onSelectLead}
                ariaLabel="Penjualan terkait"
                searchPlaceholder="Cari nomor lead / customer…"
                className={inputCls}
                options={[
                  { value: "", label: "— Tanpa lead (unit lama / hibah / CSR) —" },
                  ...leads.map((l) => ({ value: l.id, label: `${l.customer} · ${l.number}` })),
                ]}
              />
            </div>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Pelanggan (opsional, otomatis dari lead/aset)</span>
              <SearchableSelect
                value={customerId}
                onChange={setCustomerId}
                ariaLabel="Pelanggan"
                searchPlaceholder="Cari nama pelanggan…"
                className={inputCls}
                options={[
                  { value: "", label: "— Otomatis / isi manual di samping —" },
                  ...customers.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
              {selectedLead?.customer_id && (
                <span className="text-[11px] font-normal text-brand-800">
                  ✓ Tersinkron otomatis dengan pelanggan pada lead {selectedLead.number}.
                </span>
              )}
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Nama pelanggan bebas (jika belum ada di daftar)
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="mis. PT Royal Korindah / Tambak Pak Nurjai"
                className={inputCls}
              />
            </label>
          </div>

          {/* 2. Prioritas & Kategori SLA */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-700">Prioritas Tiket</p>
              <div className="grid grid-cols-3 gap-2">
                {(["p1", "p2", "p3"] as TicketPriority[]).map((p) => {
                  const info = TICKET_PRIORITIES[p];
                  const active = priority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`rounded-xl border p-2 text-left transition ${
                        active ? `${info.cardStyle} ring-2 ring-brand-600/40` : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${info.badgeStyle}`}>
                        {info.label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{TICKET_PRIORITIES[priority].examples}</p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <span>Kategori SLA (kesepakatan 25 Des 2026)</span>
                <SearchableSelect
                  value={slaCategory}
                  onChange={(v) => {
                    const next = v as TicketSlaCategory;
                    setSlaCategory(next);
                    recalcDueIfAuto(next, warrantyDecision, servicePaidAt);
                  }}
                  searchable={false}
                  ariaLabel="Kategori SLA"
                  className={inputCls}
                  options={(Object.entries(TICKET_SLA_CATEGORIES) as [TicketSlaCategory, { label: string }][]).map(
                    ([k, v]) => ({ value: k, label: v.label }),
                  )}
                />
              </div>
              <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="create-ticket-sla-due">Target selesai SLA</label>
                  <button
                    type="button"
                    onClick={() => {
                      setSlaDueManual(false);
                      recalcDueIfAuto(slaCategory, warrantyDecision, servicePaidAt, { force: true, showFeedback: true });
                    }}
                    className="shrink-0 text-[11px] font-semibold text-brand-700 hover:underline"
                  >
                    Hitung otomatis
                  </button>
                </div>
                <input
                  id="create-ticket-sla-due"
                  type="date"
                  value={slaDueOn}
                  onChange={(e) => {
                    setSlaDueManual(true);
                    setSlaCalcMsg("");
                    setSlaDueOn(e.target.value);
                  }}
                  className={inputCls}
                />
                <DatePreview value={slaDueOn} compact />
                {slaCalcMsg && (
                  <p
                    className={`text-[11px] font-normal ${
                      slaCalcMsg.startsWith("✓") ? "text-brand-800" : "text-amber-800"
                    }`}
                  >
                    {slaCalcMsg}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 3. Garansi, Vendor & Nomor WO */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              <span>Status Garansi</span>
              <SearchableSelect
                value={warrantyDecision}
                onChange={(v) => {
                  const next = v as WarrantyDecision;
                  setWarrantyDecision(next);
                  recalcDueIfAuto(slaCategory, next, servicePaidAt);
                }}
                searchable={false}
                ariaLabel="Status garansi"
                className={inputCls}
                options={(Object.entries(WARRANTY_DECISIONS) as [WarrantyDecision, { label: string }][]).map(
                  ([k, v]) => ({ value: k, label: v.label }),
                )}
              />
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Vendor Pelaksana (mis. HSP)
              <input
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder="mis. HSP / Internal TechOps"
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Nomor WO (opsional)
              <input
                value={woNumber}
                onChange={(e) => setWoNumber(e.target.value)}
                placeholder="mis. WO-2026-014"
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Tgl bayar biaya servis (luar garansi)
              <input
                type="date"
                value={servicePaidAt}
                onChange={(e) => {
                  setServicePaidAt(e.target.value);
                  recalcDueIfAuto(slaCategory, warrantyDecision, e.target.value);
                }}
                className={inputCls}
              />
              <DatePreview value={servicePaidAt} compact />
            </label>

            {warrantyDecision !== "pending" && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2 lg:col-span-4">
                Alasan keputusan garansi (opsional)
                <input
                  value={warrantyReason}
                  onChange={(e) => setWarrantyReason(e.target.value)}
                  placeholder="mis. Masih dalam masa garansi 6 bulan sejak BAST / Lewat masa garansi atau terkena petir"
                  className={inputCls}
                />
              </label>
            )}
          </div>

          {/* 4. Detail keluhan & Lampiran File */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              Ringkasan keluhan / gejala
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="mis. Inverter PLTS 20 kWp error kode E04 / EBII offline sejak pagi"
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              Kronologi &amp; detail gejala
              <textarea
                rows={2}
                value={symptoms}
                onChange={(e) => setSymptoms(e.target.value)}
                placeholder="Kapan mulai terjadi, tanda-tanda di alat/dashboard, laporan dari lokasi..."
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Label program (opsional)
              <input
                value={programLabel}
                onChange={(e) => setProgramLabel(e.target.value)}
                placeholder="mis. Program P4G / CSR / Hibah"
                className={inputCls}
              />
            </label>

            <div className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
              <span>Lampiran foto kerusakan, video, WO, atau dokumen (Drive / link)</span>
              <FileOrLinkInput
                compact
                items={attachments}
                onChange={setAttachments}
                onUploadingChange={setUploading}
                uploadContext={{ module: "after_sales_ticket", purpose: "ticket", employeeId }}
              />
            </div>
          </div>

          {/* 5. Checklist 4 Cek Awal L1 */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <p className="text-xs font-bold text-slate-800">Checklist 4 Cek Awal L1 (opsional, lewat telepon sebelum kirim teknisi)</p>
            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {PRECHECK_ITEMS.map((item) => (
                <label key={item.key} className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(precheck[item.key])}
                    onChange={(e) => setPrecheck((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 accent-brand-700"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{formError}</p>}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={pending || uploading}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Membuka tiket..." : uploading ? "Menunggu unggahan..." : `Buka tiket ${TICKET_PRIORITIES[priority].code}`}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Ringkasan kartu prioritas & SLA */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <StatCardButton
          label="P1 Kritis"
          value={p1Open}
          tone={p1Open > 0 ? "red" : "plain"}
          active={tab === "open" && prioFilters.length === 1 && prioFilters[0] === "p1" && !slaOnlyOverdue}
          onClick={() => {
            setTab("open");
            setLevelFilters([]);
            setStatusFilters([]);
            setSlaOnlyOverdue(false);
            setPrioFilters((prev) => (prev.length === 1 && prev[0] === "p1" ? [] : ["p1"]));
          }}
        />
        <StatCardButton
          label="SLA mepet / lewat"
          value={slaOverdueOpen}
          tone={slaOverdueOpen > 0 ? "amber" : "plain"}
          active={tab === "open" && slaOnlyOverdue}
          onClick={() => {
            setTab("open");
            setPrioFilters([]);
            setLevelFilters([]);
            setStatusFilters([]);
            setSlaOnlyOverdue((v) => !v);
          }}
        />
        <StatCardButton
          label="Eskalasi L3 (Head TO)"
          value={l3Open}
          tone={l3Open > 0 ? "red" : "plain"}
          active={tab === "open" && levelFilters.length === 1 && levelFilters[0] === "l3" && !slaOnlyOverdue}
          onClick={() => {
            setTab("open");
            setPrioFilters([]);
            setStatusFilters([]);
            setSlaOnlyOverdue(false);
            setLevelFilters((prev) => (prev.length === 1 && prev[0] === "l3" ? [] : ["l3"]));
          }}
        />
        <StatCardButton
          label="Total tiket terbuka"
          value={openAll.length}
          tone="plain"
          active={tab === "open" && prioFilters.length === 0 && levelFilters.length === 0 && statusFilters.length === 0 && !slaOnlyOverdue}
          onClick={() => {
            setTab("open");
            setPrioFilters([]);
            setLevelFilters([]);
            setStatusFilters([]);
            setSlaOnlyOverdue(false);
          }}
        />
      </div>

      {/* Tab status */}
      <nav className="flex flex-wrap gap-x-4 gap-y-1 border-b border-slate-200 text-sm" aria-label="Status tiket">
        {(
          [
            ["open", `Terbuka (${openAll.length})`],
            ["closed", `Ditutup (${tickets.length - openAll.length})`],
            ["all", `Semua (${tickets.length})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => handleTabChange(k)}
            className={`shrink-0 border-b-2 pb-2 font-semibold transition-colors ${
              tab === k ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {lbl}
          </button>
        ))}
      </nav>

      {/* Toolbar Pencarian, Urutkan & Filter */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              🔍
            </span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nomor tiket, ID Unit QR (PLTS...), no. WO, vendor, judul, customer, alat, atau PIC…"
              aria-label="Cari tiket after sales"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2 pl-9 pr-8 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label="Bersihkan pencarian tiket"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1 text-xs font-semibold text-slate-400 hover:text-slate-700"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as TicketSort)}
              ariaLabel="Urutkan tiket"
              searchable={false}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-brand-600"
              options={(Object.entries(TICKET_SORTS) as [TicketSort, string][]).map(([k, lbl]) => ({
                value: k,
                label: `Urut: ${lbl}`,
              }))}
            />

            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              aria-expanded={filterOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                filterOpen || activeFilterCount > 0
                  ? "border-brand-600 bg-brand-50 text-brand-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span aria-hidden>⛃</span>
              <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
            </button>

            {hasChanges && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {filterOpen && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Prioritas</span>
              <SearchableMultiSelect
                ariaLabel="Prioritas"
                searchable={false}
                values={prioFilters}
                onChange={(vals) => setPrioFilters(vals as TicketPriority[])}
                placeholder="Semua prioritas"
                selectedLabel={(n) => `${n} prioritas`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={(["p1", "p2", "p3"] as TicketPriority[]).map((p) => ({
                  value: p,
                  label: TICKET_PRIORITIES[p].label,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Level eskalasi</span>
              <SearchableMultiSelect
                ariaLabel="Level eskalasi"
                searchable={false}
                values={levelFilters}
                onChange={(vals) => setLevelFilters(vals as TicketLevel[])}
                placeholder="Semua level"
                selectedLabel={(n) => `${n} level`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={(["l1", "l2", "l3"] as TicketLevel[]).map((lvl) => ({
                  value: lvl,
                  label: TICKET_LEVELS[lvl].label,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Status tiket</span>
              <SearchableMultiSelect
                ariaLabel="Status tiket"
                searchable={false}
                values={statusFilters}
                onChange={(vals) => setStatusFilters(vals as TicketStatus[])}
                disabled={tab === "closed"}
                placeholder="Semua status"
                selectedLabel={(n) => `${n} status`}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                options={(Object.keys(TICKET_STATUSES) as TicketStatus[])
                  .filter((st) => tab === "all" || st !== "closed")
                  .map((st) => ({
                    value: st,
                    label: TICKET_STATUSES[st].label,
                  }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>PIC penanganan</span>
              <SearchableMultiSelect
                ariaLabel="PIC penanganan"
                values={picIds}
                onChange={setPicIds}
                placeholder="Semua PIC"
                selectedLabel={(n) => `${n} PIC`}
                searchPlaceholder="Cari PIC…"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={[
                  { value: "__none__", label: "Belum ada PIC" },
                  ...pics.map(([id, name]) => ({ value: id, label: name })),
                ]}
              />
            </div>
          </div>
        )}

        <p className="text-xs text-slate-500">
          Menampilkan <strong className="tabular-nums text-slate-700">{formatNumber(visible.length)}</strong> tiket.
        </p>
      </section>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Tidak ada tiket after sales yang cocok dengan filter saat ini.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((t) => {
            const prio = TICKET_PRIORITIES[t.priority];
            const lvl = TICKET_LEVELS[t.level];
            const st = TICKET_STATUSES[t.status as TicketStatus];
            const slaCat = TICKET_SLA_CATEGORIES[t.sla_category];
            const slaAlert = ticketSlaAlertOf(t, today);
            const warranty = WARRANTY_DECISIONS[t.warranty_decision];
            const custLabel = ticketCustomerLabel(t);
            const showUpdated = Boolean(t.updated_at && t.updated_at !== t.opened_at);
            const isOpen = expandedId === t.id;
            return (
              <li
                key={t.id}
                className={`overflow-hidden rounded-2xl border transition ${
                  isOpen
                    ? "border-brand-300 bg-white shadow-sm ring-1 ring-brand-200"
                    : t.status === "closed"
                      ? "border-slate-200 bg-white hover:border-brand-300"
                      : `${prio.cardStyle} hover:border-brand-400`
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : t.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-start justify-between gap-3 p-3 text-left hover:bg-slate-50/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-700">
                        <Highlight text={t.number} terms={terms} />
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${prio.badgeStyle}`}>{prio.code}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>{st.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${slaCat.badgeStyle}`}>{slaCat.shortLabel}</span>
                      {slaAlert.state !== "none" && (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${slaAlert.badgeStyle}`}>
                          {slaAlert.label}
                        </span>
                      )}
                      {t.warranty_decision !== "pending" && (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${warranty.style}`}>
                          {warranty.shortLabel}
                        </span>
                      )}
                      {t.wo_number && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                          WO: <Highlight text={t.wo_number} terms={terms} />
                        </span>
                      )}
                      {t.survey_score !== null && (
                        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">
                          ★ {t.survey_score}/5
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm font-semibold leading-snug text-slate-900">
                      <Highlight text={t.title} terms={terms} />
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-600">
                      <Highlight text={t.lead ? `${t.lead.number} · ${custLabel}` : custLabel} terms={terms} />
                      {t.vendor_name ? ` · Vendor: ${t.vendor_name}` : ""}
                      {t.assignee ? ` · PIC ${t.assignee.full_name}` : ""}
                    </p>
                  </div>
                  <span className="mt-1 shrink-0 text-xs text-slate-400" aria-hidden>
                    {isOpen ? "▴" : "▾"}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-3 text-xs text-slate-700">
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
                      <div>
                        <dt className="text-[11px] text-slate-500">Pelanggan / Lead</dt>
                        <dd className="font-medium text-slate-900">
                          <Highlight text={t.lead ? `${t.lead.number} · ${custLabel}` : custLabel} terms={terms} />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-500">Alat &amp; Vendor</dt>
                        <dd className="font-medium text-slate-900">
                          {t.asset ? (
                            <Highlight
                              text={[t.asset.device_uid, t.asset.name].filter(Boolean).join(" · ")}
                              terms={terms}
                            />
                          ) : (
                            "–"
                          )}
                          {t.vendor_name ? ` · ${t.vendor_name}` : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-slate-500">Level, PIC &amp; SLA</dt>
                        <dd className="font-medium text-slate-900">
                          {lvl.label} · {t.assignee ? t.assignee.full_name : "Belum ada PIC"} · Cek L1 {countPrecheckDone(t.precheck)}/4
                          {t.sla_due_on ? ` · Target ${formatDate(t.sla_due_on)}` : ""}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-2 text-[11px] text-slate-500">
                      Dibuka {formatDateTime(t.opened_at)}
                      {t.opener ? ` oleh ${t.opener.full_name}` : ""}
                      {showUpdated ? ` · Diperbarui ${formatDateTime(t.updated_at)}` : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-2.5">
                      <Link
                        href={`/penjualan/tiket/${t.id}`}
                        className="rounded-lg bg-brand-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-900"
                      >
                        Buka detail, lampiran, PDF &amp; vendor →
                      </Link>
                      {t.lead_id && (
                        <Link
                          href={`/penjualan/${t.lead_id}#after-sales`}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Lihat lead penjualan
                        </Link>
                      )}
                      {t.asset_id && (
                        <Link
                          href={`/aset/${t.asset_id}`}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Lihat aset
                        </Link>
                      )}
                      {t.customer_id && (
                        <Link
                          href={`/pelanggan/${t.customer_id}`}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Profil pelanggan
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function StatCardButton({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: "red" | "amber" | "plain";
  active?: boolean;
  onClick: () => void;
}) {
  const cls =
    tone === "red"
      ? "border-red-200 bg-red-50 text-red-900 hover:border-red-300"
      : tone === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-950 hover:border-amber-300"
        : "border-slate-200 bg-white text-slate-900 hover:border-brand-300";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`card-hover flex h-full flex-col items-start rounded-xl border p-3 text-left shadow-2xs transition-colors ${cls} ${
        active ? "border-brand-600 ring-2 ring-brand-600/20" : ""
      }`}
    >
      <p className="text-xs opacity-80">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums">{value}</p>
    </button>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import { formatDate, formatNumber } from "@/lib/format";
import { statusLabel, type RequestStatus } from "@/lib/requests";
import { LEAD_SOURCES, itemLabel, type Lead, type LeadClaim } from "@/lib/sales";
import { DATA_CONSENT_OPTIONS, ORDER_CHANNELS, hasPondSpecs } from "@/lib/sales-order";
import LeadForm, { leadToFormInitial, type LeadFormOptions } from "../LeadForm";

const rp = (n: number) => `Rp${formatNumber(n)}`;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-slate-900">{children}</dd>
    </div>
  );
}

export default function LeadDetailCard({
  lead,
  meId,
  today,
  canEdit,
  canClaim,
  closed,
  claims,
  paidAmount,
  remainingAmount,
  productNames,
  formProps,
}: {
  lead: Lead;
  meId: string;
  today: string;
  canEdit: boolean;
  canClaim: boolean;
  closed: boolean;
  claims: LeadClaim[];
  paidAmount: number;
  remainingAmount: number;
  productNames: Record<string, string>;
  formProps: LeadFormOptions;
}) {
  const [editing, setEditing] = useState(false);
  const [openSection, setOpenSection] = useState<"pond_specs" | "consent" | undefined>(undefined);
  const [savedMsg, setSavedMsg] = useState("");
  const editCardRef = useRef<HTMLDivElement>(null);

  const productName = useMemo(() => new Map(Object.entries(productNames)), [productNames]);
  const channelInfo = ORDER_CHANNELS[lead.order_channel];
  const consentInfo = DATA_CONSENT_OPTIONS[lead.data_consent_status];
  const hasSpecs = hasPondSpecs(lead.pond_specs);

  useEffect(() => {
    if (!savedMsg) return;
    const t = setTimeout(() => setSavedMsg(""), 4000);
    return () => clearTimeout(t);
  }, [savedMsg]);

  function openEditor(section?: "pond_specs" | "consent") {
    setSavedMsg("");
    setOpenSection(section);
    setEditing(true);
    requestAnimationFrame(() => {
      if (section === "pond_specs") {
        document.getElementById("data-teknis")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        editCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && (
          <button
            type="button"
            onClick={() => (editing ? setEditing(false) : openEditor())}
            className={`rounded-lg border px-4 py-2.5 text-sm font-medium transition ${
              editing
                ? "border-brand-600 bg-brand-50 text-brand-800 hover:bg-brand-100"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {editing ? "Tutup ubah data" : "Ubah data"}
          </button>
        )}
        {canClaim && (
          <Link
            href={`/pengajuan/komisi/baru?lead=${lead.id}`}
            className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
          >
            Buat klaim komisi
          </Link>
        )}
      </div>

      {savedMsg && (
        <div
          role="status"
          className="anim-page-in rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-900"
        >
          {savedMsg}
        </div>
      )}

      {editing ? (
        <div ref={editCardRef} className="anim-page-in rounded-2xl border-2 border-brand-600/35 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Ubah data lead</h2>
              <p className="text-xs text-slate-500">Ubah data di sini lalu klik Simpan tanpa pindah halaman.</p>
            </div>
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
            initial={leadToFormInitial(lead)}
            defaultOpenSection={openSection}
            onDone={() => {
              setEditing(false);
              setOpenSection(undefined);
              setSavedMsg("Perubahan data lead berhasil disimpan.");
            }}
            onCancel={() => {
              setEditing(false);
              setOpenSection(undefined);
            }}
          />
        </div>
      ) : (
        <>
          <CollapsibleCard title="Detail lead & produk">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Tanggal lead masuk">{formatDate(lead.lead_date)}</Field>
              <Field label="Sumber & Jalur Order">
                {LEAD_SOURCES[lead.source]} · {channelInfo.label}
              </Field>
              <Field label="Kode referral (asal lead)">
                {lead.referral_code ? `${lead.referral_code} · ${lead.referral?.full_name ?? "-"}` : "Tanpa kode referral"}
              </Field>
              <Field label={channelInfo.ownerRole.trim().toLowerCase() === "order owner" ? "Order Owner" : `Order Owner (${channelInfo.ownerRole})`}>
                {lead.sales?.full_name ?? "-"}
              </Field>
              <Field label="Kontak">{lead.contact || "-"}</Field>
              <Field label="Lokasi">{lead.location || "-"}</Field>
              <Field label="Total unit">{formatNumber(lead.units)}</Field>
              <Field label="Persetujuan data & konten (UU PDP)">
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${consentInfo.style}`}>
                  {consentInfo.label}
                </span>
                {lead.data_consent_at && <span className="ml-1.5 text-xs text-slate-500">({formatDate(lead.data_consent_at)})</span>}
                {lead.data_consent_note && <span className="mt-1 block text-xs text-slate-600">{lead.data_consent_note}</span>}
              </Field>
              {lead.so_number && <Field label="No. Sales Order / invoice">{lead.so_number}</Field>}
              {lead.closed_on && <Field label="Tanggal closing">{formatDate(lead.closed_on)}</Field>}
              {(closed || paidAmount > 0) && (
                <Field label="Pembayaran">
                  {lead.paid_on ? (
                    <span className="font-semibold text-brand-800">Lunas {formatDate(lead.paid_on)}</span>
                  ) : paidAmount > 0 ? (
                    <span className="font-semibold text-amber-800">
                      Masuk DP {rp(paidAmount)} (KPI) · Sisa {rp(remainingAmount)}
                    </span>
                  ) : (
                    <span className="font-semibold text-orange-800">Belum lunas</span>
                  )}
                </Field>
              )}
              {lead.installed_on && <Field label="Instalasi & BAST">{formatDate(lead.installed_on)}</Field>}
              {closed && (
                <Field label="Klaim komisi">
                  {claims.length
                    ? claims.map((c) => `${c.number} · ${statusLabel(c.status as RequestStatus, "commission")} · ${c.requester_name}`).join("\n")
                    : "Belum diklaim"}
                </Field>
              )}
            </dl>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="py-1.5 pr-2 font-medium">Produk</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Unit</th>
                    <th className="py-1.5 text-right font-medium">Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {lead.items.map((it, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="py-1.5 pr-2">{itemLabel(it, lead.notes, productName)}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(it.units)}</td>
                      <td className="py-1.5 text-right tabular-nums">{it.value ? rp(it.value) : "-"}</td>
                    </tr>
                  ))}
                </tbody>
                {lead.items.length > 1 && (
                  <tfoot>
                    <tr className="font-semibold text-slate-900">
                      <td className="py-1.5 pr-2">Total</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(lead.units)}</td>
                      <td className="py-1.5 text-right tabular-nums">{rp(lead.value)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {lead.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{lead.notes}</p>}
          </CollapsibleCard>

          {/* Data Teknis & Baseline Tambak (SOP Tahap 1 & 2) */}
          {(hasSpecs || canEdit) && (
            <CollapsibleCard
              title="Data Teknis & Baseline Tambak"
              actions={
                canEdit ? (
                  <button
                    type="button"
                    onClick={() => openEditor("pond_specs")}
                    className="text-xs font-semibold text-brand-700 hover:underline"
                  >
                    {hasSpecs ? "Ubah data teknis" : "+ Lengkapi data teknis & baseline"}
                  </button>
                ) : undefined
              }
            >
              {hasSpecs ? (
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {lead.pond_specs.commodity && <Field label="Komoditas">{lead.pond_specs.commodity}</Field>}
                  {(lead.pond_specs.pond_count || lead.pond_specs.pond_area_m2) && (
                    <Field label="Jumlah & luas kolam">
                      {[lead.pond_specs.pond_count, lead.pond_specs.pond_area_m2].filter(Boolean).join(" · ")}
                    </Field>
                  )}
                  {(lead.pond_specs.power_source || lead.pond_specs.power_capacity) && (
                    <Field label="Listrik & kapasitas daya">
                      {[lead.pond_specs.power_source, lead.pond_specs.power_capacity].filter(Boolean).join(" · ")}
                    </Field>
                  )}
                  {lead.pond_specs.signal_quality && <Field label="Kualitas sinyal">{lead.pond_specs.signal_quality}</Field>}
                  {lead.pond_specs.baseline_energy && (
                    <Field label="Baseline energi pra-pasang">{lead.pond_specs.baseline_energy}</Field>
                  )}
                  {lead.pond_specs.baseline_production && (
                    <Field label="Baseline SR / kematian / panen">{lead.pond_specs.baseline_production}</Field>
                  )}
                </dl>
              ) : (
                <p className="text-xs text-slate-500">
                  Belum diisi. Lengkapi komoditas, listrik, sinyal, serta baseline energi/panen sebagai acuan cek teknis &amp; pemastian manfaat.
                </p>
              )}
            </CollapsibleCard>
          )}
        </>
      )}
    </>
  );
}

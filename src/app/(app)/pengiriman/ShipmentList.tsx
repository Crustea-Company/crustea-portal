"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Highlight from "@/components/Highlight";
import PicGroupCard from "@/components/PicGroupCard";
import { formatDate, formatNumber } from "@/lib/format";
import { groupItemsByPic } from "@/lib/group-by-pic";
import {
  CONDITION_LABEL,
  SHIPMENT_SORTS,
  SHIPMENT_STAGE_LABEL,
  SHIPMENT_STAGE_STYLE,
  itemsLabel,
  paidByText,
  sortShipments,
  type Shipment,
  type ShipmentSort,
} from "@/lib/shipments";

const rp = (n: number) => `Rp${formatNumber(n)}`;
const COLS =
  "sm:grid-cols-[56px_minmax(0,1.4fr)_minmax(0,1.1fr)_100px_128px_16px]";

// Daftar pengiriman yang rapat; klik baris untuk melihat tanggal, PIC, pengirim & penerima, ekspedisi, dan bukti.
export default function ShipmentList({
  list,
  terms,
  initialSort,
}: {
  list: Shipment[];
  terms: string[];
  initialSort: ShipmentSort;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<ShipmentSort>(initialSort);
  const [viewMode, setViewMode] = useState<"list" | "pic">("list");
  const rows = useMemo(() => sortShipments(list, sort), [list, sort]);
  const groupedByPic = useMemo(
    () =>
      viewMode === "pic"
        ? groupItemsByPic(rows, {
            getPic: (s) => ({
              key: s.requester?.full_name ?? null,
              name: s.requester?.full_name ?? null,
            }),
            unassignedLabel: "Belum ada PIC",
          })
        : [],
    [viewMode, rows],
  );

  // Urutan disimpan di alamat halaman (?urut=) agar tetap sama saat dimuat ulang atau dibagikan.
  function changeSort(next: ShipmentSort) {
    setSort(next);
    const url = new URL(window.location.href);
    if (next === "terbaru") url.searchParams.delete("urut");
    else url.searchParams.set("urut", next);
    window.history.replaceState(null, "", url);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-slate-500">{list.length} pengiriman</span>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              className={`rounded-md px-2.5 py-1 font-semibold ${
                viewMode === "list" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              Daftar
            </button>
            <button
              type="button"
              onClick={() => setViewMode("pic")}
              aria-pressed={viewMode === "pic"}
              className={`rounded-md px-2.5 py-1 font-semibold ${
                viewMode === "pic" ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              Per PIC
            </button>
          </div>
          <label className="flex items-center gap-2 text-slate-600">
            Urutkan
            <select
              value={sort}
              onChange={(e) => changeSort(e.target.value as ShipmentSort)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-brand-600"
            >
              {(Object.keys(SHIPMENT_SORTS) as ShipmentSort[]).map((k) => (
                <option key={k} value={k}>
                  {SHIPMENT_SORTS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {viewMode === "pic" ? (
        <div className="anim-page-in flex flex-col gap-3">
          {groupedByPic.map((g) => {
            const totalCost = g.items.reduce((sum, s) => sum + (s.total_cost ?? 0), 0);
            return (
              <PicGroupCard
                key={g.key}
                name={g.name}
                unassigned={g.isUnassigned}
                countLabel={`${formatNumber(g.items.length)} pengiriman`}
                metric={totalCost > 0 ? rp(totalCost) : undefined}
                metricSub={totalCost > 0 ? "total ongkir" : undefined}
              >
                <ul className="divide-y divide-slate-100">
                  {g.items.map((s) => {
                    const isOpen = open === s.id;
                    const date = s.received_on
                      ? formatDate(s.received_on)
                      : s.ship_date
                        ? `kirim ${formatDate(s.ship_date)}`
                        : "";
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => setOpen(isOpen ? null : s.id)}
                          aria-expanded={isOpen}
                          className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left text-sm hover:bg-slate-50 ${COLS} ${isOpen ? "bg-slate-50" : ""}`}
                        >
                          <span className="hidden font-mono text-xs font-semibold text-slate-500 sm:block">
                            <Highlight text={s.number} terms={terms} />
                          </span>
                          <span className="min-w-0 leading-tight">
                            <span className="block truncate font-medium text-slate-900">
                              <span className="font-mono text-xs text-slate-500 sm:hidden">
                                {s.number} ·{" "}
                              </span>
                              <Highlight text={itemsLabel(s.items) || "-"} terms={terms} />
                            </span>
                            <span className="block truncate text-xs text-slate-500">
                              <Highlight text={s.purpose} terms={terms} />
                              {s.lead ? ` · ${s.lead.number}` : ""}
                            </span>
                          </span>
                          <span
                            className={`justify-self-end rounded-full px-2 py-0.5 text-center text-xs font-semibold sm:order-5 sm:justify-self-center ${SHIPMENT_STAGE_STYLE[s.stage]}`}
                          >
                            {SHIPMENT_STAGE_LABEL[s.stage]}
                          </span>
                          <span className="min-w-0 truncate text-xs text-slate-500 sm:order-3">
                            <Highlight
                              text={`${s.sender_location ?? s.sender_name ?? "?"} → ${s.receiver_location ?? s.receiver_name ?? "?"}`}
                              terms={terms}
                            />
                            {date ? ` · ${date}` : ""}
                          </span>
                          <span className="justify-self-end text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
                            {s.total_cost ? rp(s.total_cost) : "–"}
                          </span>
                          <span aria-hidden="true" className="hidden text-xs text-slate-400 sm:order-6 sm:block">
                            {isOpen ? "▴" : "▾"}
                          </span>
                        </button>
                        {isOpen && <Detail s={s} />}
                      </li>
                    );
                  })}
                </ul>
              </PicGroupCard>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div
            className={`hidden gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 sm:grid ${COLS}`}
          >
            <span>No</span>
            <span>Alat · keperluan</span>
            <span>Rute</span>
            <span className="text-right">Ongkir</span>
            <span className="text-center">Tahap</span>
            <span />
          </div>
          <ul className="divide-y divide-slate-100">
            {rows.map((s) => {
              const isOpen = open === s.id;
              const date = s.received_on
                ? formatDate(s.received_on)
                : s.ship_date
                  ? `kirim ${formatDate(s.ship_date)}`
                  : "";
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : s.id)}
                    aria-expanded={isOpen}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 text-left text-sm hover:bg-slate-50 ${COLS} ${isOpen ? "bg-slate-50" : ""}`}
                  >
                    <span className="hidden font-mono text-xs font-semibold text-slate-500 sm:block">
                      <Highlight text={s.number} terms={terms} />
                    </span>
                    <span className="min-w-0 leading-tight">
                      <span className="block truncate font-medium text-slate-900">
                        <span className="font-mono text-xs text-slate-500 sm:hidden">
                          {s.number} ·{" "}
                        </span>
                        <Highlight
                          text={itemsLabel(s.items) || "-"}
                          terms={terms}
                        />
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        <Highlight text={s.purpose} terms={terms} />
                        {s.lead ? ` · ${s.lead.number}` : ""}
                      </span>
                    </span>
                    <span
                      className={`justify-self-end rounded-full px-2 py-0.5 text-center text-xs font-semibold sm:order-5 sm:justify-self-center ${SHIPMENT_STAGE_STYLE[s.stage]}`}
                    >
                      {SHIPMENT_STAGE_LABEL[s.stage]}
                    </span>
                    <span className="min-w-0 truncate text-xs text-slate-500 sm:order-3">
                      <Highlight
                        text={`${s.sender_location ?? s.sender_name ?? "?"} → ${s.receiver_location ?? s.receiver_name ?? "?"}`}
                        terms={terms}
                      />
                      {date ? ` · ${date}` : ""}
                    </span>
                    <span className="justify-self-end text-xs tabular-nums text-slate-500 sm:order-4 sm:text-sm sm:font-semibold sm:text-slate-900">
                      {s.total_cost ? rp(s.total_cost) : "–"}
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden text-xs text-slate-400 sm:order-6 sm:block"
                    >
                      {isOpen ? "▴" : "▾"}
                    </span>
                  </button>
                  {isOpen && <Detail s={s} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function Detail({ s }: { s: Shipment }) {
  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Field label="Tanggal kirim">{formatDate(s.ship_date)}</Field>
        <Field label="Tanggal terima">
          {s.received_on
            ? `${formatDate(s.received_on)}${s.received_time ? ` ${s.received_time.slice(0, 5)}` : ""}`
            : "-"}
        </Field>
        <Field label="PIC (diminta oleh)">
          {s.requester?.full_name ?? "-"}
        </Field>
        <Field label="Kondisi">
          {s.condition ? CONDITION_LABEL[s.condition] : "-"}
        </Field>
        <Field label="Ekspedisi">{s.courier ?? "-"}</Field>
        <Field label="No. resi">{s.tracking_no ?? "-"}</Field>
        <Field label="Berat">
          {s.weight ? `${formatNumber(s.weight)} ${s.weight_unit}` : "-"}
        </Field>
        <Field label="Dibayar">
          {paidByText(s.paid_by, s.payer_name)}
        </Field>
      </dl>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Party
          title="Pengirim"
          name={s.sender_name}
          phone={s.sender_phone}
          location={s.sender_location}
          address={s.sender_address}
        />
        <Party
          title="Penerima"
          name={s.receiver_name}
          phone={s.receiver_phone}
          location={s.receiver_location}
          address={s.receiver_address}
        />
      </div>
      {s.notes && (
        <p className="whitespace-pre-line text-xs text-slate-600">{s.notes}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {s.nota_url && <ExtLink href={s.nota_url}>Nota</ExtLink>}
        {s.handover_url && (
          <ExtLink href={s.handover_url}>Bukti serah terima</ExtLink>
        )}
        <Link
          href={`/pengiriman/${s.id}`}
          className="font-medium text-brand-700 hover:underline sm:ml-auto"
        >
          Buka detail & riwayat →
        </Link>
      </div>
    </div>
  );
}

function Party(p: {
  title: string;
  name: string | null;
  phone: string | null;
  location: string | null;
  address: string | null;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-2.5">
      <p className="text-xs font-medium text-slate-500">{p.title}</p>
      <p className="font-medium text-slate-900">
        {p.name ?? "-"}
        {p.phone ? (
          <span className="font-normal text-slate-600"> · {p.phone}</span>
        ) : null}
      </p>
      {p.location && <p className="text-slate-700">{p.location}</p>}
      {p.address && p.address !== p.location && (
        <p className="text-xs text-slate-500">{p.address}</p>
      )}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="truncate text-slate-900">{children}</dd>
    </div>
  );
}

function ExtLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return /^https?:\/\//i.test(href) ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-brand-700 hover:underline"
    >
      {children}
    </a>
  ) : null;
}

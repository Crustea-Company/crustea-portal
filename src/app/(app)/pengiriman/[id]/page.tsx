import type { Metadata } from "next";
import CustomerLink, { loadCustomerOf } from "@/components/CustomerLink";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, formatNumber, todayJakarta } from "@/lib/format";
import {
  CONDITION_LABEL,
  SHIPMENT_COLUMNS,
  SHIPMENT_STAGES,
  SHIPMENT_STAGE_LABEL,
  SHIPMENT_STAGE_STYLE,
  canApproveShipping,
  canManageShipments,
  paidByText,
  shipmentSlaStatus,
  toShipment,
  type ShipmentStage,
} from "@/lib/shipments";
import StagePanel from "./StagePanel";
import ShipmentAttachmentsEditor from "./ShipmentAttachmentsEditor";
import CollapsibleCard from "@/components/CollapsibleCard";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import { loadModuleAttachments } from "@/lib/module-attachments-server";
import { canClaimShipment } from "@/lib/shipment-claim";
import { ASSET_STATUS_LABEL, type AssetStatus } from "@/lib/sales";
import { STATUS_LABEL, type RequestStatus } from "@/lib/requests";

export const metadata: Metadata = { title: "Pengiriman - Crustea Portal" };

type Event = {
  id: number;
  action: "create" | "edit" | "stage" | "note";
  from_stage: ShipmentStage | null;
  to_stage: ShipmentStage | null;
  note: string | null;
  created_at: string;
  actor: { full_name: string } | null;
};

const rp = (n: number) => `Rp${formatNumber(n)}`;
const STEP_LABEL: Record<string, string> = {
  requested: "Diminta",
  approved: "Ongkir disetujui",
  booked: "Booking",
  in_transit: "Perjalanan",
  received: "Diterima",
  done: "Nota lengkap",
};

export default async function PengirimanDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();
  const [res, eventRes, assetRes, stockRes, overviewRes, claimRes, txRes, customer, shipmentAttachments] = await Promise.all([
    supabase.from("shipments").select(SHIPMENT_COLUMNS).eq("id", id).maybeSingle(),
    supabase
      .from("shipment_events")
      .select("id, action, from_stage, to_stage, note, created_at, actor:employees!shipment_events_actor_fkey(full_name)")
      .eq("shipment_id", id)
      .order("created_at"),
    supabase.from("shipment_items").select("asset:assets(id, code, name, status)").eq("shipment_id", id).not("asset_id", "is", null),
    // Barang stok (migrasi 037; kosong bila belum dijalankan).
    supabase.from("shipment_items").select("stock:stock_items(id, code, name, unit)").eq("shipment_id", id).not("stock_item_id", "is", null),
    supabase.rpc("stock_overview"),
    // Reimburse ongkir & baris jurnal proyek kiriman ini (audit I-3, migrasi 082). Reimburse terlihat sesuai hak
    // pengajuan (pemohon, F&A, CEO); kosong bila migrasi belum dijalankan.
    supabase.from("requests").select("id, number, status").eq("shipment_id", id).order("created_at"),
    supabase.from("project_transactions").select("tx_date, status").eq("shipment_id", id).maybeSingle(),
    loadCustomerOf(supabase, "shipments", id),
    loadModuleAttachments(supabase, { module: "shipment", recordIds: [id] }),
  ]);
  const claims = (claimRes.data ?? []) as { id: string; number: string | null; status: RequestStatus }[];
  const journal = (txRes.data ?? null) as { tx_date: string; status: "paid" | "unpaid" } | null;
  const onHandByStockId = new Map(
    ((overviewRes.data ?? []) as { item_id: string; on_hand: number }[]).map((o) => [o.item_id, Number(o.on_hand)]),
  );
  const stockById = new Map(
    ((stockRes.data ?? []) as unknown as { stock: { id: string; code: string; name: string; unit: string } | null }[])
      .flatMap((r) => (r.stock ? [[r.stock.id, r.stock] as const] : [])),
  );
  if (!res.data) notFound();
  const s = toShipment(res.data as Record<string, unknown>);
  const events = (eventRes.data ?? []) as unknown as Event[];
  const assetById = new Map(
    ((assetRes.data ?? []) as unknown as { asset: { id: string; code: string | null; name: string; status: AssetStatus } | null }[])
      .flatMap((r) => (r.asset ? [[r.asset.id, r.asset] as const] : [])),
  );
  const rights = {
    finance: canApproveShipping(me),
    own: s.requested_by === me.id || canManageShipments(me),
    manage: canManageShipments(me),
  };
  const editable = rights.own && !["done", "cancelled"].includes(s.stage);
  const reached = SHIPMENT_STAGES.indexOf(s.stage as (typeof SHIPMENT_STAGES)[number]);
  const chosen = s.chosen_option !== null ? s.options[s.chosen_option] : undefined;
  const showPanel =
    s.stage !== "done" && s.stage !== "cancelled" && (rights.own || rights.finance);
  const bookingSla = shipmentSlaStatus(s.stage, s.stage_since);
  const handoverAttachments = shipmentAttachments.filter((a) => a.purpose === "handover");
  const notaAttachments = rights.manage ? shipmentAttachments.filter((a) => a.purpose === "nota") : [];
  const totalAttachmentCount =
    handoverAttachments.length +
    notaAttachments.length +
    (s.handover_url && handoverAttachments.length === 0 ? 1 : 0) +
    (rights.manage && s.nota_url && notaAttachments.length === 0 ? 1 : 0);
  const canEditPostAttachments =
    (s.stage === "received" && rights.own) || (s.stage === "done" && (rights.own || rights.manage));

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <Link href="/pengiriman" className="text-sm font-medium text-brand-700 hover:underline">
        ← Pengiriman alat
      </Link>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-sm font-semibold text-slate-500">{s.number}</p>
            <h1 className="text-xl font-bold text-slate-900">{s.purpose}</h1>
            <CustomerLink customer={customer} />
            <p className="text-sm text-slate-600">
              {s.items.map((it, i) => (
                <span key={i}>
                  {i > 0 && " · "}
                  {it.name}
                  {it.qty ? ` ×${formatNumber(it.qty)}` : ""}
                  {it.unit && it.qty ? ` ${it.unit}` : ""}
                  {it.asset_id && assetById.get(it.asset_id) && (
                    <Link href={`/aset/${it.asset_id}`} className="ml-1 text-xs text-brand-700 hover:underline">
                      ({assetById.get(it.asset_id)!.code ?? "aset"} · {ASSET_STATUS_LABEL[assetById.get(it.asset_id)!.status]})
                    </Link>
                  )}
                  {it.stock_item_id && stockById.get(it.stock_item_id) && (
                    <Link href="/stok" className="ml-1 text-xs text-brand-700 hover:underline">
                      (stok {stockById.get(it.stock_item_id)!.code}: sisa{" "}
                      {formatNumber(onHandByStockId.get(it.stock_item_id) ?? 0)}{" "}
                      {stockById.get(it.stock_item_id)!.unit}
                      {it.stock_move_id
                        ? ", sudah dipotong"
                        : it.deduct_stock || s.lead_id
                          ? ", dipotong saat berangkat"
                          : ""})
                    </Link>
                  )}
                </span>
              ))}
              {s.weight ? ` · ${formatNumber(s.weight)} ${s.weight_unit}` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${SHIPMENT_STAGE_STYLE[s.stage]}`}>
              {SHIPMENT_STAGE_LABEL[s.stage]}
            </span>
            {bookingSla && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  bookingSla.overdue ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"
                }`}
              >
                {bookingSla.label}
              </span>
            )}
          </div>
        </div>

        {s.stage !== "cancelled" && (
          <ol className="grid grid-cols-3 gap-1 text-center text-xs sm:grid-cols-6">
            {SHIPMENT_STAGES.map((st, i) => (
              <li
                key={st}
                className={`rounded-lg px-1 py-1.5 ${
                  i < reached || s.stage === "done"
                    ? "bg-brand-100 text-brand-800"
                    : i === reached
                      ? "bg-brand-700 font-semibold text-white"
                      : "bg-slate-100 text-slate-500"
                }`}
              >
                {STEP_LABEL[st]}
              </li>
            ))}
          </ol>
        )}
      </div>

      <CollapsibleCard
        title="Detail pengiriman"
        bodyClassName="flex flex-col gap-3"
        actions={
          totalAttachmentCount > 0 ? (
            <Link
              href={`/pengiriman/${s.id}/lampiran`}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-slate-100"
            >
              📁 Galeri lampiran ({totalAttachmentCount})
            </Link>
          ) : undefined
        }
      >

        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <Party title="Pengirim / titik jemput" name={s.sender_name} phone={s.sender_phone} location={s.sender_location} address={s.sender_address} />
          <Party title="Penerima" name={s.receiver_name} phone={s.receiver_phone} location={s.receiver_location} address={s.receiver_address} />
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          <Field label="Ekspedisi">{s.courier ?? (chosen ? `${chosen.courier} ${chosen.service}` : "-")}</Field>
          <Field label="No. resi">{s.tracking_no ?? "-"}</Field>
          <Field label="Ongkir">{s.total_cost ? rp(s.total_cost) : "-"}{s.extra_cost ? ` (termasuk tambahan ${rp(s.extra_cost)})` : ""}</Field>
          <Field label="Tanggal kirim">{formatDate(s.ship_date)}</Field>
          <Field label="Diterima">
            {s.received_on ? `${formatDate(s.received_on)}${s.received_time ? ` ${s.received_time.slice(0, 5)}` : ""}` : "-"}
          </Field>
          <Field label="Kondisi">{s.condition ? CONDITION_LABEL[s.condition] : "-"}</Field>
          <Field label="Dibayar">
            {paidByText(s.paid_by, s.payer_name)}
          </Field>
          {(s.paid_by === "employee" || claims.length > 0) && (
            <Field label="Reimburse ongkir">
              {claims.map((c) => (
                <Link key={c.id} href={`/pengajuan/${c.id}`} className="mr-2 text-brand-700 hover:underline">
                  {c.number ?? "Draf"} ({STATUS_LABEL[c.status] ?? c.status})
                </Link>
              ))}
              {canClaimShipment(s) && !claims.some((c) => c.status !== "rejected") && (
                <Link
                  href={`/pengajuan/reimburse/baru?kiriman=${s.id}`}
                  className="inline-block rounded-lg bg-brand-700 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  Ajukan reimburse ongkir
                </Link>
              )}
              {!canClaimShipment(s) && claims.length === 0 && "-"}
            </Field>
          )}
          {s.project && (s.total_cost ?? 0) > 0 && s.paid_by !== "customer" && (
            <Field label="Jurnal proyek">
              {journal ? (
                <Link href={`/projects/dashboard?proyek=${s.project_id}&bagian=jurnal`} className="text-brand-700 hover:underline">
                  Tercatat {formatDate(journal.tx_date)} ({journal.status === "paid" ? "Lunas" : "Belum lunas"})
                </Link>
              ) : s.stage === "done" ? (
                "-"
              ) : (
                <span className="text-slate-500">Ongkir masuk jurnal saat Selesai</span>
              )}
            </Field>
          )}
          <Field label="Nota ongkir">
            {rights.manage ? (
              <ModuleAttachmentList
                attachments={notaAttachments}
                legacyUrl={s.nota_url}
                legacyLabel="Buka nota"
                folderHref={`/pengiriman/${s.id}/lampiran?bagian=nota`}
                compact
              />
            ) : s.nota_url ? (
              <span className="text-xs text-slate-500">Tersimpan (khusus pengelola pengiriman)</span>
            ) : (
              "-"
            )}
          </Field>
          <Field label="Serah terima">
            <ModuleAttachmentList
              attachments={handoverAttachments}
              legacyUrl={s.handover_url}
              legacyLabel="Buka bukti"
              folderHref={`/pengiriman/${s.id}/lampiran?bagian=handover`}
              compact
            />
          </Field>
          {s.lead && (
            <Field label="Lead">
              <Link href={`/penjualan/${s.lead_id}`} className="text-brand-700 hover:underline">
                {s.lead.number} · {s.lead.customer}
              </Link>
            </Field>
          )}
          {s.project && (
            <Field label="Proyek">
              <Link href={`/projects/${s.project_id}`} className="text-brand-700 hover:underline">
                {s.project.number} · {s.project.name}
              </Link>
            </Field>
          )}
          <Field label="Diminta oleh">{s.requester?.full_name ?? "-"}</Field>
        </dl>

        {s.options.length > 0 && (
          <div className="text-sm">
            <p className="text-xs font-medium text-slate-500">Opsi ongkir</p>
            <ul className="mt-1 flex flex-col gap-1">
              {s.options.map((o, i) => (
                <li key={i} className={i === s.chosen_option ? "font-semibold text-brand-800" : "text-slate-700"}>
                  {o.courier} {o.service} · {rp(Number(o.price) || 0)}
                  {o.eta ? ` · ${o.eta} hari` : ""}
                  {i === s.chosen_option ? " (disetujui)" : ""}
                  {o.note ? <span className="block text-xs font-normal text-slate-500">{o.note}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {s.notes && <p className="whitespace-pre-line text-sm text-slate-600">{s.notes}</p>}
        {editable && (
          <Link href={`/pengiriman/${s.id}/ubah`} className="self-start text-sm font-medium text-brand-700 hover:underline">
            Ubah data pengiriman
          </Link>
        )}
        {canEditPostAttachments && (
          <ShipmentAttachmentsEditor
            shipmentId={s.id}
            employeeId={me.id}
            canEditHandover={rights.own}
            canEditNota={rights.manage && s.stage === "done"}
            handoverAttachments={handoverAttachments}
            notaAttachments={notaAttachments}
            legacyHandoverUrl={s.handover_url}
            legacyNotaUrl={rights.manage ? s.nota_url : null}
          />
        )}
      </CollapsibleCard>

      {showPanel && (
        <StagePanel
          s={s}
          rights={rights}
          today={today}
          employeeId={me.id}
          handoverAttachments={handoverAttachments}
          notaAttachments={notaAttachments}
        />
      )}

      <CollapsibleCard title="Riwayat" bodyClassName="flex flex-col gap-2">
        <ul className="flex flex-col divide-y divide-slate-100">
          {events.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 py-2 text-sm">
              <p className="text-xs text-slate-500">
                {formatDateTime(e.created_at)}
                {e.actor ? ` · ${e.actor.full_name}` : ""}
              </p>
              <p className="text-slate-800">
                {e.action === "create"
                  ? "Permintaan dibuat"
                  : e.action === "stage" && e.to_stage
                    ? `${e.from_stage ? `${SHIPMENT_STAGE_LABEL[e.from_stage]} → ` : ""}${SHIPMENT_STAGE_LABEL[e.to_stage]}`
                    : "Catatan"}
              </p>
              {e.note && <p className="whitespace-pre-line text-slate-600">{e.note}</p>}
            </li>
          ))}
        </ul>
      </CollapsibleCard>
    </main>
  );
}

function Party(p: { title: string; name: string | null; phone: string | null; location: string | null; address: string | null }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <p className="text-xs font-medium text-slate-500">{p.title}</p>
      <p className="font-semibold text-slate-900">{p.name ?? "-"}</p>
      {p.phone && <p className="text-slate-600">{p.phone}</p>}
      {p.location && <p className="text-slate-700">{p.location}</p>}
      {p.address && p.address !== p.location && <p className="text-xs text-slate-500">{p.address}</p>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="break-words text-slate-900">{children}</dd>
    </div>
  );
}

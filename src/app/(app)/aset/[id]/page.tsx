import type { Metadata } from "next";
import CustomerLink, { loadCustomerOf } from "@/components/CustomerLink";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, formatNumber, todayJakarta } from "@/lib/format";
import { canApproveAsCeo, isFaHead } from "@/lib/requests";
import {
  ASSET_CATEGORIES,
  ASSET_STATUS_LABEL,
  ASSET_STATUS_STYLE,
  LEAD_STAGES,
  WON_RANK,
  bookValue,
  canManageAssets,
  canPlaceAssets,
  canRegisterAssets,
  daysSince,
  toAsset,
  uniqueProducts,
  type AssetEvent,
} from "@/lib/sales";
import {
  CONNECTION_TYPES,
  DATA_PLAN_PAYERS,
  OWNERSHIP_TYPES,
  dataPlanAlertOf,
  hasAssetIotInfo,
  hasAssetWarrantyInfo,
  warrantyAlertOf,
  type AssetComponentSwap,
} from "@/lib/asset-iot";
import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/after-sales";
import {
  CONDITION_LABEL,
  OPEN_SHIPMENT_STAGES,
  SHIPMENT_STAGE_LABEL,
  SHIPMENT_STAGE_STYLE,
  isShippableAssetStatus,
  latestAssetShipment,
  type Condition,
  type ShipmentStage,
} from "@/lib/shipments";
import { AssetComponentSwapSection, AssetDocumentsEditor, AssetLogForm, AssetPanel, EditAsset } from "./AssetPanel";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";

export const metadata: Metadata = { title: "Detail Aset - Crustea Portal" };

const rp = (n: number) => `Rp${formatNumber(n)}`;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-sm text-slate-900">{children}</dd>
    </div>
  );
}

const ACTION_LABEL: Record<AssetEvent["action"], string> = {
  create: "Mencatat serah terima aset",
  status: "Mengubah status",
  maintenance: "Pemeliharaan",
  opname: "Stock opname",
  note: "Memberi catatan",
};

export default async function AsetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();
  // Semua query bersamaan (audit S-19; dulu pilihan lead & lead penempatan dimuat berurutan setelah aset).
  // Pilihan lead hanya dipakai TechOps saat aset Terdaftar/Rusak; disaring setelah status aset diketahui.
  const [
    assetRes,
    eventRes,
    leadOptionsRes,
    peopleRes,
    productsRes,
    shipmentRes,
    customer,
    assetAttachments,
    swapsRes,
    ticketsRes,
  ] = await Promise.all([
    // lead = lokasi klien tempat aset ditempatkan (ikut dalam query aset, tanpa query terpisah).
    supabase.from("assets").select("*, lead:sales_leads(number, customer)").eq("id", id).maybeSingle(),
    supabase
      .from("asset_events")
      .select("id, action, from_status, to_status, note, done_on, created_at, actor:employees!asset_events_actor_fkey(full_name)")
      .eq("asset_id", id)
      .order("created_at"),
    // Penjualan yang sudah closing, untuk pilihan penempatan di lokasi klien (TechOps / BDS / Admin).
    canPlaceAssets(me)
      ? supabase
          .from("sales_leads")
          .select("id, number, customer")
          .in("stage", LEAD_STAGES.slice(WON_RANK))
          .order("created_at", { ascending: false })
          .limit(100)
      : null,
    // Pilihan pemegang karyawan (hanya untuk yang boleh mengubah aset).
    canManageAssets(me)
      ? supabase.from("employees").select("id, full_name").eq("is_active", true).order("full_name")
      : null,
    // Daftar produk / model dari master /produk.
    supabase.from("products").select("code, name, valid_from").order("valid_from"),
    // Riwayat pengiriman yang membawa aset ini.
    supabase
      .from("shipment_items")
      .select(
        "id, shipment:shipments(id, number, purpose, stage, ship_date, received_on, receiver_name, receiver_location, condition, created_at)",
      )
      .eq("asset_id", id)
      .order("id", { ascending: false }),
    loadCustomerOf(supabase, "assets", id),
    loadModuleAttachments(supabase, { module: "asset", recordIds: [id] }),
    supabase
      .from("asset_component_swaps")
      .select("id, asset_id, swapped_on, component_name, old_serial, new_serial, vendor_name, ticket_id, note, created_at, ticket:after_sales_tickets(id, number)")
      .eq("asset_id", id)
      .order("swapped_on", { ascending: false })
      .order("id", { ascending: false }),
    supabase
      .from("after_sales_tickets")
      .select("id, number, title, priority, status, opened_at")
      .eq("asset_id", id)
      .order("opened_at", { ascending: false })
      .limit(50),
  ]);
  const people = (peopleRes?.data ?? []) as { id: string; full_name: string }[];
  const products = uniqueProducts((productsRes.data ?? []) as { code: string; name: string }[]);
  if (!assetRes.data) notFound();
  const { lead: placed, ...assetRow } = assetRes.data as Record<string, unknown> & {
    lead: { number: string; customer: string } | null;
  };
  const asset = toAsset(assetRow);
  const events = (eventRes.data ?? []) as unknown as AssetEvent[];
  type AssetShipment = {
    id: string;
    number: string;
    purpose: string;
    stage: ShipmentStage;
    ship_date: string | null;
    received_on: string | null;
    receiver_name: string | null;
    receiver_location: string | null;
    condition: Condition | null;
    created_at: string;
  };
  const seenShipments = new Set<string>();
  const assetShipments: AssetShipment[] = [];
  for (const r of (shipmentRes.data ?? []) as unknown as { shipment: AssetShipment | null }[]) {
    if (!r.shipment || seenShipments.has(r.shipment.id)) continue;
    seenShipments.add(r.shipment.id);
    assetShipments.push(r.shipment);
  }
  const activeShipment =
    assetShipments.find((s) => (OPEN_SHIPMENT_STAGES as readonly string[]).includes(s.stage)) ?? null;
  const lastShipment = latestAssetShipment(assetShipments);
  const approvals = assetRes.data as unknown as { disposal_ceo_by?: string | null; disposal_fa_by?: string | null };
  const manage = canManageAssets(me);
  const book = bookValue(asset, today);
  const planAlert = dataPlanAlertOf(asset.data_plan_expires_on, today);
  const wAlert = warrantyAlertOf(asset.warranty_expires_on, today);
  const showIotCard = hasAssetIotInfo(asset) || asset.category === "ebii" || asset.category === "smart_energy";
  const swapMigrationReady = !(swapsRes.error && swapsRes.error.code === "42P01");
  const unwrap = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null));
  const swaps: AssetComponentSwap[] = !swapsRes.error
    ? ((swapsRes.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
        ...(r as unknown as AssetComponentSwap),
        ticket: unwrap<{ id: string; number: string }>(r.ticket),
      }))
    : [];
  const assetTickets = !ticketsRes.error
    ? ((ticketsRes.data ?? []) as {
        id: string;
        number: string;
        title: string;
        priority: TicketPriority;
        status: TicketStatus;
        opened_at: string;
      }[])
    : [];

  const leads: { id: string; label: string }[] =
    leadOptionsRes && (asset.status === "registered" || asset.status === "damaged")
      ? ((leadOptionsRes.data ?? []) as { id: string; number: string; customer: string }[]).map((l) => ({
          id: l.id,
          label: `${l.number} · ${l.customer}`,
        }))
      : [];
  const placedLead: string | null = asset.lead_id && placed ? `${placed.number} · ${placed.customer}` : null;
  // Admin boleh mengisi kedua persetujuan; CEO/Head F&A hanya bagiannya sendiri.
  const approver = canApproveAsCeo(me) || isFaHead(me);
  const myApprovalDone =
    me.app_role === "admin"
      ? false
      : me.app_role === "ceo"
        ? Boolean(approvals.disposal_ceo_by)
        : Boolean(approvals.disposal_fa_by);
  const generalAttachments = assetAttachments.filter((a) => a.purpose === "proof");
  const eventAttByPurpose = new Map<string, ModuleAttachmentRow[]>();
  for (const a of assetAttachments) {
    if (a.purpose === "proof") continue;
    const bucket = eventAttByPurpose.get(a.purpose);
    if (bucket) bucket.push(a);
    else eventAttByPurpose.set(a.purpose, [a]);
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span className="font-mono font-semibold text-slate-700">{asset.code ?? "Belum ada kode"}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ASSET_STATUS_STYLE[asset.status]}`}>{ASSET_STATUS_LABEL[asset.status]}</span>
          <span>· {ASSET_CATEGORIES[asset.category]}</span>
          {asset.product_code && (
            <span>· {products.find((p) => p.code === asset.product_code)?.name ?? asset.product_code}</span>
          )}
          <span>· {daysSince(asset.status_since)} hari di status ini</span>
        </div>
        <h1 className="text-xl font-bold text-slate-900">{asset.name}</h1>
        <CustomerLink customer={customer} label="Di pelanggan" />
        {asset.status === "received" && (
          <p className="text-sm text-orange-800">Menunggu registrasi Finance (maks. 5 hari kerja setelah BAST).</p>
        )}
      </div>

      {activeShipment && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-950">
          Aset ini sedang dalam pengiriman aktif{" "}
          <Link href={`/pengiriman/${activeShipment.id}`} className="font-mono font-semibold text-indigo-800 underline">
            {activeShipment.number}
          </Link>{" "}
          ({SHIPMENT_STAGE_LABEL[activeShipment.stage]}
          {activeShipment.receiver_location ? ` → ${activeShipment.receiver_location}` : ""}).
        </div>
      )}

      {asset.status === "disposal_proposed" && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
          Usulan penghapusan · CEO: {asset.disposal_ceo_at ? `disetujui ${formatDate(asset.disposal_ceo_at.slice(0, 10))}` : "belum"} · Head
          F&A: {asset.disposal_fa_at ? `disetujui ${formatDate(asset.disposal_fa_at.slice(0, 10))}` : "belum"}
        </div>
      )}

      {wAlert.needsAction && asset.status !== "disposed" && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-sm ${
            wAlert.level === "expired"
              ? "border border-red-200 bg-red-50 text-red-900"
              : "border border-amber-300 bg-amber-50 text-amber-950"
          }`}
        >
          <p className="font-semibold">🛡️ {wAlert.label}</p>
          <p className="mt-0.5 text-xs">
            Masa garansi perangkat berakhir {formatDate(asset.warranty_expires_on)}
            {asset.vendor_name ? ` · Vendor pemasang: ${asset.vendor_name}` : ""}. Cek apakah perbaikan berikutnya masuk garansi atau penawaran servis berbayar.
          </p>
        </div>
      )}

      {planAlert.needsAction && asset.status !== "disposed" && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-sm ${
            planAlert.level === "expired"
              ? "border border-red-200 bg-red-50 text-red-900"
              : "border border-amber-300 bg-amber-50 text-amber-950"
          }`}
        >
          <p className="font-semibold">📡 {planAlert.label}</p>
          <p className="mt-0.5 text-xs">
            Masa aktif paket data berakhir {formatDate(asset.data_plan_expires_on)}
            {asset.data_plan_payer ? ` · ${DATA_PLAN_PAYERS[asset.data_plan_payer]}` : ""}. Segera perpanjang sebelum perangkat offline.
          </p>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {asset.product_code && (
            <Field label="Produk / Model">
              <Link href="/produk" className="text-brand-700 hover:underline">
                {products.find((p) => p.code === asset.product_code)?.name ?? asset.product_code}
              </Link>
            </Field>
          )}
          <Field label="Tanggal serah terima (BAST)">{formatDate(asset.received_on)}</Field>
          <Field label="Tanggal registrasi">{formatDate(asset.registered_on)}</Field>
          <Field label="Lokasi">{asset.location || "-"}</Field>
          <Field label="Penerima / penanggung jawab">
            {asset.holder_id ? (
              <Link href={`/tanggung-jawab?orang=${asset.holder_id}`} className="text-brand-700 hover:underline">
                {asset.holder}
              </Link>
            ) : (
              asset.holder || "-"
            )}
          </Field>
          <Field label="Nilai perolehan">{asset.value !== null ? rp(asset.value) : "-"}</Field>
          <Field label="Nilai buku (garis lurus)">
            {book !== null ? `${rp(book)} · umur manfaat ${formatNumber(asset.useful_life_months ?? 0)} bulan` : "Isi nilai & umur manfaat"}
          </Field>
          <Field label="Referensi (PO / GRN / BAST)">
            {asset.reference && /^https?:\/\//i.test(asset.reference) ? (
              <a href={asset.reference} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
                {asset.reference}
              </a>
            ) : asset.request_id ? (
              <Link href={`/pengajuan/${asset.request_id}`} className="text-brand-700 hover:underline">
                {asset.reference || "Lihat pengadaan"}
              </Link>
            ) : (
              asset.reference || "-"
            )}
          </Field>
          {placedLead && asset.lead_id && (
            <Field label="Penjualan terkait">
              <Link href={`/penjualan/${asset.lead_id}`} className="text-brand-700 hover:underline">
                {placedLead}
              </Link>
            </Field>
          )}
          {lastShipment && (
            <Field label="Pengiriman terakhir">
              <Link href={`/pengiriman/${lastShipment.id}`} className="font-mono font-semibold text-brand-700 hover:underline">
                {lastShipment.number}
              </Link>
              {" · "}
              {lastShipment.received_on
                ? `Diterima ${formatDate(lastShipment.received_on)}`
                : lastShipment.ship_date
                  ? `${SHIPMENT_STAGE_LABEL[lastShipment.stage]} · kirim ${formatDate(lastShipment.ship_date)}`
                  : SHIPMENT_STAGE_LABEL[lastShipment.stage]}
              {lastShipment.receiver_location ? ` · ${lastShipment.receiver_location}` : ""}
              {lastShipment.condition ? ` (${CONDITION_LABEL[lastShipment.condition]})` : ""}
            </Field>
          )}
        </dl>
        {asset.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{asset.notes}</p>}
      </section>

      {/* Blok khusus Garansi, IMEI, Vendor Pemasang & Kolom Bebas (migrasi 124) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">🛡️ Garansi, IMEI, Vendor &amp; Detail Perangkat</h2>
          {wAlert.level !== "none" && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${wAlert.badgeStyle}`}>
              {wAlert.label}
            </span>
          )}
        </div>
        {hasAssetWarrantyInfo(asset) ? (
          <>
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Tanggal habis garansi">
                {asset.warranty_expires_on ? formatDate(asset.warranty_expires_on) : "-"}
              </Field>
              <Field label="IMEI Inverter / Modem / Serial">
                <span className="font-mono">{asset.imei || "-"}</span>
              </Field>
              <Field label="Vendor Pemasang / Subkon">{asset.vendor_name || "-"}</Field>
              {(asset.custom_fields ?? []).map((cf, i) => (
                <Field key={i} label={cf.label}>
                  {cf.value || "-"}
                </Field>
              ))}
            </dl>
          </>
        ) : (
          <p className="mt-1.5 text-xs text-slate-500">
            Belum ada data garansi, IMEI, vendor pemasang, atau kolom bebas perangkat. Klik <strong>Ubah data aset</strong> di bawah untuk melengkapinya.
          </p>
        )}
      </section>

      {showIotCard && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">📡 Perangkat IoT, SIM &amp; Paket Data</h2>
            {planAlert.level !== "none" && (
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${planAlert.badgeStyle}`}>
                {planAlert.label}
              </span>
            )}
          </div>
          {hasAssetIotInfo(asset) ? (
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {asset.device_uid && <Field label="ID perangkat / Dashboard">{asset.device_uid}</Field>}
              {asset.ownership_type && <Field label="Kepemilikan">{OWNERSHIP_TYPES[asset.ownership_type]}</Field>}
              {asset.connection_type && <Field label="Jenis koneksi">{CONNECTION_TYPES[asset.connection_type]}</Field>}
              {(asset.sim_operator || asset.sim_number) && (
                <Field label="Kartu SIM / Operator">
                  {[asset.sim_operator, asset.sim_number].filter(Boolean).join(" · ")}
                </Field>
              )}
              {asset.data_plan_expires_on && (
                <Field label="Masa aktif paket data s.d.">{formatDate(asset.data_plan_expires_on)}</Field>
              )}
              {asset.data_plan_payer && (
                <Field label="Penanggung biaya paket data">{DATA_PLAN_PAYERS[asset.data_plan_payer]}</Field>
              )}
            </dl>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">
              Belum ada data konektivitas/SIM. Klik <strong>Ubah data aset</strong> di bawah untuk mencatat ID perangkat, nomor SIM, dan masa aktif paket data agar pengingat H-7 &amp; H-2 aktif.
            </p>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Foto &amp; dokumen aset</p>
            {assetAttachments.length > 0 && (
              <Link
                href={`/aset/${asset.id}/lampiran`}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-brand-700 hover:bg-slate-100"
              >
                📁 Semua lampiran ({assetAttachments.length})
              </Link>
            )}
          </div>
          <ModuleAttachmentList
            attachments={generalAttachments}
            folderHref={`/aset/${asset.id}/lampiran?bagian=proof`}
            emptyText="Belum ada foto atau dokumen aset."
            compact
          />
          {manage && asset.status !== "disposed" && (
            <AssetDocumentsEditor
              assetId={asset.id}
              employeeId={me.id}
              initialAttachments={generalAttachments}
            />
          )}
        </div>
      </section>

      {asset.status !== "disposed" && (
        <div className="flex flex-wrap items-center gap-2">
          {manage && (
            <EditAsset
              asset={asset}
              today={today}
              employeeId={me.id}
              initialAttachments={generalAttachments}
              people={people}
              products={products}
            />
          )}
          <Link
            href={`/penjualan/tiket?buat=1&aset=${asset.id}`}
            className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-950 hover:bg-amber-100"
          >
            + Buka tiket keluhan
          </Link>
          {manage && isShippableAssetStatus(asset.status) && (
            <Link
              href={`/pengiriman/baru?aset=${asset.id}`}
              className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
            >
              + Kirim aset ini
            </Link>
          )}
        </div>
      )}

      {asset.status !== "disposed" && (
        <AssetPanel
          key={asset.status}
          asset={asset}
          leads={leads}
          people={people}
          myApprovalDone={myApprovalDone}
          roles={{ manage, finance: canRegisterAssets(me), techops: canPlaceAssets(me), approver }}
        />
      )}

      {/* Riwayat tukar komponen & nomor seri part */}
      <AssetComponentSwapSection
        assetId={asset.id}
        today={today}
        defaultVendor={asset.vendor_name ?? ""}
        manage={manage && asset.status !== "disposed"}
        swaps={swaps}
        tickets={assetTickets.map((t) => ({ id: t.id, number: t.number, title: t.title }))}
        migrationReady={swapMigrationReady}
      />

      {/* Tiket keluhan / after sales terkait aset ini */}
      <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            🎫 Tiket Keluhan &amp; After Sales <span className="text-sm font-normal text-slate-500">({assetTickets.length})</span>
          </h2>
          {asset.status !== "disposed" && (
            <Link
              href={`/penjualan/tiket?buat=1&aset=${asset.id}`}
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              + Buka tiket untuk aset ini
            </Link>
          )}
        </div>
        {assetTickets.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada tiket keluhan untuk aset ini.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100 text-sm">
            {assetTickets.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/penjualan/tiket/${t.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="font-mono text-xs font-bold text-slate-700">{t.number}</span>
                    {" · "}
                    <span className="font-medium text-slate-900">{t.title}</span>
                    <span className="block text-xs text-slate-500">Dibuka {formatDate(t.opened_at.slice(0, 10))}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TICKET_PRIORITIES[t.priority].badgeStyle}`}>
                      {TICKET_PRIORITIES[t.priority].code}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TICKET_STATUSES[t.status].style}`}>
                      {TICKET_STATUSES[t.status].label}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {assetShipments.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Riwayat pengiriman</h2>
            {manage && isShippableAssetStatus(asset.status) && (
              <Link href={`/pengiriman/baru?aset=${asset.id}`} className="text-sm font-medium text-brand-700 hover:underline">
                + Kirim aset ini
              </Link>
            )}
          </div>
          <ul className="flex flex-col divide-y divide-slate-100 text-sm">
            {assetShipments.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <Link href={`/pengiriman/${s.id}`} className="font-mono font-semibold text-brand-700 hover:underline">
                    {s.number}
                  </Link>
                  {" · "}
                  <span className="text-slate-800">{s.purpose}</span>
                  {(s.receiver_location || s.receiver_name || s.received_on || s.ship_date || s.condition) && (
                    <span className="block text-xs text-slate-500">
                      {[
                        s.receiver_name || s.receiver_location
                          ? `Tujuan: ${[s.receiver_name, s.receiver_location].filter(Boolean).join(" · ")}`
                          : null,
                        s.received_on
                          ? `diterima ${formatDate(s.received_on)}`
                          : s.ship_date
                            ? `kirim ${formatDate(s.ship_date)}`
                            : null,
                        s.condition ? `kondisi ${CONDITION_LABEL[s.condition].toLowerCase()}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${SHIPMENT_STAGE_STYLE[s.stage]}`}>
                  {SHIPMENT_STAGE_LABEL[s.stage]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">Riwayat, pemeliharaan & opname</h2>
        <ol className="flex flex-col">
          {[...events].reverse().map((e) => {
            const evFiles = eventAttByPurpose.get(`event:${e.id}`) ?? [];
            return (
              <li key={e.id} className="relative border-l-2 border-slate-200 pb-4 pl-4 last:pb-0">
                <span
                  className={`absolute -left-[7px] top-1 h-3 w-3 rounded-full ring-2 ring-white ${
                    e.action === "maintenance" || e.action === "opname" ? "bg-logo-leaf" : e.action === "note" ? "bg-logo-lime" : "bg-brand-600"
                  }`}
                />
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">{e.actor?.full_name ?? "Sistem"}</span> · {ACTION_LABEL[e.action]}
                  {e.action === "status" && e.to_status ? `: ${ASSET_STATUS_LABEL[e.to_status]}` : ""}
                  {e.done_on ? ` (${formatDate(e.done_on)})` : ""}
                </p>
                <p className="text-xs text-slate-500">{formatDateTime(e.created_at)}</p>
                {e.note && <p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{e.note}</p>}
                {evFiles.length > 0 && (
                  <div className="mt-1.5">
                    <ModuleAttachmentList
                      attachments={evFiles}
                      folderHref={`/aset/${asset.id}/lampiran?bagian=event:${e.id}`}
                      compact
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <AssetLogForm id={asset.id} today={today} manage={manage} employeeId={me.id} />
      </section>

      <Link href="/aset" className="text-sm font-medium text-brand-700 hover:underline">
        ← Daftar aset
      </Link>
    </main>
  );
}

import type { Metadata } from "next";
import AuthCard from "@/components/AuthCard";
import CollapsibleCard from "@/components/CollapsibleCard";
import { formatDate } from "@/lib/format";
import {
  TICKET_SLA_CATEGORIES,
  TICKET_STATUSES,
  WARRANTY_DECISIONS,
  toAfterSalesTicket,
} from "@/lib/after-sales";
import { detectAttachmentMediaKind } from "@/lib/module-attachments";
import { createServiceClient } from "@/lib/supabase/service";
import VendorTicketForm from "./VendorTicketForm";

export const metadata: Metadata = {
  title: "Formulir Laporan Vendor After Sales - Crustea Indonesia",
  robots: { index: false, follow: false },
};

const TOKEN_RE = /^[0-9a-f]{32,64}$/i;

export default async function VendorTicketPublicPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!TOKEN_RE.test(token)) {
    return <InvalidBox message="Tautan formulir vendor tidak valid." />;
  }

  const svc = createServiceClient();
  if (!svc) {
    return <InvalidBox message="Layanan sedang tidak tersedia. Hubungi tim Crustea." />;
  }

  const { data, error } = await svc
    .from("after_sales_tickets")
    .select(
      "id, number, wo_number, status, priority, level, title, symptoms, opened_at, sla_category, sla_due_on, warranty_decision, vendor_name, customer_name, vendor_token_expires_at, asset_id, asset:assets(id, code, name, device_uid, location, imei), lead:sales_leads(id, number, customer, location), customer:customers(id, name)",
    )
    .eq("vendor_share_token", token)
    .maybeSingle();

  if (error || !data) {
    return <InvalidBox message="Tautan tidak ditemukan atau sudah dicabut oleh tim Crustea." />;
  }

  const expiresAt = data.vendor_token_expires_at as string | null;
  if (expiresAt && Date.parse(expiresAt) < Date.now()) {
    return <InvalidBox message="Tautan formulir vendor sudah kedaluwarsa." />;
  }

  // Muat lampiran foto/dokumen keluhan awal (purpose = 'ticket') agar teknisi HSP bisa langsung melihat foto dari user.
  const { data: initialAtts } = await svc
    .from("module_attachments")
    .select("id, kind, drive_upload_id, url, name, mime_type")
    .eq("module", "after_sales_ticket")
    .eq("record_id", data.id)
    .eq("purpose", "ticket")
    .order("created_at");

  const complaintFiles = ((initialAtts ?? []) as {
    id: string;
    kind: "gdrive" | "link";
    drive_upload_id: string | null;
    url: string | null;
    name: string;
    mime_type: string | null;
  }[]).map((a) => ({
    ...a,
    href: a.kind === "gdrive" ? `/api/vendor-tiket/${encodeURIComponent(token)}/file/${a.id}` : a.url,
    media: detectAttachmentMediaKind(a.name, a.mime_type),
  }));

  const ticket = toAfterSalesTicket(data as unknown as Record<string, unknown>);
  const customerLabel =
    ticket.lead?.customer || ticket.customer?.name || ticket.customer_name || ticket.asset?.name || "Pelanggan";
  const locationLabel = ticket.asset?.location || ticket.lead?.location || "-";
  const slaCat = TICKET_SLA_CATEGORIES[ticket.sla_category];
  const st = TICKET_STATUSES[ticket.status];
  const warranty = WARRANTY_DECISIONS[ticket.warranty_decision];

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 px-4 py-8">
      <header className="flex flex-col gap-1 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">
          PT Eco Karya Teknologi · Crustea Indonesia
        </p>
        <h1 className="text-2xl font-bold text-slate-900">Formulir Laporan Perbaikan Vendor</h1>
        <p className="text-xs text-slate-500">
          Tautan khusus untuk mitra teknis / vendor (HSP) melihat keluhan &amp; foto awal, lalu mengirim hasil diagnosa, tindakan perbaikan, dan foto/BA tanpa perlu login portal.
        </p>
      </header>

      <CollapsibleCard
        title={ticket.title}
        badge={
          <>
            <span className="font-mono text-xs font-bold text-slate-800">{ticket.number}</span>
            {ticket.wo_number && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-800">
                WO: {ticket.wo_number}
              </span>
            )}
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.style}`}>{st.label}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${slaCat.badgeStyle}`}>{slaCat.shortLabel}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${warranty.style}`}>{warranty.shortLabel}</span>
          </>
        }
        defaultOpen={true}
        titleClassName="text-base font-bold text-slate-900"
        bodyClassName="flex flex-col gap-2.5"
      >
        {ticket.symptoms && (
          <p className="whitespace-pre-wrap rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">{ticket.symptoms}</p>
        )}

        <dl className="grid grid-cols-1 gap-2 pt-1 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Pelanggan</dt>
            <dd className="font-semibold text-slate-900">{customerLabel}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Lokasi</dt>
            <dd className="font-semibold text-slate-900">{locationLabel}</dd>
          </div>
          <div>
            <dt className="text-slate-500">ID Unit (QR Label)</dt>
            <dd className="font-mono font-semibold text-slate-900">{ticket.asset?.device_uid || "-"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Perangkat / Aset</dt>
            <dd className="font-semibold text-slate-900">
              {ticket.asset ? [ticket.asset.code, ticket.asset.name].filter(Boolean).join(" · ") : "-"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">IMEI / Serial</dt>
            <dd className="font-mono font-semibold text-slate-900">{ticket.asset?.imei || "-"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Target Selesai (SLA)</dt>
            <dd className="font-semibold text-slate-900">
              {ticket.sla_due_on ? formatDate(ticket.sla_due_on) : "Menunggu konfirmasi"}
            </dd>
          </div>
        </dl>

        {/* Foto & Dokumen Keluhan Awal dari User */}
        {complaintFiles.length > 0 && (
          <div className="mt-2 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold text-slate-800">
              📷 Foto &amp; Dokumen Keluhan Awal ({complaintFiles.length})
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {complaintFiles.map((f) =>
                f.href ? (
                  <a
                    key={f.id}
                    href={f.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 hover:border-brand-400"
                  >
                    {f.media === "image" && f.kind === "gdrive" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={f.href}
                        alt={f.name}
                        className="h-28 w-full object-cover transition-transform group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-20 items-center justify-center text-xs font-semibold text-slate-500">
                        {f.media === "pdf" ? "📄 Dokumen PDF" : f.media === "video" ? "🎬 Video" : "🔗 Lampiran"}
                      </div>
                    )}
                    <span className="truncate px-2 py-1.5 text-[11px] font-medium text-slate-700 group-hover:text-brand-800">
                      {f.name}
                    </span>
                  </a>
                ) : null,
              )}
            </div>
          </div>
        )}
      </CollapsibleCard>

      {ticket.status === "closed" ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
          Tiket ini sudah berstatus <strong>Ditutup</strong> dan tidak lagi menerima pembaruan.
        </div>
      ) : (
        <VendorTicketForm
          token={token}
          defaultVendorName={ticket.vendor_name ?? ""}
          hasAsset={Boolean(ticket.asset_id)}
        />
      )}
    </main>
  );
}

function InvalidBox({ message }: { message: string }) {
  return (
    <AuthCard title="Tautan Tidak Berlaku" subtitle="Formulir Laporan Vendor After Sales">
      <div className="flex flex-col gap-4 text-center text-sm text-white/85">
        <p role="alert" className="rounded-xl border border-red-300/35 bg-red-500/15 px-4 py-3 text-red-100">
          {message}
        </p>
        <p className="text-xs leading-relaxed text-white/70">
          Mohon hubungi tim Operasional / After Sales Crustea untuk meminta tautan baru.
        </p>
      </div>
    </AuthCard>
  );
}

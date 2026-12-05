import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatNumber } from "@/lib/format";
import { canManageCustomers } from "@/lib/customers";
import { ASSET_STATUS_LABEL, STAGE_LABEL as LEAD_STAGE_LABEL, type AssetStatus, type LeadStage } from "@/lib/sales";
import { SHIPMENT_STAGE_LABEL, type ShipmentStage } from "@/lib/shipments";
import { STAGE_LABEL as PROJECT_STAGE_LABEL, TYPE_LABEL, type AquaStage, type ProjectType } from "@/lib/aquaculture";
import CustomerManage from "./CustomerManage";

export const metadata: Metadata = { title: "Riwayat Pelanggan - Crustea Portal" };

type Lead = { id: string; number: string | null; customer: string; stage: LeadStage; lead_date: string; contact: string | null; location: string | null };
type Project = { id: string; number: string | null; name: string; type: ProjectType; stage: AquaStage; partner: string | null };
type Shipment = { id: string; number: string | null; purpose: string; stage: ShipmentStage; ship_date: string | null; receiver_name: string | null; receiver_location: string | null };
type Asset = { id: string; code: string | null; name: string; status: AssetStatus; location: string | null; holder: string | null };

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold text-slate-900">
        {title} <span className="text-sm font-normal text-slate-500">({formatNumber(count)})</span>
      </h2>
      {count === 0 ? <p className="text-sm text-slate-500">Belum ada.</p> : <ul className="flex flex-col divide-y divide-slate-100 text-sm">{children}</ul>}
    </section>
  );
}

function Row({ href, title, sub, badge }: { href: string; title: string; sub?: string; badge: string }) {
  return (
    <li>
      <Link href={href} className="flex flex-wrap items-center justify-between gap-2 py-2 hover:bg-slate-50">
        <span className="min-w-0">
          <span className="font-medium text-slate-900">{title}</span>
          {sub && <span className="block text-xs text-slate-500">{sub}</span>}
        </span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{badge}</span>
      </Link>
    </li>
  );
}

export default async function PelangganDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const manage = canManageCustomers(me);
  const [custRes, namesRes, leadRes, projectRes, shipRes, assetRes, othersRes] = await Promise.all([
    supabase.from("customers").select("id, name, note, created_at").eq("id", id).maybeSingle(),
    supabase.from("customer_names").select("name_key").eq("customer_id", id),
    supabase.from("sales_leads").select("id, number, customer, stage, lead_date, contact, location").eq("customer_id", id).order("lead_date", { ascending: false }),
    supabase.from("aqua_projects").select("id, number, name, type, stage, partner").eq("customer_id", id).order("created_at", { ascending: false }),
    supabase
      .from("shipments")
      .select("id, number, purpose, stage, ship_date, receiver_name, receiver_location")
      .eq("customer_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("assets").select("id, code, name, status, location, holder").eq("customer_id", id).order("code"),
    manage ? supabase.from("customers").select("id, name").neq("id", id).order("name").limit(2000) : null,
  ]);
  const customer = custRes.data as { id: string; name: string; note: string | null; created_at: string } | null;
  if (!customer) notFound();
  const leads = (leadRes.data ?? []) as Lead[];
  const projects = (projectRes.data ?? []) as Project[];
  const shipments = (shipRes.data ?? []) as Shipment[];
  const assets = (assetRes.data ?? []) as Asset[];
  const failed = [leadRes, projectRes, shipRes, assetRes].some((r) => r.error);
  // Nama lain yang pernah dipakai (ejaan berbeda / hasil gabung), tanpa nama sekarang.
  const aliases = new Set(
    [
      ...leads.map((l) => l.customer),
      ...projects.map((p) => p.partner ?? ""),
      ...shipments.map((s) => s.receiver_name ?? ""),
      ...assets.map((a) => a.holder ?? ""),
    ]
      .map((n) => n.trim().replace(/\s+/g, " "))
      .filter((n) => n && n.toLowerCase() !== customer.name.toLowerCase()),
  );
  const contacts = [...new Set(leads.map((l) => l.contact).filter(Boolean))] as string[];
  const locations = [...new Set([...leads.map((l) => l.location), ...shipments.map((s) => s.receiver_location)].filter(Boolean))] as string[];

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
      <div>
        <Link href="/pelanggan" className="text-sm text-brand-700 hover:underline">
          ← Semua pelanggan
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{customer.name}</h1>
        {customer.note && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{customer.note}</p>}
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          {contacts.length > 0 && (
            <div>
              <dt className="text-xs font-medium text-slate-500">Kontak (dari lead)</dt>
              <dd className="text-slate-900">{contacts.join(" · ")}</dd>
            </div>
          )}
          {locations.length > 0 && (
            <div>
              <dt className="text-xs font-medium text-slate-500">Lokasi</dt>
              <dd className="text-slate-900">{locations.join(" · ")}</dd>
            </div>
          )}
          {aliases.size > 0 && (
            <div>
              <dt className="text-xs font-medium text-slate-500">Juga ditulis sebagai</dt>
              <dd className="text-slate-900">{[...aliases].join(" · ")}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs font-medium text-slate-500">Tercatat sejak</dt>
            <dd className="text-slate-900">{formatDate(customer.created_at.slice(0, 10))}</dd>
          </div>
        </dl>
      </div>

      {failed && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Sebagian riwayat gagal dimuat. Muat ulang halaman.</p>}

      <Section title="Lead penjualan" count={leads.length}>
        {leads.map((l) => (
          <Row key={l.id} href={`/penjualan/${l.id}`} title={`${l.number ?? "Lead"} · ${l.customer}`} sub={formatDate(l.lead_date)} badge={LEAD_STAGE_LABEL[l.stage] ?? l.stage} />
        ))}
      </Section>
      <Section title="Proyek" count={projects.length}>
        {projects.map((p) => (
          <Row key={p.id} href={`/projects/${p.id}`} title={`${p.number ?? ""} ${p.name}`.trim()} sub={TYPE_LABEL[p.type] ?? p.type} badge={PROJECT_STAGE_LABEL[p.stage] ?? p.stage} />
        ))}
      </Section>
      <Section title="Pengiriman" count={shipments.length}>
        {shipments.map((s) => (
          <Row
            key={s.id}
            href={`/pengiriman/${s.id}`}
            title={`${s.number ?? "Kiriman"} · ${s.purpose}`}
            sub={[s.receiver_name, s.ship_date && formatDate(s.ship_date)].filter(Boolean).join(" · ")}
            badge={SHIPMENT_STAGE_LABEL[s.stage] ?? s.stage}
          />
        ))}
      </Section>
      <Section title="Aset di pelanggan" count={assets.length}>
        {assets.map((a) => (
          <Row key={a.id} href={`/aset/${a.id}`} title={`${a.code ?? ""} ${a.name}`.trim()} sub={a.location ?? undefined} badge={ASSET_STATUS_LABEL[a.status] ?? a.status} />
        ))}
      </Section>

      {manage && (
        <CustomerManage
          id={customer.id}
          name={customer.name}
          note={customer.note ?? ""}
          names={(namesRes.data ?? []).length}
          others={(othersRes?.data ?? []) as { id: string; name: string }[]}
        />
      )}
    </main>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { guideImageNames, stripGuideImages } from "@/lib/procedure-images";
import { availableGuideImages } from "@/lib/procedure-images-server";
import { hasProcedureVisuals, stripInternalBlocks } from "@/lib/procedure-visuals";
import {
  DEFAULT_HOME_BANNER,
  buildProcedureExcerpt,
  canManageProcedures,
  estimateReadMinutes,
  isBannerTheme,
  type HomeBannerConfig,
} from "@/lib/procedures";
import ManagerTools, { type MonitorEmployee, type MonitorRead } from "./ManagerTools";
import ProcedureList, { type ProcedureRow } from "./ProcedureList";

export const metadata: Metadata = { title: "Prosedur - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type RawProc = {
  id: string;
  sop_code: string | null;
  title: string;
  dept_code: string | null;
  sort_order: number;
  body: string;
  updated_at: string;
  summary?: string | null;
  is_pinned?: boolean | null;
  is_mandatory?: boolean | null;
  revision?: number | null;
};

export default async function ProsedurPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  const canManage = canManageProcedures(me);
  const supabase = await createClient();
  const params = await searchParams;
  const sop = typeof params.sop === "string" ? params.sop.toUpperCase() : "";
  const unreadOnly = params["belum-dibaca"] === "1";
  const initialModal =
    params.pantauan === "1" ? "pantauan" : params["atur-banner"] === "1" ? "banner" : null;

  // Muat seluruh data secara paralel agar cepat meski database di Sydney.
  const [procRes, deptRes, images, readsRes, empRes, bannerRes] = await Promise.all([
    supabase
      .from("procedures")
      .select("id, sop_code, title, dept_code, sort_order, body, summary, is_pinned, is_mandatory, revision, updated_at")
      .order("sort_order")
      .order("title"),
    supabase.from("departments").select("code, name").order("code"),
    availableGuideImages(),
    canManage
      ? supabase.from("procedure_reads").select("procedure_id, employee_id, revision, read_at")
      : supabase
          .from("procedure_reads")
          .select("procedure_id, employee_id, revision, read_at")
          .eq("employee_id", me.id),
    canManage
      ? supabase.from("employees").select("id, full_name, dept_code").eq("is_active", true).order("full_name")
      : Promise.resolve({ data: null, error: null }),
    canManage
      ? supabase
          .from("home_banner")
          .select("is_active, badge, title, message, cta_label, cta_href, theme, updated_at")
          .eq("id", true)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  let rawRows: RawProc[] = [];
  let migrationReady = true;

  if (procRes.error && procRes.error.code === "42703") {
    // Fallback jika migrasi 109 belum dijalankan di Supabase.
    migrationReady = false;
    const legacy = await supabase
      .from("procedures")
      .select("id, sop_code, title, dept_code, sort_order, body, updated_at")
      .order("sort_order")
      .order("title");
    if (legacy.error) {
      return (
        <main className="mx-auto max-w-5xl px-4 py-6">
          <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Gagal memuat prosedur: {legacy.error.message}
          </p>
        </main>
      );
    }
    rawRows = (legacy.data ?? []) as RawProc[];
  } else if (procRes.error || deptRes.error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6">
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Gagal memuat prosedur: {(procRes.error ?? deptRes.error)!.message}
        </p>
      </main>
    );
  } else {
    rawRows = (procRes.data ?? []) as RawProc[];
  }

  // Link dari kode SOP di kartu tugas: langsung buka prosedurnya kalau ada.
  if (sop) {
    const match = rawRows.find((r) => r.sop_code === sop);
    if (match) redirect(`/prosedur/${match.id}`);
  }

  const allReads: MonitorRead[] = !readsRes.error && readsRes.data ? (readsRes.data as MonitorRead[]) : [];
  const myReadMap = new Map(
    allReads.filter((r) => r.employee_id === me.id).map((r) => [r.procedure_id, { revision: r.revision, read_at: r.read_at }]),
  );

  const rows: ProcedureRow[] = rawRows.map((r) => {
    const cleanBody = stripGuideImages(r.body, images);
    const safeBody = canManage ? cleanBody : stripInternalBlocks(cleanBody);
    const summary = (r.summary ?? "").trim();
    return {
      id: r.id,
      sop_code: r.sop_code,
      title: r.title,
      dept_code: r.dept_code,
      sort_order: r.sort_order,
      updated_at: r.updated_at,
      body: safeBody,
      summary,
      is_pinned: Boolean(r.is_pinned),
      is_mandatory: Boolean(r.is_mandatory),
      revision: Number(r.revision ?? 1),
      has_images: guideImageNames(r.body).some((n) => images.has(n)),
      has_visuals: hasProcedureVisuals(r.body),
      read_minutes: estimateReadMinutes(cleanBody, summary),
      excerpt: buildProcedureExcerpt(cleanBody, summary),
      my_read: myReadMap.get(r.id) ?? null,
    };
  });

  const bannerData = !bannerRes.error && bannerRes.data ? (bannerRes.data as Record<string, unknown>) : null;
  const bannerConfig: HomeBannerConfig = bannerData
    ? {
        is_active: Boolean(bannerData.is_active),
        badge: String(bannerData.badge ?? DEFAULT_HOME_BANNER.badge),
        title: String(bannerData.title ?? DEFAULT_HOME_BANNER.title),
        message: String(bannerData.message ?? DEFAULT_HOME_BANNER.message),
        cta_label: String(bannerData.cta_label ?? DEFAULT_HOME_BANNER.cta_label),
        cta_href: String(bannerData.cta_href ?? DEFAULT_HOME_BANNER.cta_href),
        theme: isBannerTheme(String(bannerData.theme ?? "")) ? (bannerData.theme as HomeBannerConfig["theme"]) : "brand",
        updated_at: String(bannerData.updated_at ?? DEFAULT_HOME_BANNER.updated_at),
      }
    : DEFAULT_HOME_BANNER;

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Panduan kerja</p>
          <h1 className="text-2xl font-bold text-slate-900">Prosedur &amp; SOP</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Temukan SOP departemen, panduan aplikasi portal, dan FAQ dengan cepat.
          </p>
        </div>

        {canManage && (
          <ManagerTools
            procedures={rows.map((r) => ({
              id: r.id,
              sop_code: r.sop_code,
              title: r.title,
              dept_code: r.dept_code,
              is_mandatory: r.is_mandatory,
              revision: r.revision,
            }))}
            employees={((empRes.data ?? []) as MonitorEmployee[])}
            reads={allReads}
            banner={bannerConfig}
            migrationReady={migrationReady}
            initialModal={initialModal}
          />
        )}
      </div>

      {!migrationReady && canManage && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Catatan pengelola:</strong> Migrasi database <code>109_prosedur_unggulan_dan_banner.sql</code> belum
          dijalankan di Supabase. Fitur Ringkasan 30 Detik, SOP Unggulan/Wajib, Pantauan Baca, dan Pengatur Banner akan
          aktif otomatis setelah migrasi dijalankan.
        </p>
      )}

      {sop && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Prosedur untuk kode <strong>{sop}</strong> belum diisi.
          {canManage
            ? " Tambahkan lewat tombol Tambah prosedur dan isi kolom Kode SOP."
            : " Hubungi Admin atau tim Corporate Affairs."}
        </p>
      )}

      <ProcedureList rows={rows} departments={deptRes.data ?? []} initialUnreadOnly={unreadOnly} />
    </main>
  );
}

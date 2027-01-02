import { Suspense } from "react";
import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatNumber, todayJakarta } from "@/lib/format";
import { formatHours } from "@/lib/ats";
import { formatDayLong } from "@/lib/reminder-brief";
import { pct, quarterLabel, type QuarterTarget } from "@/lib/kpi";
import { loadQuarterRows, quarterResult, type QuarterRows } from "@/lib/kpi-data";
import { isAquaEditor } from "@/lib/aquaculture";
import { canManageStock } from "@/lib/sales";
import {
  DEFAULT_HOME_BANNER,
  canManageProcedures,
  isBannerTheme,
  readStatusOf,
  type HomeBannerConfig,
} from "@/lib/procedures";
import HomeProcedureBanner from "@/components/HomeProcedureBanner";
import RecentVisitsStrip from "@/components/RecentVisitsStrip";
import CollapsibleCard from "@/components/CollapsibleCard";
import LogForm from "./log-kerja/LogForm";
import { loadLogChoices, EMPTY_CHOICES } from "@/lib/work-log-choices";
import { loadActivityShortcuts } from "@/lib/work-timer-server";
import AttentionPanel from "./AttentionPanel";
import OpenOnDesktop from "./OpenOnDesktop";
import ReminderBrief, { parseFlash } from "./ReminderBrief";

const REQUEST_LINKS = [
  { href: "/cuti-lembur", label: "Cuti, izin, & sakit" },
  { href: "/pengajuan/reimburse/baru", label: "Reimburse" },
  { href: "/pengajuan/pembayaran/baru", label: "Permintaan pembayaran" },
  { href: "/pengajuan/pengadaan/baru", label: "Pengadaan barang/jasa" },
  { href: "/pengajuan/dinas/baru", label: "Perjalanan dinas" },
  { href: "/pengajuan/komisi/baru", label: "Klaim komisi" },
];

const rp = (n: number) => `Rp${formatNumber(n)}`;
// Ringkas: Rp2,2 M / Rp800 jt.
const rpShort = (n: number) => {
  const fmt = (x: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(x);
  if (n >= 1e9) return `Rp${fmt(n / 1e9)} M`;
  if (n >= 1e6) return `Rp${fmt(n / 1e6)} jt`;
  return rp(n);
};

const chip =
  "shrink-0 whitespace-nowrap rounded-full border border-brand-800 bg-white px-3 py-1.5 text-sm font-semibold text-brand-800 hover:bg-brand-50";
const chipPrimary = "shrink-0 whitespace-nowrap rounded-full bg-brand-800 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-900";

function SectionSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div
      aria-busy="true"
      className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
      ))}
    </div>
  );
}

// Beranda = pekerjaan saya hari ini: sapaan, Reminder, perlu perhatian, catat pekerjaan, pintasan, target.
export default async function Home({ searchParams }: { searchParams: Promise<{ flash?: string | string[] }> }) {
  const [emp, sp] = await Promise.all([getCurrentEmployee(), searchParams]);
  const employee = emp!;
  const today = todayJakarta();

  return (
    <main className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-5 px-4 py-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col gap-4 lg:col-span-2">
        <div>
          <h1 className="text-xl font-bold leading-tight text-slate-900 md:text-xl">Halo, {employee.full_name}</h1>
          <p className="text-sm text-slate-500">{formatDayLong(today)}</p>
        </div>
        <Suspense fallback={null}>
          <HomeBannerSection me={employee} />
        </Suspense>
        <RecentVisitsStrip employeeId={employee.id} />
      </div>

      <div className="flex flex-col gap-5 lg:col-start-1 lg:row-start-2">
        <Suspense fallback={<SectionSkeleton lines={5} />}>
          <ReminderBrief me={employee} today={today} flash={parseFlash(sp.flash)} />
        </Suspense>
        <Suspense fallback={<SectionSkeleton lines={4} />}>
          <AttentionPanel me={employee} today={today} />
        </Suspense>
      </div>

      <div className="flex flex-col gap-5 lg:col-start-2 lg:row-start-2">
        <Suspense fallback={<SectionSkeleton lines={2} />}>
          <LogSection meId={employee.id} deptCode={employee.dept_code} today={today} />
        </Suspense>

        <nav className="flex min-w-0 flex-col gap-2" aria-label="Pintasan">
          <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
            <Link href="/tugas?pic=saya" className={chipPrimary}>
              Lihat tugas saya
            </Link>
            <Link href="/penjualan/baru" className={chip}>
              Catat lead penjualan
            </Link>
            {canManageStock(employee) && (
              <Link href="/stok#catat-mutasi" className={chip}>
                Catat stok
              </Link>
            )}
            {isAquaEditor(employee) && (
              <Link href="/projects/baru" className={chip}>
                Catat peluang proyek
              </Link>
            )}
          </div>
          <details className="group">
            <summary className={`${chip} inline-flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden`}>
              Ajukan... <span className="text-sm transition-transform group-open:rotate-180" aria-hidden>▾</span>
            </summary>
            <ul className="mt-1.5 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-sm shadow-sm">
              {REQUEST_LINKS.map((l) => (
                <li key={l.href} className="border-b border-slate-100 last:border-0">
                  <Link href={l.href} className="block px-3 py-2 text-slate-700 hover:bg-brand-50 hover:text-brand-800">
                    {l.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/pengajuan" className="block px-3 py-2 text-slate-500 hover:bg-slate-50">
                  Lihat pengajuan saya →
                </Link>
              </li>
            </ul>
          </details>
        </nav>

        <Suspense fallback={<SectionSkeleton lines={2} />}>
          <TargetCard today={today} />
        </Suspense>
      </div>
    </main>
  );
}

// Catat pekerjaan: satu baris "Hari ini: x jam"; formnya terbuka otomatis di layar lebar.
async function LogSection({ meId, deptCode, today }: { meId: string; deptCode: string | null; today: string }) {
  const supabase = await createClient();
  const [workLogsRes, choices, shortcuts] = await Promise.all([
    supabase.from("work_logs").select("minutes").eq("employee_id", meId).eq("log_date", today),
    loadLogChoices(supabase, meId, deptCode).catch(() => EMPTY_CHOICES),
    loadActivityShortcuts(supabase, meId).catch(() => []),
  ]);
  const loadFailed = Boolean(workLogsRes.error);
  const minutes = loadFailed ? 0 : (workLogsRes.data ?? []).reduce((t, r) => t + (r.minutes as number), 0);
  return (
    <OpenOnDesktop
      summary={
        <>
          <span className="text-base font-bold text-slate-900">
            {loadFailed ? (
              <span className="text-red-700">Hari ini: gagal memuat</span>
            ) : (
              <>Hari ini: {formatHours(minutes)} jam</>
            )}{" "}
            <span className="font-semibold text-brand-700">· Catat</span>
          </span>
          <span className="text-sm text-slate-400 transition-transform group-open:rotate-180" aria-hidden>▾</span>
        </>
      }
    >
      {loadFailed && (
        <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          Total jam kerja hari ini gagal dimuat. Muat ulang halaman atau cek langsung di menu Log Kerja.
        </p>
      )}
      <LogForm today={today} employeeId={meId} choices={choices} shortcuts={shortcuts} draftKey="beranda-log-kerja" />
      <Link href="/log-kerja" className="mt-3 inline-block text-[13px] font-medium md:text-xs text-brand-700 hover:underline">
        Log saya →
      </Link>
    </OpenOnDesktop>
  );
}

// Target kuartal berjalan dalam satu baris + satu batang.
async function TargetCard({ today }: { today: string }) {
  const supabase = await createClient();
  const year = Number(today.slice(0, 4));
  const quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1;
  // Baris target dan data kuartal dimuat bersamaan (audit S-23); gagal = pesan, bukan realisasi 0.
  let target: QuarterTarget | null;
  let rows: QuarterRows;
  try {
    const [targetRes, quarterRows] = await Promise.all([
      supabase.from("quarter_targets").select("id, year, quarter, total, notes").eq("year", year).eq("quarter", quarter).maybeSingle(),
      loadQuarterRows(supabase, { year, quarter }),
    ]);
    if (targetRes.error) throw new Error(targetRes.error.message);
    target = targetRes.data as QuarterTarget | null;
    rows = quarterRows;
  } catch (e) {
    console.error("TargetCard:", (e as Error).message);
    return <p className="text-sm text-red-700">Target kuartal gagal dimuat. Muat ulang halaman.</p>;
  }
  if (!target) {
    return (
      <p className="text-sm text-slate-500">
        Target Q{quarter} {year} belum dibuat.{" "}
        <Link href="/kpi/target" className="font-medium text-brand-700 hover:underline">
          Buka Target kuartal
        </Link>
      </p>
    );
  }
  const { real } = quarterResult(target, rows);
  const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);
  const totalReal = sum([...real.values()].map(sum));
  const share = pct(totalReal, target.total);

  return (
    <CollapsibleCard
      title={quarterLabel(target)}
      badge={
        <span className="text-xs font-normal text-slate-600">
          {rpShort(totalReal)} dari {rpShort(target.total)}{" "}
          <span className="font-semibold tabular-nums text-slate-800">({share}%)</span>
        </span>
      }
      actions={
        <Link href={`/kpi/target?q=${target.id}`} className="shrink-0 text-[13px] font-medium text-brand-700 hover:underline md:text-xs">
          Rincian →
        </Link>
      }
      size="sm"
      ariaLabel="Target kuartal"
    >
      <div className="h-2 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.min(share, 100)}%` }} />
      </div>
    </CollapsibleCard>
  );
}

// Banner pengumuman SOP & panduan kerja di Beranda (pengaturan dari home_banner + jumlah SOP wajib belum dibaca).
async function HomeBannerSection({
  me,
}: {
  me: { id: string; app_role: string; dept_code: string | null };
}) {
  const supabase = await createClient();
  const [bannerRes, mandatoryRes, myReadsRes] = await Promise.all([
    supabase
      .from("home_banner")
      .select("is_active, badge, title, message, cta_label, cta_href, theme, updated_at")
      .eq("id", true)
      .maybeSingle(),
    supabase.from("procedures").select("id, revision").eq("is_mandatory", true),
    supabase.from("procedure_reads").select("procedure_id, revision").eq("employee_id", me.id),
  ]);

  const rawBanner = !bannerRes.error && bannerRes.data ? (bannerRes.data as Record<string, unknown>) : null;
  const banner: HomeBannerConfig = rawBanner
    ? {
        is_active: Boolean(rawBanner.is_active),
        badge: String(rawBanner.badge ?? DEFAULT_HOME_BANNER.badge),
        title: String(rawBanner.title ?? DEFAULT_HOME_BANNER.title),
        message: String(rawBanner.message ?? DEFAULT_HOME_BANNER.message),
        cta_label: String(rawBanner.cta_label ?? DEFAULT_HOME_BANNER.cta_label),
        cta_href: String(rawBanner.cta_href ?? DEFAULT_HOME_BANNER.cta_href),
        theme: isBannerTheme(String(rawBanner.theme ?? "")) ? (rawBanner.theme as HomeBannerConfig["theme"]) : "brand",
        updated_at: String(rawBanner.updated_at ?? DEFAULT_HOME_BANNER.updated_at),
      }
    : DEFAULT_HOME_BANNER;

  let unreadMandatoryCount = 0;
  if (!mandatoryRes.error && !myReadsRes.error && mandatoryRes.data) {
    const readMap = new Map(
      (myReadsRes.data as { procedure_id: string; revision: number }[]).map((r) => [r.procedure_id, r]),
    );
    unreadMandatoryCount = (mandatoryRes.data as { id: string; revision: number }[]).filter(
      (p) => readStatusOf(Number(p.revision ?? 1), readMap.get(p.id) ?? null) !== "read",
    ).length;
  }

  return (
    <HomeProcedureBanner
      banner={banner}
      unreadMandatoryCount={unreadMandatoryCount}
      canManage={canManageProcedures(me)}
    />
  );
}

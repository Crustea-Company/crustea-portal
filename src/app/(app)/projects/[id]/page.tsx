import type { Metadata } from "next";
import CollapsibleCard from "@/components/CollapsibleCard";
import CustomerLink, { loadCustomerOf } from "@/components/CustomerLink";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime, formatNumber, todayJakarta } from "@/lib/format";
import { canReviewRequests, statusLabel, STATUS_STYLE, type RequestStatus } from "@/lib/requests";
import {
  DEFAULT_ALLOCATION,
  PROJECT_COLUMNS,
  STAGE_HINT,
  STAGE_LABEL,
  STAGE_STYLE,
  TYPE_LABEL,
  computeRab,
  isAquaEditor,
  isAquaManager,
  isSimpleType,
  stagesOf,
  stageRank,
  type AquaProject,
  type AquaStage,
  type RabData,
} from "@/lib/aquaculture";
import {
  DeleteProjectButton,
  GrantStagePanel,
  IncomeForm,
  NoteForm,
  ProjectDocumentsEditor,
  StagePanel,
} from "./ProjectPanels";
import ModuleAttachmentList from "@/components/drive/ModuleAttachmentList";
import MentionText from "@/components/MentionText";
import { loadActiveMentionPeople } from "@/lib/mentions-server";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { loadModuleAttachments } from "@/lib/module-attachments-server";

export const metadata: Metadata = { title: "Proyek - Crustea Portal" };

const rp = (n: number) => `Rp${formatNumber(Math.round(n))}`;
const pct = (n: number | null) => (n === null ? "-" : `${formatNumber(Math.round(n * 1000) / 10)}%`);

type ProjectEvent = {
  id: number;
  action: "create" | "edit" | "stage" | "plan" | "note" | "report" | "income";
  from_stage: AquaStage | null;
  to_stage: AquaStage | null;
  note: string | null;
  link: string | null;
  month: string | null;
  amount: number | null;
  created_at: string;
  actor: { full_name: string } | null;
};

const monthLabel = (d: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));

function describe(e: ProjectEvent): string {
  switch (e.action) {
    case "create":
      return "Mencatat peluang proyek";
    case "edit":
      return "Mengubah data peluang";
    case "stage":
      return e.from_stage === e.to_stage ? "Memperbarui form kontrak" : `Mengubah tahap menjadi ${e.to_stage ? STAGE_LABEL[e.to_stage] : "-"}`;
    case "plan":
      return `Paket kelayakan & RAB${e.to_stage && e.to_stage !== e.from_stage ? ` · tahap ${STAGE_LABEL[e.to_stage]}` : ""}`;
    case "note":
      return "Memberi catatan";
    case "report":
      return `Laporan bulanan ${e.month ? monthLabel(e.month) : ""}`;
    case "income":
      // Ubah/hapus dari halaman Target (migrasi 074): catatan diawali "Dana masuk", nominal = selisih.
      if (e.note?.startsWith("Dana masuk")) {
        const d = e.amount ?? 0;
        return `Mengubah dana masuk${d ? ` (selisih ${d > 0 ? "+" : "−"}${rp(Math.abs(d))})` : ""}`;
      }
      return `Mencatat dana masuk ${rp(e.amount ?? 0)}`;
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-slate-900">{children}</dd>
    </div>
  );
}

function Num({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 p-2.5">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`tabular-nums ${strong ? "font-bold text-brand-800" : "font-semibold text-slate-900"}`}>{value}</p>
    </div>
  );
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const accessDenied = sp.akses === "ditolak";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [meRes, projectRes, eventRes, incomeRes, labelRes, capitalRes, customer, projectAttachments, mentionPeople] = await Promise.all([
    getCurrentEmployee(),
    supabase.from("aqua_projects").select(PROJECT_COLUMNS).eq("id", id).maybeSingle(),
    supabase
      .from("aqua_project_events")
      .select("id, action, from_stage, to_stage, note, link, month, amount, created_at, actor:employees!aqua_project_events_actor_fkey(full_name)")
      .eq("project_id", id)
      .order("created_at"),
    supabase.from("revenues").select("id, revenue_date, amount, allocation, description, status").eq("aqua_project_id", id).order("revenue_date"),
    supabase.from("target_sources").select("alloc_label, division"),
    // Aquagrowth: dana masuk = modal investor di jurnal proyek (audit D-1, migrasi 077).
    supabase
      .from("project_transactions")
      .select("id, tx_date, amount, description, status")
      .eq("project_id", id)
      .eq("kind", "capital_in")
      .order("tx_date"),
    loadCustomerOf(supabase, "aqua_projects", id),
    loadModuleAttachments(supabase, { module: "project_report", recordIds: [id] }),
    loadActiveMentionPeople(supabase),
  ]);
  const me = meRes!;
  const p = projectRes.data as unknown as AquaProject | null;
  if (!p) notFound();
  // Ruang Kerja / Program langsung diarahkan ke tampilan Workspace terpadu dengan sidebar.
  if (p.type === "workspace") redirect(`/projects?proyek=${p.id}`);
  const events = (eventRes.data ?? []) as unknown as ProjectEvent[];
  const incomes = (incomeRes.data ?? []) as {
    id: string;
    revenue_date: string;
    amount: number;
    allocation: string | null;
    description: string;
    status: "paid" | "unpaid";
  }[];
  const capitalMode = p.type === "aquagrowth";
  const capitals = capitalMode
    ? ((capitalRes.data ?? []) as { id: string; tx_date: string; amount: number; description: string; status: "paid" | "unpaid" }[])
    : [];
  const capitalPaid = capitals.filter((t) => t.status === "paid");
  // Jenis lain: pendapatan (sejak migrasi 078 cermin Pemasukan jurnal); total = yang sudah Lunas di Pendapatan.
  const incomeTotal = capitalMode
    ? capitalPaid.reduce((s, t) => s + t.amount, 0)
    : incomes.filter((r) => r.status === "paid").reduce((s, r) => s + r.amount, 0);
  const promisedCapital = p.investors.reduce((s, inv) => s + inv.capital, 0);

  const plan = p.plan_id
    ? ((await supabase.from("requests").select("id, number, title, status, amount, data").eq("id", p.plan_id).maybeSingle()).data as {
        id: string;
        number: string;
        title: string;
        status: RequestStatus;
        amount: number;
        data: RabData;
      } | null)
    : null;
  const calc = plan ? computeRab(plan.data) : null;

  // Label alokasi target: divisi Aquaculture dulu, lalu label lain.
  const sources = (labelRes.data ?? []) as { alloc_label: string; division: string }[];
  const labels = [
    ...new Set([
      DEFAULT_ALLOCATION,
      ...sources.filter((s) => s.division === "Aquaculture").map((s) => s.alloc_label),
      ...sources.map((s) => s.alloc_label),
    ]),
  ];

  const editor = isAquaEditor(me);
  const manager = isAquaManager(me);
  const rank = stageRank(p.stage);
  const simple = isSimpleType(p.type); // Grant/CSR/Proyek lain: tanpa RAB & kontrak
  const steps = stagesOf(p.type);
  const canMakePlan = editor && (p.stage === "opportunity" || p.stage === "plan") && (!plan || plan.status === "rejected");
  const planEditable = editor && plan !== null && (plan.status === "draft" || plan.status === "needs_revision");
  const today = todayJakarta();
  // Dana masuk: setelah kontrak ditandatangani; Grant/CSR mulai Eksekusi (migrasi 025).
  const hasIncome = p.stage !== "cancelled" && rank >= stageRank(simple ? "execution" : "signed");
  // Baru masuk Eksekusi & belum ada dana masuk: F&A sudah dikabari otomatis, bagian ini disorot.
  const incomeDue = p.stage === "execution" && incomes.length === 0 && capitals.length === 0;
  const generalDocuments = projectAttachments.filter((a) => a.purpose === "general");
  const reportByPurpose = new Map<string, ModuleAttachmentRow[]>();
  for (const a of projectAttachments) {
    if (a.purpose === "general") continue;
    const list = reportByPurpose.get(a.purpose);
    if (list) list.push(a);
    else reportByPurpose.set(a.purpose, [a]);
  }
  const canEditDocs = editor || me.dept_code === "FA" || p.pic_id === me.id;

  const useRabCapital = p.contract_value === null && p.estimated_value === 0 && calc !== null && calc.capital > 0;
  const headlineValue = p.contract_value !== null ? p.contract_value : useRabCapital ? calc.capital : p.estimated_value;
  const headlineLabel = p.contract_value !== null ? "Nilai kontrak" : useRabCapital ? "Total modal RAB" : "Perkiraan nilai";

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      {accessDenied && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          Anda tidak memiliki izin untuk mengubah data proyek ini.
        </p>
      )}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span className="font-mono font-semibold text-slate-700">{p.number}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
            {TYPE_LABEL[p.type]}
            {p.category ? ` · ${p.category}` : ""}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STAGE_STYLE[p.stage]}`}>{STAGE_LABEL[p.stage]}</span>
          <span>· sejak {formatDate(p.stage_since.slice(0, 10))}</span>
        </div>
        <h1 className="text-xl font-bold text-slate-900">{p.name}</h1>
        <CustomerLink customer={customer} label="Mitra / klien" />
        <p className="text-2xl font-bold text-brand-800">{rp(headlineValue)}</p>
        <p className="-mt-1 text-xs text-slate-500">{headlineLabel}</p>
        {STAGE_HINT[p.stage] && (
          <p className="text-sm text-slate-600">
            {simple && p.stage === "opportunity" ? "Lengkapi data peluang, lalu mulai susun proposal." : STAGE_HINT[p.stage]}
          </p>
        )}
      </div>

      {p.stage === "cancelled" && p.cancel_reason && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p className="font-semibold">Alasan batal:</p>
          <p className="whitespace-pre-wrap">{p.cancel_reason}</p>
        </div>
      )}

      <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Tahap proyek">
        {steps.map((s, i) => {
          const reached = p.stage !== "cancelled" && stageRank(s) <= rank;
          return (
            <li
              key={s}
              title={STAGE_LABEL[s]}
              className={`h-2 min-w-6 flex-1 rounded-full ${reached ? "anim-bar-grow bg-brand-600" : "bg-slate-200"}`}
              style={reached ? { animationDelay: `${i * 35}ms`, animationFillMode: "backwards" } : undefined}
            />
          );
        })}
      </ol>

      {(p.stage !== "cancelled" || editor) && (
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/projects?proyek=${p.id}`}
            className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
          >
            Buka Ruang Kerja &amp; Tugas →
          </Link>
          {p.stage !== "cancelled" && (
            <Link
              href={`/projects/dashboard?proyek=${p.id}`}
              className="rounded-lg border border-brand-300 bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-800 transition-colors hover:bg-brand-100"
            >
              Dashboard realisasi →
            </Link>
          )}
          {editor && (
            <Link
              href={`/projects/${p.id}/ubah`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Ubah data peluang
            </Link>
          )}
          {editor && manager && p.stage === "opportunity" && !p.plan_id && <DeleteProjectButton id={p.id} />}
        </div>
      )}

      <CollapsibleCard title="Data peluang">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Lokasi">{p.location || "-"}</Field>
          <Field label="Mitra / investor / peserta">{p.partner || "-"}</Field>
          <Field label="Kontak">{p.contact || "-"}</Field>
          <Field label="Asal peluang">{p.source || "-"}</Field>
          <Field label="Perkiraan nilai">{rp(p.estimated_value)}</Field>
          <Field label="Perkiraan mulai">{formatDate(p.estimated_start)}</Field>
          <Field label="PIC proyek">{p.pic?.full_name ?? "-"}</Field>
          <Field label="Dicatat">{formatDate(p.created_at.slice(0, 10))}</Field>
        </dl>
        {p.description && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{p.description}</p>}
      </CollapsibleCard>

      {!simple && (
      <CollapsibleCard
        title="Kelayakan finansial & RAB"
        badge={
          plan ? (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[plan.status]}`}>
              {statusLabel(plan.status, "aqua_plan")}
            </span>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-3"
      >
        {plan && calc ? (
          <>
            <p className="text-sm text-slate-600">
              <span className="font-mono font-semibold text-slate-800">{plan.number}</span> · {plan.title}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Num label="Total modal (A+B+C)" value={rp(calc.capital)} strong />
              <Num label="Pendapatan / siklus" value={rp(calc.revenue)} />
              <Num label="Laba bersih / siklus" value={rp(calc.netProfit)} />
              <Num label="Margin bersih" value={pct(calc.netMargin)} />
              <Num label="ROI / tahun" value={pct(calc.roiYear)} />
              <Num
                label="Payback"
                value={calc.paybackYears === null ? "-" : `${formatNumber(Math.round(calc.paybackYears * 10) / 10)} tahun`}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/projects/${p.id}/rab`}
                className={`rounded-lg px-4 py-2.5 text-sm font-semibold ${
                  planEditable ? "bg-brand-700 text-white hover:bg-brand-800" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {planEditable ? (plan.status === "draft" ? "Lengkapi & kirim ke F&A" : "Perbaiki & kirim ulang") : "Lihat RAB lengkap"}
              </Link>
              <Link
                href={`/pengajuan/${plan.id}`}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Review & riwayat paket
              </Link>
              {canMakePlan && (
                <Link
                  href={`/projects/${p.id}/rab?baru=1`}
                  className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
                >
                  Susun paket baru
                </Link>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              Belum ada paket. Paket berisi RAB (Capex, modal kerja, opex, proyeksi pendapatan) dan analisis kelayakan
              finansial; direview F&A lalu disetujui CEO.
            </p>
            {canMakePlan && (
              <Link
                href={`/projects/${p.id}/rab?baru=1`}
                className="self-start rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
              >
                Susun kelayakan & RAB
              </Link>
            )}
          </>
        )}
      </CollapsibleCard>
      )}

      {!simple && (rank >= stageRank("contract") || p.investors.length > 0) && p.stage !== "cancelled" && (
        <CollapsibleCard title="Kontrak" bodyClassName="flex flex-col gap-3">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Nomor kontrak">{p.contract_number || "-"}</Field>
            <Field label="Ditandatangani">{formatDate(p.contract_signed_on)}</Field>
            <Field label="Nilai kontrak">{p.contract_value !== null ? rp(p.contract_value) : "-"}</Field>
          </dl>
          {p.type === "aquagrowth" && p.investors.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[360px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="py-1.5 pr-2 font-medium">Investor</th>
                    <th className="py-1.5 pr-2 text-right font-medium">Modal</th>
                    <th className="py-1.5 text-right font-medium">Persentase</th>
                  </tr>
                </thead>
                <tbody>
                  {p.investors.map((inv, i) => (
                    <tr key={i} className="border-b border-slate-100 last:border-0">
                      <td className="py-1.5 pr-2">{inv.name}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{rp(inv.capital)}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatNumber(inv.percent)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CollapsibleCard>
      )}

      {hasIncome && (
        <CollapsibleCard
          id="dana-masuk"
          title={capitalMode ? "Dana masuk (modal investor)" : "Dana masuk"}
          tone={incomeDue ? "brand-outline" : "default"}
          className="scroll-mt-24"
          badge={
            <span className="text-xs font-normal text-slate-600 sm:text-sm">
              Total <span className="font-bold tabular-nums text-brand-800">{rp(incomeTotal)}</span>
              {capitalMode && promisedCapital > 0 && <span className="text-slate-500"> dari modal kontrak {rp(promisedCapital)}</span>}
            </span>
          }
          bodyClassName="flex flex-col gap-3"
        >
          {incomeDue && (
            <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
              Proyek sudah masuk Eksekusi & monitoring. F&A sudah dikabari untuk mencatat dana masuk di sini.
            </p>
          )}
          {capitalMode ? (
            capitals.length > 0 ? (
              <ul className="flex flex-col divide-y divide-slate-100 text-sm">
                {capitals.map((t) => (
                  <li key={t.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                    <span>
                      {formatDate(t.tx_date)} · <span className="text-slate-500">{t.description}</span>
                      {t.status === "unpaid" && <span className="block text-xs text-amber-700">Belum diterima (tidak dihitung di total)</span>}
                    </span>
                    <span className="font-semibold tabular-nums">{rp(t.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Belum ada modal masuk tercatat.</p>
            )
          ) : incomes.length > 0 ? (
            <ul className="flex flex-col divide-y divide-slate-100 text-sm">
              {incomes.map((r) => (
                <li key={r.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    {formatDate(r.revenue_date)} · <span className="text-slate-500">{r.allocation ?? "Tanpa alokasi"}</span>
                    <span className="block text-xs text-slate-500">{r.description}</span>
                    {r.status === "unpaid" && (
                      <span className="block text-xs text-amber-700">Belum lunas: menunggu F&A menandai Lunas di halaman Target</span>
                    )}
                  </span>
                  <span className="font-semibold tabular-nums">{rp(r.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Belum ada dana masuk tercatat.</p>
          )}
          {capitalMode ? (
            <>
              <p className="text-xs text-slate-500">
                Modal investor bukan penjualan, jadi tidak dihitung ke Target kuartal. Tercatat satu kali di{" "}
                <Link href={`/projects/dashboard?proyek=${p.id}&bagian=jurnal`} className="font-medium text-brand-700 hover:underline">
                  jurnal proyek
                </Link>{" "}
                (jenis Modal masuk) dan tampil di dashboard investor. Salah catat: ubah/hapus di jurnal proyek.
              </p>
              {incomes.length > 0 && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {incomes.length} catatan lama di Pendapatan ({rp(incomes.reduce((s, r) => s + r.amount, 0))}) tidak lagi dihitung ke
                  target. Pastikan modalnya sudah ada di jurnal proyek.
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Dana masuk dicatat satu kali sebagai Pemasukan di{" "}
              <Link href={`/projects/dashboard?proyek=${p.id}&bagian=jurnal`} className="font-medium text-brand-700 hover:underline">
                jurnal proyek
              </Link>{" "}
              (juga pemasukan yang dicatat tim), lalu otomatis masuk{" "}
              <Link href="/kpi/target" className="font-medium text-brand-700 hover:underline">
                Target kuartal
              </Link>{" "}
              pada bulan dana diterima. Yang dicatat selain F&A/admin/CEO dihitung setelah F&A menandai Lunas. Salah catat:
              ubah/hapus di jurnal proyek; alokasi dipilih di halaman Target.
            </p>
          )}
          {(canReviewRequests(me) || me.app_role === "ceo") && (
            <IncomeForm id={p.id} today={today} labels={labels} defaultLabel={DEFAULT_ALLOCATION} capital={capitalMode} />
          )}
        </CollapsibleCard>
      )}

      {simple ? (
        <GrantStagePanel key={p.stage} id={p.id} type={p.type} stage={p.stage} canMove={editor || p.pic_id === me.id} manager={manager} />
      ) : (
      <StagePanel
        key={p.stage}
        id={p.id}
        type={p.type}
        stage={p.stage}
        today={today}
        editor={editor}
        manager={manager}
        legal={me.dept_code === "CA" || me.app_role === "admin"}
        investors={p.investors}
        contractNumber={p.contract_number}
      />
      )}

      <CollapsibleCard
        title="Dokumen & laporan proyek"
        subtitle="Arsip internal proyek (privat · tidak tampil di halaman investor)."
        actions={
          <Link
            href={`/projects/${p.id}/lampiran`}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-slate-100"
          >
            📁 Semua lampiran proyek
          </Link>
        }
        bodyClassName="flex flex-col gap-3"
      >
        <ModuleAttachmentList
          attachments={generalDocuments}
          folderHref={`/projects/${p.id}/lampiran?bagian=general`}
          emptyText="Belum ada dokumen umum proyek."
        />
        {canEditDocs && (
          <ProjectDocumentsEditor
            projectId={p.id}
            projectName={p.name}
            employeeId={me.id}
            initialAttachments={generalDocuments}
          />
        )}
      </CollapsibleCard>

      <CollapsibleCard title="Riwayat & laporan" bodyClassName="flex flex-col gap-3">
        <ol className="flex flex-col">
          {[...events].reverse().map((e) => {
            const eventFiles =
              reportByPurpose.get(`report:${e.id}`) ??
              (e.action === "report" && e.month ? (reportByPurpose.get(`report:${e.month.slice(0, 7)}`) ?? []) : []);
            const hasEventAttachments = eventFiles.length > 0 || Boolean(e.link);
            return (
              <li key={e.id} className="relative border-l-2 border-slate-200 pb-4 pl-4 last:pb-0">
                <span
                  className={`absolute -left-[7px] top-1 h-3 w-3 rounded-full ring-2 ring-white ${
                    e.action === "report" ? "bg-logo-leaf" : e.action === "note" ? "bg-logo-lime" : "bg-brand-600"
                  }`}
                />
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">{e.actor?.full_name ?? "Sistem"}</span> · {describe(e)}
                </p>
                <p className="text-xs text-slate-500">{formatDateTime(e.created_at)}</p>
                {hasEventAttachments && (
                  <div className="mt-1">
                    <ModuleAttachmentList
                      attachments={eventFiles}
                      legacyUrl={e.link}
                      legacyLabel="Buka laporan ↗"
                      folderHref={`/projects/${p.id}/lampiran?bagian=report:${e.id}`}
                      compact
                    />
                  </div>
                )}
                {e.note && (
                  <MentionText
                    text={e.note}
                    people={mentionPeople}
                    className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"
                  />
                )}
              </li>
            );
          })}
        </ol>
        <NoteForm
          id={p.id}
          canReport={editor && ["execution", "harvest", "reporting", "completed"].includes(p.stage)}
          thisMonth={today.slice(0, 7)}
          employeeId={me.id}
          projectName={p.name}
          mentionPeople={mentionPeople}
        />
      </CollapsibleCard>

      <Link href={`/projects?jenis=${p.type}`} className="text-sm font-medium text-brand-700 hover:underline">
        ← Kembali ke Proyek
      </Link>
    </main>
  );
}

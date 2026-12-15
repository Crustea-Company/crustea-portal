// Kinerja investasi: ROI (proyeksi vs realisasi) serta SR dan FCR (janji RAB vs realisasi per siklus).
// Grafik SVG tanpa pustaka; dipakai halaman karyawan dan halaman investor.
// Warna: sesuai janji = brand-600, belum sesuai = amber-500 (selalu ada teks pendamping, tidak hanya warna).
import type { InvestorPerformance, RatioSeries } from "@/lib/investor-performance";
import { pct, rp } from "./Views";

const card = "flex flex-col gap-2 rounded-xl border border-slate-200 p-3";
const dec = (n: number, d = 2) => n.toFixed(d).replace(".", ",");

// ---------- ROI: cincin kemajuan ----------
function RoiRing({ perf }: { perf: InvestorPerformance }) {
  const realized = perf.roiRealized;
  const ratio = perf.progress === null ? null : Math.max(0, Math.min(1, perf.progress));
  const R = 52;
  const C = 2 * Math.PI * R;
  const negative = realized !== null && realized < 0;
  return (
    <div className={card}>
      <h3 className="text-sm font-semibold text-slate-800">ROI realisasi</h3>
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 130 130" width={120} height={120} role="img" aria-label={`ROI realisasi ${pct(realized)}`} className="shrink-0">
          <circle cx={65} cy={65} r={R} fill="none" strokeWidth={13} className="stroke-slate-100" />
          {ratio !== null && ratio > 0 && (
            <circle
              cx={65}
              cy={65}
              r={R}
              fill="none"
              strokeWidth={13}
              strokeLinecap="round"
              strokeDasharray={`${C * ratio} ${C}`}
              transform="rotate(-90 65 65)"
              className="anim-fade-in stroke-brand-600 transition-[stroke-dasharray] duration-500 ease-out"
            />
          )}
          <text x={65} y={62} textAnchor="middle" className={`text-[20px] font-bold ${negative ? "fill-red-700" : "fill-slate-900"}`}>
            {pct(realized)}
          </text>
          <text x={65} y={80} textAnchor="middle" className="fill-slate-500 text-[9px]">
            kumulatif
          </text>
        </svg>
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <p className="text-slate-600">
            Pengembalian sampai saat ini{" "}
            <span className={`font-semibold tabular-nums ${perf.realizedReturn < 0 ? "text-red-700" : "text-slate-900"}`}>{rp(perf.realizedReturn)}</span>
          </p>
          {perf.progress !== null ? (
            <p className="text-xs text-slate-500">
              Baru {pct(Math.max(0, perf.progress))} dari target ROI setahun ({pct(perf.roiProjectedYear)}). Cincin penuh = target setahun tercapai.
            </p>
          ) : (
            <p className="text-xs text-slate-500">Target ROI akan tampil bila proyek punya RAB.</p>
          )}
        </div>
      </div>
      <p className="text-xs text-slate-400">
        {perf.capitalBasis === "tidak ada"
          ? "Belum ada modal tercatat."
          : `Dihitung dari ${perf.hasInvestor ? "bagian investor atas " : ""}laba bersih (setelah bonus & zakat) dibagi ${
              perf.capitalBasis === "investor" ? "modal investor" : perf.capitalBasis === "masuk" ? "modal masuk" : "modal RAB"
            } ${rp(perf.capitalBase)}.`}
      </p>
    </div>
  );
}

function RoiProjection({ perf }: { perf: InvestorPerformance }) {
  const rows: [string, string][] =
    perf.roiProjectedYear === null
      ? []
      : [
          ["ROI per tahun", pct(perf.roiProjectedYear)],
          [perf.hasInvestor ? "Pengembalian investor per tahun" : "Laba bersih per tahun", rp(perf.plannedReturnYear ?? 0)],
          ["Balik modal", perf.paybackYears === null ? "-" : `${dec(perf.paybackYears, 1)} tahun (${Math.round(perf.paybackYears * 12)} bulan)`],
          ["Modal RAB", rp(perf.planCapital)],
          ["Siklus per tahun", String(perf.cyclesPerYear)],
        ];
  return (
    <div className={card}>
      <h3 className="text-sm font-semibold text-slate-800">Proyeksi dalam RAB</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada anggaran/target pendapatan. Isi anggaran (ambil dari RAB) agar proyeksi ROI tampil.</p>
      ) : (
        <dl className="flex flex-col divide-y divide-slate-100 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0">
              <dt className="text-slate-500">{k}</dt>
              <dd className={`text-right font-semibold tabular-nums ${k === "ROI per tahun" ? "text-lg text-brand-800" : "text-slate-900"}`}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// ---------- SR / FCR: batang realisasi per siklus + garis janji ----------
type Fmt = (n: number) => string;

function TargetBars({ title, unit, s, higherIsBetter, fmt }: { title: string; unit: string; s: RatioSeries; higherIsBetter: boolean; fmt: Fmt }) {
  const ok = (v: number) => (s.target === null ? true : higherIsBetter ? v >= s.target : v <= s.target);
  const have = s.points.filter((p) => p.value !== null);
  const W = 360;
  const H = 170;
  const pad = { top: 22, right: 12, bottom: 28, left: 12 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = Math.max(s.target ?? 0, ...have.map((p) => p.value as number), 0) * 1.2 || 1;
  const y = (v: number) => pad.top + innerH - (Math.min(v, max) / max) * innerH;
  const band = s.points.length ? innerW / s.points.length : innerW;
  const barW = Math.min(44, band * 0.6);

  const verdict =
    s.average === null || s.target === null ? null : ok(s.average) ? { text: "Sesuai janji atau lebih baik", good: true } : { text: higherIsBetter ? "Di bawah janji" : "Lebih boros dari janji", good: false };

  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        {verdict && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${verdict.good ? "bg-brand-50 text-brand-800" : "bg-amber-100 text-amber-900"}`}>{verdict.text}</span>
        )}
      </div>
      <div className="flex gap-6 text-sm">
        <div>
          <p className="text-xs text-slate-500">Janji (RAB)</p>
          <p className="text-lg font-bold tabular-nums text-slate-900">{s.target === null ? "-" : `${fmt(s.target)}${unit}`}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Realisasi{s.points.length > 1 ? " (rata-rata)" : ""}</p>
          <p className={`text-lg font-bold tabular-nums ${verdict ? (verdict.good ? "text-brand-800" : "text-amber-700") : "text-slate-900"}`}>
            {s.average === null ? "-" : `${fmt(s.average)}${unit}`}
          </p>
        </div>
      </div>
      {have.length === 0 ? (
        <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
          Belum ada realisasi. Muncul otomatis setelah jurnal mencatat siklus, ekor benih, kg pakan, dan kg panen (dengan ekor per kg).
        </p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} per siklus dibanding janji`} className="block h-auto w-full">
            <line x1={pad.left} x2={W - pad.right} y1={y(0)} y2={y(0)} className="stroke-slate-300" />
            {s.points.map((p, i) => {
              const cx = pad.left + band * i + band / 2;
              return (
                <g key={p.cycle}>
                  {p.value !== null ? (
                    <>
                      <rect
                        x={cx - barW / 2}
                        y={y(p.value)}
                        width={barW}
                        height={Math.max(1, y(0) - y(p.value))}
                        rx={4}
                        className={`anim-bar-rise ${ok(p.value) ? "fill-brand-600" : "fill-amber-500"}`}
                        style={{ animationDelay: `${Math.min(i * 45, 225)}ms`, animationFillMode: "backwards" }}
                      >
                        <title>{`Siklus ${p.cycle}: ${fmt(p.value)}${unit}`}</title>
                      </rect>
                      <text x={cx} y={y(p.value) - 5} textAnchor="middle" className="fill-slate-800 text-[11px] font-semibold">
                        {fmt(p.value)}
                        {unit}
                      </text>
                    </>
                  ) : (
                    <text x={cx} y={y(0) - 6} textAnchor="middle" className="fill-slate-400 text-[10px]">
                      belum ada data
                    </text>
                  )}
                  <text x={cx} y={H - 9} textAnchor="middle" className="fill-slate-500 text-[10px]">
                    Siklus {p.cycle}
                  </text>
                </g>
              );
            })}
            {s.target !== null && (
              <g>
                <line x1={pad.left} x2={W - pad.right} y1={y(s.target)} y2={y(s.target)} strokeDasharray="5 4" strokeWidth={1.5} className="stroke-slate-700" />
                <text x={W - pad.right} y={y(s.target) - 4} textAnchor="end" className="fill-slate-700 text-[10px] font-semibold">
                  Janji {fmt(s.target)}
                  {unit}
                </text>
              </g>
            )}
          </svg>
          <p className="flex flex-wrap gap-x-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" aria-hidden />
              Sesuai janji
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" aria-hidden />
              Belum sesuai janji
            </span>
            <span>{higherIsBetter ? "Makin tinggi makin baik" : "Makin rendah makin baik"}</span>
          </p>
        </>
      )}
    </div>
  );
}

export default function PerformanceSection({ perf }: { perf: InvestorPerformance }) {
  const hasAnything = perf.roiProjectedYear !== null || perf.roiRealized !== null || perf.sr.target !== null || perf.fcr.target !== null || perf.sr.points.length > 0;
  if (!hasAnything) return null;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <h2 className="font-semibold text-slate-900">Kinerja investasi</h2>
        <p className="text-xs text-slate-500">ROI, survival rate (SR), dan FCR: yang dijanjikan di RAB dibanding yang terealisasi.</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <RoiRing perf={perf} />
        <RoiProjection perf={perf} />
        <TargetBars title="Survival rate (SR)" unit="%" s={scale100(perf.sr)} higherIsBetter fmt={(n) => String(Math.round(n * 10) / 10).replace(".", ",")} />
        <TargetBars title="Feed conversion ratio (FCR)" unit="" s={perf.fcr} higherIsBetter={false} fmt={(n) => dec(n, 2)} />
      </div>
    </section>
  );
}

// SR disimpan 0-1; tampil dalam persen.
function scale100(s: RatioSeries): RatioSeries {
  const k = (v: number | null) => (v === null ? null : v * 100);
  return { target: k(s.target), average: k(s.average), latest: k(s.latest), points: s.points.map((p) => ({ cycle: p.cycle, value: k(p.value) })) };
}

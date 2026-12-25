// Kerangka skeleton generik untuk transisi antar-halaman agar terasa instan di HP maupun desktop.
export default function PageSkeleton({
  label,
  maxWidth = "max-w-5xl",
  stats = 4,
  rows = 5,
}: {
  label: string;
  maxWidth?: string;
  stats?: 0 | 2 | 3 | 4;
  rows?: number;
}) {
  const statGrid =
    stats === 2
      ? "grid-cols-2"
      : stats === 3
        ? "grid-cols-2 sm:grid-cols-3"
        : "grid-cols-2 sm:grid-cols-4";

  return (
    <main
      className={`anim-fade-in mx-auto flex ${maxWidth} flex-col gap-4 px-4 py-6`}
      aria-busy="true"
      aria-label={label}
    >
      {/* Header halaman */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
          <div className="h-7 w-48 animate-pulse rounded-lg bg-slate-200" />
        </div>
        <div className="h-9 w-32 animate-pulse rounded-xl bg-slate-200" />
      </div>

      {/* Kartu ringkasan / KPI */}
      {stats > 0 && (
        <div className={`grid gap-2.5 ${statGrid}`}>
          {Array.from({ length: stats }).map((_, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="h-3 w-20 animate-pulse rounded bg-slate-200" />
              <div className="h-6 w-24 animate-pulse rounded bg-slate-200" />
              <div className="h-2.5 w-28 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      )}

      {/* Bilah pencarian & filter */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap gap-2">
          <div className="h-10 min-w-[180px] flex-1 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-10 w-28 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-10 w-24 animate-pulse rounded-xl bg-slate-100" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-7 w-20 animate-pulse rounded-full bg-slate-100" />
          ))}
        </div>
      </div>

      {/* Daftar kartu */}
      <div className="flex flex-col gap-2.5">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
          >
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <div className="h-4 w-16 animate-pulse rounded-full bg-slate-100" />
                <div className="h-4 w-20 animate-pulse rounded-full bg-brand-50" />
              </div>
              <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="h-6 w-14 shrink-0 animate-pulse rounded-full bg-slate-100" />
          </div>
        ))}
      </div>
    </main>
  );
}

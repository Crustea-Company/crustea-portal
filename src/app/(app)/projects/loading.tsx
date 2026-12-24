// Kerangka khusus halaman Proyek & Tugas agar langsung tampil menyerupai tata letak kerjanya.
export default function ProjectsLoading() {
  return (
    <main
      className="anim-fade-in mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-6"
      aria-busy="true"
      aria-label="Memuat Proyek dan Tugas"
    >
      {/* Bar judul & tab */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="h-7 w-48 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-3.5 w-64 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="h-9 w-36 animate-pulse rounded-lg bg-slate-200" />
      </div>

      {/* Layout sidebar kiri (desktop) + papan tugas kanan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
        {/* Daftar proyek */}
        <aside className="hidden flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 lg:flex">
          <div className="h-4 w-24 animate-pulse rounded bg-slate-200" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-9 w-full animate-pulse rounded-lg bg-slate-100" />
          ))}
        </aside>

        {/* Area kerja utama */}
        <section className="flex flex-col gap-3">
          {/* Bar filter 1 baris */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="h-9 min-w-[180px] flex-1 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-9 w-32 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-9 w-32 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-100" />
          </div>

          {/* Kartu tugas */}
          <div className="flex flex-col gap-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-1 flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <div className="h-5 w-16 animate-pulse rounded-full bg-slate-100" />
                    <div className="h-5 w-20 animate-pulse rounded-full bg-brand-50" />
                  </div>
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-48 animate-pulse rounded bg-slate-100" />
                </div>
                <div className="h-7 w-20 shrink-0 animate-pulse rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

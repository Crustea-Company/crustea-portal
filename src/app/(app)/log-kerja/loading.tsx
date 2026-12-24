// Kerangka khusus halaman Log Kerja agar langsung tampil menyerupai isi aslinya saat memuat data.
export default function LogKerjaLoading() {
  return (
    <main
      className="anim-fade-in mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6"
      aria-busy="true"
      aria-label="Memuat Log Kerja"
    >
      {/* Judul */}
      <div className="h-8 w-36 animate-pulse rounded-lg bg-slate-200" />

      {/* Ringkasan minggu & periode */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4">
            <div className="h-3.5 w-28 animate-pulse rounded bg-slate-200" />
            <div className="h-7 w-24 animate-pulse rounded bg-slate-200" />
            <div className="h-2 w-full animate-pulse rounded-full bg-slate-100" />
            <div className="h-3 w-40 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      {/* Form Catat pekerjaan */}
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="h-5 w-36 animate-pulse rounded bg-slate-200" />
        <div className="h-10 w-full animate-pulse rounded-xl bg-brand-50" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <div className="h-11 w-full animate-pulse rounded-lg bg-slate-100" />
          <div className="h-11 w-48 animate-pulse rounded-lg bg-slate-100" />
        </div>
        <div className="h-16 w-full animate-pulse rounded-lg bg-slate-100" />
        <div className="h-11 w-full animate-pulse rounded-lg bg-slate-200" />
      </section>

      {/* Daftar Log saya */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="h-5 w-24 animate-pulse rounded bg-slate-200" />
          <div className="h-9 w-48 animate-pulse rounded-lg bg-slate-200" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-1 flex-col gap-2">
              <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="h-6 w-16 shrink-0 animate-pulse rounded-full bg-slate-100" />
          </div>
        ))}
      </section>
    </main>
  );
}

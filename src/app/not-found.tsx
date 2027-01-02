import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-[70vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <p className="text-sm font-bold text-brand-700">404</p>
        <h1 className="mt-1 text-lg font-bold text-slate-900">Halaman tidak ditemukan</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Tautan yang Anda buka mungkin sudah dipindahkan, dihapus, atau alamatnya keliru.
        </p>
        <div className="mt-6 flex justify-center">
          <Link
            href="/"
            className="rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    </main>
  );
}

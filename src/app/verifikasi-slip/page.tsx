import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import AuthCard from "@/components/AuthCard";
import { createServiceClient } from "@/lib/supabase/service";
import { clientIp } from "@/lib/client-ip";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata: Metadata = {
  title: "Verifikasi Slip Gaji - Crustea",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Verified = {
  name: string;
  job_title: string | null;
  dept_name: string | null;
  period_month: string;
  net: number;
  published_at: string;
};

type Result = { ok: true; slip: Verified } | { ok: false; message: string };

const monthLabel = (periodMonth: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${periodMonth}T00:00:00Z`),
  );

async function verify(code: string): Promise<Result> {
  const sb = createServiceClient();
  if (!sb) return { ok: false, message: "Verifikasi belum diaktifkan di server. Hubungi Crustea." };
  const client = clientIp(await headers());
  const { data, error } = await sb.rpc("verify_payslip", { p_code: code.slice(0, 40), p_client: client });
  if (error) {
    if (error.message.includes("Terlalu banyak")) return { ok: false, message: error.message };
    console.error("verify_payslip:", error.message);
    return { ok: false, message: "Verifikasi sedang tidak bisa dilakukan. Coba lagi beberapa saat." };
  }
  if (!data) {
    return {
      ok: false,
      message: "Kode tidak dikenal atau slip sudah ditarik. Slip dengan kode ini TIDAK bisa dipastikan keasliannya.",
    };
  }
  return { ok: true, slip: data as Verified };
}

// Halaman publik (tanpa login) untuk mengecek keaslian slip gaji Crustea lewat kode/QR di slip.
// Hanya menampilkan data ringkas dari database; pemeriksa mencocokkannya dengan slip yang dipegang.
export default async function VerifySlipPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const submitted = "kode" in sp;
  const raw = sp.kode;
  const code = (typeof raw === "string" ? raw : "").trim();
  const res: Result | null = code
    ? await verify(code)
    : submitted
      ? { ok: false, message: "Masukkan kode verifikasi slip gaji terlebih dahulu." }
      : null;

  return (
    <AuthCard title="Verifikasi Slip Gaji" subtitle="PT Eco Karya Teknologi (Crustea Indonesia)">
      {res?.ok ? (
        <div className="flex flex-col gap-4 text-white">
          <p className="rounded-xl bg-logo-lime/90 px-3 py-2 text-center font-semibold text-brand-950">
            Slip gaji ASLI, diterbitkan Crustea
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-white/70">Nama</dt>
            <dd className="min-w-0 break-words font-semibold">{res.slip.name}</dd>
            <dt className="text-white/70">Jabatan</dt>
            <dd className="min-w-0 break-words">{res.slip.job_title || "-"}</dd>
            <dt className="text-white/70">Departemen</dt>
            <dd className="min-w-0 break-words">{res.slip.dept_name || "-"}</dd>
            <dt className="text-white/70">Bulan</dt>
            <dd className="min-w-0 break-words">{monthLabel(res.slip.period_month)}</dd>
            <dt className="text-white/70">Take Home Pay</dt>
            <dd className="min-w-0 break-words text-lg font-bold">Rp{formatNumber(Number(res.slip.net))}</dd>
            <dt className="text-white/70">Diterbitkan</dt>
            <dd className="min-w-0 break-words">{formatDateTime(res.slip.published_at)} WIB</dd>
          </dl>
          <p className="text-xs text-white/70">
            Cocokkan data di atas dengan slip yang Anda terima. Bila ada yang berbeda (mis. nama atau Take Home Pay),
            slip tersebut telah diubah dan tidak sah.
          </p>
          <a href="/verifikasi-slip" className="text-center text-sm text-white/80 underline underline-offset-2">
            Cek kode lain
          </a>
        </div>
      ) : (
        <form action="/verifikasi-slip" noValidate className="flex flex-col gap-4">
          <label className="flex flex-col gap-2 text-sm font-medium text-white/90">
            Kode verifikasi di slip
            <input
              name="kode"
              maxLength={25}
              defaultValue={code}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX"
              className="w-full rounded-xl border border-white/20 bg-white/90 px-3.5 py-3 text-center font-mono text-base tracking-wide text-slate-900 outline-none focus:ring-2 focus:ring-logo-lime sm:px-4 sm:text-lg sm:tracking-wider"
            />
          </label>
          {res && !res.ok && (
            <p role="alert" className="rounded-xl border border-red-300/35 bg-red-500/20 px-3 py-2 text-sm text-white">
              {res.message}
            </p>
          )}
          <button
            type="submit"
            className="rounded-xl bg-logo-lime px-4 py-3 font-semibold text-brand-950 hover:brightness-95"
          >
            Periksa
          </button>
          <p className="text-center text-xs text-white/60">
            Kode tercetak di bagian bawah slip gaji, di samping QR. Halaman ini hanya menampilkan data ringkas slip.
          </p>
          <Link
            href="/login"
            className="text-center text-xs font-medium text-white/75 underline-offset-4 hover:text-logo-lime hover:underline"
          >
            Kembali ke halaman masuk →
          </Link>
        </form>
      )}
    </AuthCard>
  );
}

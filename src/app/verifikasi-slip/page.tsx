import type { Metadata } from "next";
import { headers } from "next/headers";
import AuthCard from "@/components/AuthCard";
import { createServiceClient } from "@/lib/supabase/service";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata: Metadata = {
  title: "Verifikasi slip gaji - Crustea",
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
  const h = await headers();
  const client = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim() || "tanpa-ip";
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
  const raw = (await searchParams).kode;
  const code = (typeof raw === "string" ? raw : "").trim();
  const res = code ? await verify(code) : null;

  return (
    <AuthCard title="Verifikasi Slip Gaji" subtitle="PT Eco Karya Teknologi (Crustea Indonesia)">
      {res?.ok ? (
        <div className="flex flex-col gap-4 text-white">
          <p className="rounded-xl bg-logo-lime/90 px-3 py-2 text-center font-semibold text-brand-950">
            Slip gaji ASLI, diterbitkan Crustea
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-white/70">Nama</dt>
            <dd className="font-semibold">{res.slip.name}</dd>
            <dt className="text-white/70">Jabatan</dt>
            <dd>{res.slip.job_title || "-"}</dd>
            <dt className="text-white/70">Departemen</dt>
            <dd>{res.slip.dept_name || "-"}</dd>
            <dt className="text-white/70">Bulan</dt>
            <dd>{monthLabel(res.slip.period_month)}</dd>
            <dt className="text-white/70">Take Home Pay</dt>
            <dd className="text-lg font-bold">Rp{formatNumber(Number(res.slip.net))}</dd>
            <dt className="text-white/70">Diterbitkan</dt>
            <dd>{formatDateTime(res.slip.published_at)} WIB</dd>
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
        <form action="/verifikasi-slip" className="flex flex-col gap-4">
          <label className="flex flex-col gap-2 text-sm font-medium text-white/90">
            Kode verifikasi di slip
            <input
              name="kode"
              required
              defaultValue={code}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX"
              className="w-full rounded-xl border border-white/20 bg-white/90 px-4 py-3 text-center font-mono text-lg tracking-wider text-slate-900 outline-none focus:ring-2 focus:ring-logo-lime"
            />
          </label>
          {res && !res.ok && <p className="rounded-xl bg-red-500/20 px-3 py-2 text-sm text-white">{res.message}</p>}
          <button
            type="submit"
            className="rounded-xl bg-logo-lime px-4 py-3 font-semibold text-brand-950 hover:brightness-95"
          >
            Periksa
          </button>
          <p className="text-center text-xs text-white/60">
            Kode tercetak di bagian bawah slip gaji, di samping QR. Halaman ini hanya menampilkan data ringkas slip.
          </p>
        </form>
      )}
    </AuthCard>
  );
}

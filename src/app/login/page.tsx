"use client";

import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AuthCard from "@/components/AuthCard";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function friendlyLoginError(err: { status?: number; message: string }): string {
  const msg = err.message ?? "";
  if (err.status === 429 || /rate limit|too many requests|after \d+ seconds?/i.test(msg)) {
    const seconds = msg.match(/after (\d+) seconds?/i)?.[1];
    return seconds
      ? `Tautan untuk email ini baru saja diminta. Tunggu ${seconds} detik lalu coba lagi.`
      : "Batas pengiriman tautan masuk per jam sudah tercapai. Coba lagi sekitar 1 jam lagi.";
  }
  if (/invalid email|unable to validate email/i.test(msg)) {
    return "Format alamat email belum valid. Periksa kembali penulisan email Anda.";
  }
  if (/fetch|network|failed to fetch|load failed/i.test(msg)) {
    return "Koneksi gagal. Periksa sinyal internet Anda lalu coba lagi.";
  }
  if (/signups not allowed|user not found/i.test(msg)) {
    return "Alamat email ini belum terdaftar untuk masuk ke Portal Crustea. Hubungi Corporate Affairs.";
  }
  return "Gagal mengirim tautan masuk. Periksa alamat email Anda atau coba beberapa saat lagi.";
}

function LoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "link"
      ? "Tautan masuk tidak valid atau sudah kedaluwarsa. Silakan minta tautan baru."
      : searchParams.get("error") === "sesi"
        ? "Sesi masuk Anda telah berakhir. Silakan minta tautan masuk baru."
        : null,
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Masukkan alamat email terlebih dahulu.");
      return;
    }
    if (!EMAIL_RE.test(trimmed)) {
      setError("Format alamat email belum valid. Periksa kembali penulisan email Anda.");
      return;
    }

    setSending(true);
    setError(null);

    // Kunci Supabase ditanam saat build. Kalau kosong (mis. build Docker tanpa build-arg),
    // tampilkan pesan, jangan macet di "Mengirim...".
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
      setSending(false);
      setError("Aplikasi belum tersambung ke database (pengaturan server belum lengkap). Hubungi admin/TechOps.");
      return;
    }

    let authError: { status?: number; message: string } | null = null;
    try {
      const supabase = createClient();
      ({ error: authError } = await supabase.auth.signInWithOtp({
        email: trimmed,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      }));
    } catch (err) {
      authError = { message: err instanceof Error ? err.message : "network error" };
    }

    setSending(false);
    if (authError) {
      console.error("signInWithOtp:", authError.status, authError.message);
      setError(friendlyLoginError(authError));
      return;
    }
    setSentTo(trimmed);
  }

  if (sentTo) {
    return (
      <div className="flex flex-col items-center gap-3 text-center text-white">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-logo-lime/20 text-logo-lime">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path d="m5 12 5 5L20 7" />
          </svg>
        </div>
        <p className="text-lg font-semibold">Cek email Anda</p>
        <p className="text-sm text-white/80">
          Tautan masuk sudah dikirim ke <strong className="break-all text-white">{sentTo}</strong>. Buka email itu di
          perangkat yang sama, lalu klik tautannya.
        </p>
        <button
          type="button"
          onClick={() => setSentTo(null)}
          className="mt-2 text-sm font-medium text-logo-lime underline underline-offset-4"
        >
          Pakai email lain
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor="email" className="text-sm font-semibold text-white">
          Email
        </label>
        <div className="relative">
          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white/60"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            aria-hidden
          >
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Masukkan email"
            className="w-full rounded-xl border border-white/20 bg-white/10 py-3.5 pl-12 pr-4 text-base text-white outline-none placeholder:text-white/50 focus:border-logo-lime focus:ring-2 focus:ring-logo-lime/30"
          />
        </div>
        <p className="text-xs text-white/60">Tanpa kata sandi: kami kirim tautan masuk ke email Anda.</p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-red-300/40 bg-red-500/15 px-3 py-2 text-sm text-red-100">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={sending}
        className="flex items-center justify-center gap-2 rounded-xl bg-logo-lime px-4 py-3.5 text-base font-bold tracking-wide text-brand-950 shadow-lg transition hover:brightness-95 disabled:opacity-60"
      >
        {sending ? "Mengirim..." : "Kirim tautan masuk"}
        {!sending && (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        )}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthCard title="Selamat Datang" subtitle="Masuk untuk melanjutkan ke Portal Crustea">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}

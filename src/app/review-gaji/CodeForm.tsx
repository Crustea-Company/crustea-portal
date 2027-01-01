"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { enterReviewCode, type EnterState } from "./actions";

export default function CodeForm({
  notice,
  period,
}: {
  notice: string | null;
  period: string;
}) {
  const [state, action, pending] = useActionState<EnterState, FormData>(enterReviewCode, null);
  const [code, setCode] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const message = clientError ?? state?.message ?? notice;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    const trimmed = code.trim();
    if (!trimmed) {
      e.preventDefault();
      setClientError("Masukkan kode akses review gaji terlebih dahulu.");
      return;
    }
    setClientError(null);
    if (trimmed !== code) setCode(trimmed);
  }

  return (
    <form action={action} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {period && <input type="hidden" name="periode" value={period} />}
      <label className="flex flex-col gap-2 text-sm font-medium text-white/90">
        Kode akses review gaji
        <input
          name="code"
          required
          maxLength={25}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            if (clientError) setClientError(null);
          }}
          onBlur={() => setCode((v) => v.trim())}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXXX-XXXXX-XXXXX"
          className="w-full rounded-xl border border-white/20 bg-white/90 px-3.5 py-3 text-center font-mono text-base tracking-wide text-slate-900 outline-none focus:ring-2 focus:ring-logo-lime sm:px-4 sm:text-lg sm:tracking-wider"
        />
      </label>
      {message && (
        <p role="alert" className="rounded-xl border border-red-300/35 bg-red-500/20 px-3 py-2 text-sm text-white">
          {message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-xl bg-logo-lime px-4 py-3 font-semibold text-brand-950 hover:brightness-95 disabled:opacity-60"
      >
        {pending ? "Memeriksa…" : "Buka Review Gaji"}
      </button>
      <p className="text-center text-xs text-white/60">
        Masukkan kode akses dari tim HR / Admin, atau masuk terlebih dahulu ke Portal Crustea.
      </p>
      <Link
        href="/login"
        className="text-center text-xs font-medium text-logo-lime underline-offset-4 hover:underline"
      >
        Masuk lewat Portal Crustea →
      </Link>
    </form>
  );
}

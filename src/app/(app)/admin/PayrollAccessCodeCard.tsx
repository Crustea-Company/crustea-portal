"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import CollapsibleCard from "@/components/CollapsibleCard";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  PAYROLL_ACCESS_MODE_LABEL,
  type PayrollAccessCodeInfo,
  type PayrollAccessMode,
} from "@/lib/payroll";
import { createPayrollAccessCode, revokePayrollAccessCode } from "./actions";

const inputClass =
  "rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export default function PayrollAccessCodeCard({
  codes,
  period,
}: {
  codes: PayrollAccessCodeInfo[];
  period: string;
}) {
  const router = useRouter();
  const [label, setLabel] = useState("CEO - Mba Nafi'ah");
  const [accessMode, setAccessMode] = useState<PayrollAccessMode>("review");
  const [expiresOn, setExpiresOn] = useState("");
  const [newCode, setNewCode] = useState<{ code: string; mode: PayrollAccessMode } | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const activeCodes = codes.filter((c) => !c.revokedAt);
  const revokedCodes = codes.filter((c) => c.revokedAt);

  const create = () => {
    if (accessMode === "review") {
      if (
        !confirm(
          `Buat kode akses berizin penuh "Review & setujui (CEO)" untuk "${label.trim()}"? Pemegang kode dapat mengubah catatan, penyesuaian, dan menyetujui rekap gaji.`,
        )
      ) {
        return;
      }
    }
    start(async () => {
      const res = await createPayrollAccessCode({ label, expiresOn: expiresOn || null, accessMode });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok && res.code) {
        setNewCode({ code: res.code, mode: accessMode });
        setCopied(false);
        router.refresh();
      }
    });
  };

  const revoke = (id: string) =>
    start(async () => {
      const res = await revokePayrollAccessCode(id);
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });

  const copyShareText = async () => {
    if (!newCode) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "https://internal.crustea.id";
    const text = `Link Review Gaji (${PAYROLL_ACCESS_MODE_LABEL[newCode.mode]}):\n${origin}/review-gaji?periode=${period}\n\nKode akses: ${newCode.code}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Abaikan bila izin clipboard ditolak.
    }
  };

  return (
    <CollapsibleCard
      title="Akses Review CEO (/review-gaji)"
      size="sm"
      actions={
        <Link
          href={`/review-gaji?periode=${period}`}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          Buka halaman review →
        </Link>
      }
      bodyClassName="flex flex-col gap-3 text-sm"
    >
      <p className="text-xs text-slate-600">
        CEO dapat membuka <span className="font-mono text-slate-800">/review-gaji</span> langsung jika sedang login
        sebagai CEO, atau tanpa login menggunakan kode akses di bawah ini. Satu kode bisa membuka semua periode;
        perubahan catatan/penyesuaian hanya aktif pada periode yang slipnya belum diterbitkan.
      </p>

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="code-label" className="text-xs font-medium text-slate-600">
            Label kode
          </label>
          <input
            id="code-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={80}
            placeholder="mis. CEO - Mba Nafi'ah"
            className={`${inputClass} w-52`}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="code-mode" className="text-xs font-medium text-slate-600">
            Hak akses
          </label>
          <SearchableSelect
            id="code-mode"
            ariaLabel="Hak akses kode"
            searchable={false}
            value={accessMode}
            onChange={(v) => setAccessMode(v as PayrollAccessMode)}
            className={inputClass}
            options={[
              { value: "review", label: "Review & setujui (CEO)" },
              { value: "read_only", label: "Hanya baca (mis. Finance)" },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="code-expires" className="text-xs font-medium text-slate-600">
            Kedaluwarsa (opsional)
          </label>
          <input
            id="code-expires"
            type="date"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
            className={inputClass}
          />
          <DatePreview value={expiresOn} compact />
        </div>
        <button
          type="button"
          onClick={create}
          disabled={pending || !label.trim()}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40 ${
            accessMode === "review"
              ? "bg-amber-600 hover:bg-amber-700"
              : "bg-brand-700 hover:bg-brand-800"
          }`}
        >
          {pending ? "Membuat..." : "Buat kode baru"}
        </button>
      </div>

      {accessMode === "review" && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Perhatian: Mode <strong>Review &amp; setujui (CEO)</strong> memberi izin mengubah catatan/penyesuaian dan
          menyetujui rekap gaji tanpa login. Pilih <strong>Hanya baca</strong> jika hanya untuk melihat rekap.
        </p>
      )}

      {newCode && (
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-xs text-brand-900">
          <p className="font-semibold">
            Kode akses baru ({PAYROLL_ACCESS_MODE_LABEL[newCode.mode]}) — salin sekarang, tidak akan tampil lagi:
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-white px-3 py-1.5 font-mono text-sm font-bold tracking-wider text-slate-900 ring-1 ring-brand-200">
              {newCode.code}
            </code>
            <button
              type="button"
              onClick={copyShareText}
              className="rounded-lg bg-brand-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-900"
            >
              {copied ? "Tersalin!" : "Salin link & kode"}
            </button>
          </div>
        </div>
      )}

      {msg && <p className={`text-xs ${msg.ok ? "text-brand-700" : "text-red-700"}`}>{msg.text}</p>}

      {activeCodes.length === 0 ? (
        <p className="text-xs text-slate-500">Belum ada kode akses aktif.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {activeCodes.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                  <span>{c.label}</span>
                  <span className="font-mono text-slate-500">(…{c.codeHint})</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      c.accessMode === "read_only"
                        ? "bg-slate-200 text-slate-700"
                        : "bg-brand-100 text-brand-800"
                    }`}
                  >
                    {PAYROLL_ACCESS_MODE_LABEL[c.accessMode]}
                  </span>
                </p>
                <p className="text-slate-500">
                  Dibuat {formatDateTime(c.createdAt)}
                  {c.expiresOn ? ` · berlaku s.d. ${formatDate(c.expiresOn)}` : " · tanpa batas waktu"}
                  {c.lastUsedAt ? ` · terakhir dipakai ${formatDateTime(c.lastUsedAt)} (${c.useCount}x)` : " · belum dipakai"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => revoke(c.id)}
                disabled={pending}
                className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
              >
                Cabut
              </button>
            </li>
          ))}
        </ul>
      )}

      {revokedCodes.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer font-medium hover:text-slate-700">
            Kode dicabut ({revokedCodes.length})
          </summary>
          <ul className="mt-1.5 flex flex-col gap-1 pl-2">
            {revokedCodes.map((c) => (
              <li key={c.id}>
                {c.label} (…{c.codeHint}) · dicabut {c.revokedAt ? formatDateTime(c.revokedAt) : "-"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </CollapsibleCard>
  );
}

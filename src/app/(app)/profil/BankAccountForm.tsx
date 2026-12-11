"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  ACCOUNT_HOLDER_MAX,
  ACCOUNT_NUMBER_MAX,
  BANK_NAME_MAX,
  COMMON_BANKS,
  type BankAccountLite,
} from "@/lib/bank-account";
import { deleteMyBankAccount, saveMyBankAccount } from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";

export default function BankAccountForm({
  initial,
  defaultHolder,
  ready,
}: {
  initial: BankAccountLite | null;
  defaultHolder: string;
  ready: boolean;
}) {
  const router = useRouter();
  const [bankName, setBankName] = useState(initial?.bank_name ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.account_number ?? "");
  const [accountHolder, setAccountHolder] = useState(initial?.account_holder ?? defaultHolder);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveMyBankAccount({
        bank_name: bankName,
        account_number: accountNumber,
        account_holder: accountHolder,
      });
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  };

  const onDelete = () => {
    if (!window.confirm("Hapus data rekening bank dari profil Anda?")) return;
    setMsg(null);
    start(async () => {
      const res = await deleteMyBankAccount();
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) {
        setBankName("");
        setAccountNumber("");
        setAccountHolder(defaultHolder);
        router.refresh();
      }
    });
  };

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <h2 className="font-semibold text-slate-900">Rekening bank saya</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          Otomatis tampil untuk tim Finance saat pencairan reimburse dan di Rekap Gaji. Data ini privat: hanya bisa
          dilihat oleh Anda, tim Finance &amp; Accounting, dan Admin.
        </p>
      </div>

      {!ready ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Fitur penyimpanan rekening menunggu migrasi <span className="font-mono">092</span> dijalankan di Supabase.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Nama bank / e-wallet
              <input
                type="text"
                required
                list="common-banks-list"
                maxLength={BANK_NAME_MAX}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Contoh: BCA, Mandiri, BRI, BSI"
                className={inputClass}
              />
              <datalist id="common-banks-list">
                {COMMON_BANKS.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </label>

            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              Nomor rekening
              <input
                type="text"
                required
                inputMode="numeric"
                maxLength={ACCOUNT_NUMBER_MAX}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="Contoh: 1234567890"
                className={`${inputClass} font-mono`}
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Atas nama (sesuai buku tabungan)
            <input
              type="text"
              required
              maxLength={ACCOUNT_HOLDER_MAX}
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              placeholder="Nama lengkap pemilik rekening"
              className={inputClass}
            />
          </label>

          {msg && (
            <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-700"}`}>
              {msg.text}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {pending ? "Menyimpan..." : initial ? "Perbarui rekening" : "Simpan rekening"}
            </button>
            {initial && (
              <button
                type="button"
                disabled={pending}
                onClick={onDelete}
                className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
              >
                Hapus
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

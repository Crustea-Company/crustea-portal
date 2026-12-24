"use client";

import { useState, useTransition } from "react";
import SearchableSelect from "@/components/SearchableSelect";
import { formatDateTime } from "@/lib/format";
import { WA_MODULE_LABEL, type WaChannelRow } from "@/lib/wa-digest";
import type { WahaGroup, WahaSessionStatus } from "@/lib/waha";
import {
  flushWaNowAction,
  refreshWahaGroupsAction,
  retryFailedWaOutbox,
  saveWaChannel,
  sendWaBriefTestAction,
  sendWaTestMessage,
} from "./whatsapp-actions";

export type WaOutboxViewRow = {
  id: number;
  dept_code: string;
  module: string;
  title: string;
  actor_name: string | null;
  status: string;
  attempts: number;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};

type Props = {
  departments: { code: string; name: string }[];
  channels: WaChannelRow[];
  outbox: WaOutboxViewRow[];
  initialStatus: WahaSessionStatus;
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  WORKING: { label: "Terhubung", cls: "bg-brand-100 text-brand-800" },
  SCAN_QR_CODE: { label: "Perlu Scan QR", cls: "bg-amber-100 text-amber-800" },
  STARTING: { label: "Sedang menyala…", cls: "bg-sky-100 text-sky-800" },
  STOPPED: { label: "Berhenti", cls: "bg-red-100 text-red-800" },
  FAILED: { label: "Gangguan", cls: "bg-red-100 text-red-800" },
  UNREACHABLE: { label: "Tidak terjangkau", cls: "bg-red-100 text-red-800" },
  NOT_CONFIGURED: { label: "Belum diatur di server", cls: "bg-slate-200 text-slate-700" },
};

const OUTBOX_BADGE: Record<string, { label: string; cls: string }> = {
  sent: { label: "Terkirim", cls: "bg-brand-100 text-brand-800" },
  pending: { label: "Menunggu", cls: "bg-amber-100 text-amber-800" },
  processing: { label: "Mengirim…", cls: "bg-sky-100 text-sky-800" },
  failed: { label: "Gagal", cls: "bg-red-100 text-red-800" },
  skipped: { label: "Dilewati", cls: "bg-slate-100 text-slate-600" },
};

type RowDraft = {
  group_id: string;
  group_name: string;
  enabled: boolean;
  show_amount: boolean;
  brief_enabled: boolean;
};

export default function WhatsAppManager({ departments, channels, outbox, initialStatus }: Props) {
  const [status, setStatus] = useState<WahaSessionStatus>(initialStatus);
  const [groups, setGroups] = useState<WahaGroup[]>([]);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [rowMsg, setRowMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [drafts, setDrafts] = useState<Record<string, RowDraft>>(() => {
    const map: Record<string, RowDraft> = {};
    const byDept = new Map(channels.map((c) => [c.dept_code, c]));
    for (const d of departments) {
      const ch = byDept.get(d.code);
      map[d.code] = {
        group_id: ch?.group_id ?? "",
        group_name: ch?.group_name ?? "",
        enabled: ch?.enabled ?? false,
        show_amount: ch?.show_amount ?? (d.code === "FA" || d.code === "MGT"),
        brief_enabled: ch?.brief_enabled ?? true,
      };
    }
    return map;
  });

  const savedByDept = new Map(channels.map((c) => [c.dept_code, c]));
  const statusInfo = STATUS_BADGE[status.status] ?? { label: status.status, cls: "bg-slate-100 text-slate-700" };
  const pendingCount = outbox.filter((o) => o.status === "pending").length;
  const failedCount = outbox.filter((o) => o.status === "failed").length;

  function patchDraft(code: string, patch: Partial<RowDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [code]: {
        ...(prev[code] ?? { group_id: "", group_name: "", enabled: false, show_amount: false, brief_enabled: true }),
        ...patch,
      },
    }));
  }

  function handleRefreshGroups() {
    setBanner(null);
    setBusyKey("refresh");
    startTransition(async () => {
      const res = await refreshWahaGroupsAction();
      setStatus(res.status);
      if (res.groups.length > 0) setGroups(res.groups);
      setBanner({ ok: res.ok, text: res.message });
      setBusyKey(null);
    });
  }

  function handleFlushNow() {
    setBanner(null);
    setBusyKey("flush");
    startTransition(async () => {
      const res = await flushWaNowAction();
      setBanner({ ok: res.ok, text: res.message });
      setBusyKey(null);
    });
  }

  function handleRetryAll() {
    setBanner(null);
    setBusyKey("retry-all");
    startTransition(async () => {
      const res = await retryFailedWaOutbox();
      setBanner({ ok: res.ok, text: res.message });
      setBusyKey(null);
    });
  }

  function handleRetryOne(id: number) {
    setBanner(null);
    setBusyKey(`retry-${id}`);
    startTransition(async () => {
      const res = await retryFailedWaOutbox(id);
      setBanner({ ok: res.ok, text: res.message });
      setBusyKey(null);
    });
  }

  function handleSave(code: string) {
    const d = drafts[code];
    if (!d) return;
    setBusyKey(`save-${code}`);
    startTransition(async () => {
      const res = await saveWaChannel({ dept_code: code, ...d });
      setRowMsg((prev) => ({ ...prev, [code]: { ok: res.ok, text: res.message } }));
      setBusyKey(null);
    });
  }

  function handleTest(code: string) {
    setBusyKey(`test-${code}`);
    startTransition(async () => {
      const res = await sendWaTestMessage(code);
      setRowMsg((prev) => ({ ...prev, [code]: { ok: res.ok, text: res.message } }));
      setBusyKey(null);
    });
  }

  function handleBriefTest(code: string, slot: "morning" | "afternoon") {
    setBusyKey(`brief-${slot}-${code}`);
    startTransition(async () => {
      const res = await sendWaBriefTestAction(code, slot);
      setRowMsg((prev) => ({ ...prev, [code]: { ok: res.ok, text: res.message } }));
      setBusyKey(null);
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Status Koneksi WAHA */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-slate-900">Koneksi Bot WhatsApp (WAHA)</h3>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusInfo.cls}`}>
                {statusInfo.label}
              </span>
            </div>
            {status.ok ? (
              <p className="mt-1 text-xs text-slate-600">
                Sesi <span className="font-medium text-slate-800">{status.session}</span>
                {status.phone ? ` · Nomor +${status.phone}` : ""}
                {status.pushName ? ` (${status.pushName})` : ""}
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-600">
                {status.error ??
                  "Belum terhubung ke server WAHA. Setelah Vio memasang container WAHA dan mengisi WAHA_URL di server, klik tombol di kanan untuk memuat daftar grup."}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRefreshGroups}
              disabled={isPending}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {busyKey === "refresh" ? "Memuat grup…" : "Ambil daftar grup WA"}
            </button>
            <button
              type="button"
              onClick={handleFlushNow}
              disabled={isPending || !status.configured}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busyKey === "flush" ? "Mengirim…" : `Kirim antrean sekarang${pendingCount > 0 ? ` (${pendingCount})` : ""}`}
            </button>
          </div>
        </div>

        {banner && (
          <p
            className={`mt-3 rounded-lg px-3 py-2 text-xs ${
              banner.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-800"
            }`}
          >
            {banner.text}
          </p>
        )}

        <p className="mt-3 text-xs text-slate-500">
          Log aktivitas dikirim otomatis tiap 5 menit (24 jam, digabung jadi 1 pesan rapi per divisi).{" "}
          <strong>Morning Brief (08.00 WIB)</strong> &amp; <strong>Afternoon Brief (16.00 WIB)</strong> dikirim otomatis
          di hari kerja (Senin–Jumat, lewati libur) jika divisi punya tanggungan/antrean. Log ATS harian, gaji,
          rekening, serta isi &amp; pengirim masukan anonim tidak pernah dikirim.
        </p>
      </div>

      {/* 2. Pengaturan 7 Grup Divisi */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-semibold text-slate-900">Grup WhatsApp per Divisi ({departments.length})</h3>
          {groups.length > 0 && (
            <span className="text-xs text-slate-500">{groups.length} grup WA tersedia di pilihan dropdown</span>
          )}
        </div>

        <div className="flex flex-col gap-3">
          {departments.map((dept) => {
            const d = drafts[dept.code] ?? {
              group_id: "",
              group_name: "",
              enabled: false,
              show_amount: false,
              brief_enabled: true,
            };
            const saved = savedByDept.get(dept.code);
            const msg = rowMsg[dept.code];
            const canTest = status.ok && Boolean(saved?.group_id?.trim());

            return (
              <div key={dept.code} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {dept.name}{" "}
                      <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-600">
                        {dept.code}
                      </span>
                    </p>
                    {saved?.group_name && (
                      <p className="text-xs text-slate-500">Grup tersimpan: {saved.group_name}</p>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      saved?.enabled ? "bg-brand-100 text-brand-800" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {saved?.enabled ? "Aktif" : "Nonaktif"}
                  </span>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {groups.length > 0 && (
                    <div className="flex flex-col gap-1 text-xs text-slate-700 sm:col-span-2">
                      <span className="font-medium">Pilih dari daftar grup WA bot</span>
                      <SearchableSelect
                        ariaLabel="Pilih dari daftar grup WA bot"
                        value={groups.some((g) => g.id === d.group_id) ? d.group_id : ""}
                        onChange={(v) => {
                          const picked = groups.find((g) => g.id === v);
                          if (picked) {
                            patchDraft(dept.code, { group_id: picked.id, group_name: picked.name });
                          }
                        }}
                        searchPlaceholder="Cari grup WhatsApp…"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                        options={[
                          { value: "", label: "— Pilih grup WhatsApp —" },
                          ...groups.map((g) => ({ value: g.id, label: g.name })),
                        ]}
                      />
                    </div>
                  )}

                  <label className="flex flex-col gap-1 text-xs text-slate-700">
                    <span className="font-medium">ID Grup WA</span>
                    <input
                      type="text"
                      value={d.group_id}
                      onChange={(e) => patchDraft(dept.code, { group_id: e.target.value })}
                      placeholder="120363xxxx@g.us"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-slate-700">
                    <span className="font-medium">Nama Grup (catatan tampilan)</span>
                    <input
                      type="text"
                      value={d.group_name}
                      onChange={(e) => patchDraft(dept.code, { group_name: e.target.value })}
                      placeholder={`Mis. Grup ${dept.name}`}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </label>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={d.enabled}
                        onChange={(e) => patchDraft(dept.code, { enabled: e.target.checked })}
                        className="h-4 w-4 accent-brand-700"
                      />
                      <span className="font-medium">Aktifkan bot</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={d.brief_enabled}
                        onChange={(e) => patchDraft(dept.code, { brief_enabled: e.target.checked })}
                        className="h-4 w-4 accent-brand-700"
                      />
                      <span>Brief 08.00 &amp; 16.00 WIB</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={d.show_amount}
                        onChange={(e) => patchDraft(dept.code, { show_amount: e.target.checked })}
                        className="h-4 w-4 accent-brand-700"
                      />
                      <span>
                        Nominal rupiah{" "}
                        {dept.code !== "FA" && dept.code !== "MGT" && (
                          <span className="text-slate-400">(disarankan FA &amp; MGT)</span>
                        )}
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleBriefTest(dept.code, "morning")}
                      disabled={isPending || !canTest}
                      title={canTest ? "Kirim pratinjau Morning Brief divisi ini ke grup WA" : "Hubungkan WAHA & simpan ID grup dulu"}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {busyKey === `brief-morning-${dept.code}` ? "Mengirim…" : "Tes Pagi"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBriefTest(dept.code, "afternoon")}
                      disabled={isPending || !canTest}
                      title={canTest ? "Kirim pratinjau Afternoon Brief divisi ini ke grup WA" : "Hubungkan WAHA & simpan ID grup dulu"}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {busyKey === `brief-afternoon-${dept.code}` ? "Mengirim…" : "Tes Sore"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTest(dept.code)}
                      disabled={isPending || !canTest}
                      title={canTest ? "Kirim pesan uji koneksi ke grup tersimpan" : "Hubungkan WAHA & simpan ID grup dulu"}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {busyKey === `test-${dept.code}` ? "Mengirim…" : "Kirim Tes"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSave(dept.code)}
                      disabled={isPending}
                      className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-50"
                    >
                      {busyKey === `save-${dept.code}` ? "Menyimpan…" : "Simpan"}
                    </button>
                  </div>
                </div>

                {msg && (
                  <p
                    className={`mt-2.5 rounded-lg px-3 py-1.5 text-xs ${
                      msg.ok ? "bg-brand-50 text-brand-800" : "bg-red-50 text-red-800"
                    }`}
                  >
                    {msg.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Riwayat Pengiriman Terbaru */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900">Riwayat Pengiriman Terbaru (30 terakhir)</h3>
          {failedCount > 0 && (
            <button
              type="button"
              onClick={handleRetryAll}
              disabled={isPending}
              className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50"
            >
              {busyKey === "retry-all" ? "Memproses…" : `Coba ulang semua gagal (${failedCount})`}
            </button>
          )}
        </div>

        {outbox.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Belum ada log aktivitas yang masuk antrean WhatsApp. Antrean mulai terisi setelah minimal 1 divisi
            diaktifkan.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {outbox.map((item) => {
              const badge = OUTBOX_BADGE[item.status] ?? { label: item.status, cls: "bg-slate-100 text-slate-700" };
              return (
                <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className={`rounded-full px-2 py-0.5 font-medium ${badge.cls}`}>{badge.label}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                        {item.dept_code}
                      </span>
                      <span className="text-slate-500">{WA_MODULE_LABEL[item.module] ?? item.module}</span>
                    </div>
                    <span className="text-xs text-slate-500">
                      {item.sent_at ? `Terkirim ${formatDateTime(item.sent_at)}` : formatDateTime(item.created_at)}
                    </span>
                  </div>
                  <p className="mt-1 font-medium text-slate-900">{item.title}</p>
                  {item.actor_name && <p className="text-xs text-slate-500">Oleh: {item.actor_name}</p>}
                  {item.error && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
                      <span>{item.error}</span>
                      {item.status === "failed" && (
                        <button
                          type="button"
                          onClick={() => handleRetryOne(item.id)}
                          disabled={isPending}
                          className="font-medium underline underline-offset-2"
                        >
                          {busyKey === `retry-${item.id}` ? "…" : "Coba lagi"}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

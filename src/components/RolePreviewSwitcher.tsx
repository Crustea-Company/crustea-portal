"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setPreviewRole } from "@/app/(app)/preview-role-actions";
import {
  PREVIEW_ROLE_GROUPS,
  PREVIEW_ROLES,
  parsePreviewRole,
  type PreviewRoleKey,
} from "@/lib/role-preview";

function RoleOptions() {
  return (
    <>
      <option value="admin">Admin (Asli)</option>
      {PREVIEW_ROLE_GROUPS.map((group) => (
        <optgroup key={group} label={group}>
          {PREVIEW_ROLES.filter((r) => r.group === group).map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

// Bilah pengingat di bagian atas layar saat Admin sedang melihat halaman sebagai peran lain.
export function RolePreviewBanner({ activePreviewKey }: { activePreviewKey: PreviewRoleKey | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const active = parsePreviewRole(activePreviewKey);
  if (!active) return null;

  const handleChange = (nextKey: string) => {
    startTransition(async () => {
      const res = await setPreviewRole(nextKey === "admin" ? null : nextKey);
      if (res.ok) router.refresh();
    });
  };

  return (
    <div
      role="status"
      className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-amber-950 sm:px-6 print:hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center rounded-full bg-amber-200/80 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
            Pratinjau Peran
          </span>
          <span className="truncate">
            Melihat sebagai <strong className="font-semibold">{active.shortLabel}</strong>
            <span className="hidden text-amber-800 md:inline"> · Menu &amp; tampilan mengikuti peran ini</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="preview-role-banner-select">
            Ganti peran pratinjau
          </label>
          <select
            id="preview-role-banner-select"
            value={active.key}
            disabled={pending}
            onChange={(e) => handleChange(e.target.value)}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 disabled:opacity-60"
          >
            <RoleOptions />
          </select>
          <button
            type="button"
            disabled={pending}
            onClick={() => handleChange("admin")}
            className="shrink-0 rounded-lg bg-amber-900 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
          >
            {pending ? "Memuat..." : "Kembali ke Admin"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Pemilih "Lihat sebagai" di bagian bawah sidebar — hanya tampil untuk Admin asli.
export function RolePreviewSidebarControl({ activePreviewKey }: { activePreviewKey: PreviewRoleKey | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const handleChange = (nextKey: string) => {
    startTransition(async () => {
      const res = await setPreviewRole(nextKey === "admin" ? null : nextKey);
      if (res.ok) router.refresh();
    });
  };

  return (
    <div className="mb-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor="preview-role-sidebar-select" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Lihat sebagai
        </label>
        {activePreviewKey && (
          <button
            type="button"
            disabled={pending}
            onClick={() => handleChange("admin")}
            className="text-[11px] font-semibold text-amber-800 hover:underline disabled:opacity-60"
          >
            Reset
          </button>
        )}
      </div>
      <select
        id="preview-role-sidebar-select"
        value={activePreviewKey ?? "admin"}
        disabled={pending}
        onChange={(e) => handleChange(e.target.value)}
        className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none focus:ring-2 disabled:opacity-60 ${
          activePreviewKey
            ? "border-amber-300 bg-amber-50 text-amber-950 focus:border-amber-500 focus:ring-amber-500/20"
            : "border-slate-200 bg-white text-slate-700 focus:border-brand-600 focus:ring-brand-600/20"
        }`}
      >
        <RoleOptions />
      </select>
    </div>
  );
}

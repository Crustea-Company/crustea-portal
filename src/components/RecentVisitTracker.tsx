"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, type RefObject } from "react";
import { buildVisitMetadata, isDetailPath, recordRecentVisit, shouldRecordVisit } from "@/lib/recent-visits";

function readPageHeading(container: HTMLElement | null): string | null {
  if (!container) return null;
  const h1 = container.querySelector("h1");
  const text = h1?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  return text.length > 0 ? text : null;
}

/**
 * Mencatat kunjungan halaman secara otomatis ke localStorage per karyawan.
 * Khusus halaman detail (termasuk dashboard realisasi per proyek), memantau perubahan <h1>
 * agar judul proyek/dokumen tetap terekam meski halaman selesai dimuat sedikit terlambat.
 */
export default function RecentVisitTracker({
  employeeId,
  contentRef,
}: {
  employeeId: string;
  contentRef: RefObject<HTMLDivElement | null>;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();

  useEffect(() => {
    if (!employeeId || !shouldRecordVisit(pathname)) return;

    const detail = isDetailPath(pathname, search);
    if (!detail) {
      recordRecentVisit(employeeId, { pathname, search });
      return;
    }

    let capturedSpecificHeading = false;

    const tryRecord = () => {
      const heading = readPageHeading(contentRef.current);
      const meta = buildVisitMetadata(pathname, search, heading);
      if (meta.moduleLabel) {
        capturedSpecificHeading = true;
        recordRecentVisit(employeeId, { pathname, search, pageHeading: heading });
        return true;
      }
      return false;
    };

    // Coba langsung; jika judul spesifik belum ter-render (masih loading dari server), pantau DOM.
    if (tryRecord()) return;

    let observer: MutationObserver | null = null;
    const container = contentRef.current;
    if (container && typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => {
        if (tryRecord()) {
          observer?.disconnect();
          observer = null;
        }
      });
      observer.observe(container, { childList: true, subtree: true, characterData: true });
    }

    // Fallback: jika sampai 4 detik tidak ada judul spesifik, tetap catat dengan label modul.
    const fallbackTimer = window.setTimeout(() => {
      observer?.disconnect();
      observer = null;
      if (!capturedSpecificHeading) {
        recordRecentVisit(employeeId, { pathname, search, pageHeading: readPageHeading(contentRef.current) });
      }
    }, 4000);

    return () => {
      window.clearTimeout(fallbackTimer);
      observer?.disconnect();
    };
  }, [employeeId, pathname, search, contentRef]);

  return null;
}

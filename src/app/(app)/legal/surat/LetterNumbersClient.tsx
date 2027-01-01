"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clearPageFilters, loadPageFilters, savePageFilters } from "@/lib/filter-storage";
import { formatDate } from "@/lib/format";
import { showToast } from "@/lib/toast";
import {
  LETTER_TYPES,
  computeLetterArchiveStatus,
  defaultDocScopeForCategory,
  formatLetterNumber,
  isTrackableLetterType,
  resolveLetterTypeCode,
  type LetterArchiveStatus,
} from "@/lib/legal-docs";
import type { SheetSyncPreview } from "@/lib/legal-sheets-sync";
import AutoUrlInput from "@/components/AutoUrlInput";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import MultiFilterPills, { toggleMultiFilter } from "../MultiFilterPills";
import {
  createLetterNumbersBatchAction,
  deleteLetterNumberAction,
  importLettersSheetAction,
  previewLettersSheetAction,
  updateLetterNumberAction,
  type LetterFormInput,
} from "./actions";

export type LetterRow = {
  id: string;
  seq_year: number;
  seq_no: number;
  letter_number: string;
  letter_type: string;
  type_code: string;
  letter_date: string;
  requester_name: string;
  subject: string | null;
  attachment_label: string | null;
  attachment_url: string | null;
  drive_file_id: string | null;
  notes: string | null;
  sheet_row: number | null;
  synced_at: string | null;
  created_by: string | null;
};

type Props = {
  initialRows: LetterRow[];
  trackedLetterIds: string[];
  currentUserId: string;
  currentUserName: string;
  todayYmd: string;
  canManage: boolean;
  sheetConfigured: boolean;
  suratSheetUrl: string | null;
};

type SortKey = "seq_desc" | "seq_asc" | "date_desc" | "date_asc";

type LetterDraftItem = {
  key: string;
  form: LetterFormInput;
  uploadScope: "hr" | "legal";
  uploading: boolean;
  uploadMsg: { ok: boolean; text: string } | null;
};

const ARCHIVE_STATUS_OPTIONS: LetterArchiveStatus[] = [
  "Belum Ada Lampiran",
  "Data Belum Lengkap",
  "Lengkap",
  "Tujuan Kosong",
];

function badgeClassForArchive(status: LetterArchiveStatus): string {
  switch (status) {
    case "Lengkap":
      return "bg-brand-100 text-brand-800";
    case "Belum Ada Lampiran":
      return "bg-amber-100 text-amber-800";
    case "Tujuan Kosong":
      return "bg-orange-100 text-orange-800";
    case "Data Belum Lengkap":
      return "bg-red-100 text-red-800";
  }
}

let draftCounter = 1;
function makeDraftKey(): string {
  draftCounter += 1;
  return `letter-draft-${draftCounter}`;
}

function makeDefaultLetterDraft(todayYmd: string, requesterName: string, letterType = "Perjanjian Kerja (PK)"): LetterDraftItem {
  return {
    key: makeDraftKey(),
    form: {
      letterType,
      letterDate: todayYmd,
      requesterName,
      subject: "",
      attachmentLabel: "",
      attachmentUrl: "",
      driveFileId: "",
      notes: "",
    },
    uploadScope: defaultDocScopeForCategory(letterType),
    uploading: false,
    uploadMsg: null,
  };
}

export default function LetterNumbersClient({
  initialRows,
  trackedLetterIds,
  currentUserId,
  currentUserName,
  todayYmd,
  canManage,
  sheetConfigured,
  suratSheetUrl,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const trackedSet = useMemo(() => new Set(trackedLetterIds), [trackedLetterIds]);

  // Filter pencarian, multi-select button, & urutan (otomatis diingat di perangkat)
  const [search, setSearch] = useState("");
  const [selectedYears, setSelectedYears] = useState<string[]>([]);
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>("seq_desc");
  const [filterHydrated, setFilterHydrated] = useState(false);

  useEffect(() => {
    const saved = loadPageFilters<{
      selectedYears?: string[];
      selectedTypes: string[];
      selectedStatuses: string[];
      sortBy: SortKey;
    }>("legal-surat");
    if (saved) {
      if (Array.isArray(saved.selectedYears)) setSelectedYears(saved.selectedYears);
      if (Array.isArray(saved.selectedTypes)) setSelectedTypes(saved.selectedTypes);
      if (Array.isArray(saved.selectedStatuses)) setSelectedStatuses(saved.selectedStatuses);
      if (saved.sortBy && ["seq_desc", "seq_asc", "date_desc", "date_asc"].includes(saved.sortBy)) {
        setSortBy(saved.sortBy);
      }
    }
    setFilterHydrated(true);
  }, []);

  useEffect(() => {
    if (!filterHydrated) return;
    savePageFilters("legal-surat", { selectedYears, selectedTypes, selectedStatuses, sortBy });
  }, [filterHydrated, selectedYears, selectedTypes, selectedStatuses, sortBy]);

  // Banner umpan balik
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Modal Tambah (bisa 1 atau banyak surat sekaligus) / Edit Surat
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<LetterRow | null>(null);
  const [draftItems, setDraftItems] = useState<LetterDraftItem[]>(() => [
    makeDefaultLetterDraft(todayYmd, currentUserName),
  ]);

  // Modal Pratinjau Tarik dari Google Sheets
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncPreview, setSyncPreview] = useState<SheetSyncPreview | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState<"preview" | "apply" | null>(null);

  const enriched = useMemo(() => {
    return initialRows.map((row) => {
      const computed = computeLetterArchiveStatus({
        subject: row.subject,
        attachmentLabel: row.attachment_label,
        attachmentUrl: row.attachment_url,
      });
      return { ...row, archiveStatus: computed.status, actionNeeded: computed.actionNeeded };
    });
  }, [initialRows]);

  const kpi = useMemo(() => {
    let lengkap = 0;
    let belumLampiran = 0;
    let perluTindakan = 0;
    for (const r of enriched) {
      if (r.archiveStatus === "Lengkap") lengkap++;
      else perluTindakan++;
      if (r.archiveStatus === "Belum Ada Lampiran") belumLampiran++;
    }
    return { total: enriched.length, lengkap, belumLampiran, perluTindakan };
  }, [enriched]);

  // Daftar tahun unik untuk tombol filter (terbaru ke terlama)
  const filterYears = useMemo(() => {
    const set = new Set<string>();
    for (const r of initialRows) {
      if (r.seq_year) set.add(String(r.seq_year));
    }
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [initialRows]);

  // Daftar jenis surat unik untuk tombol filter (diurutkan A-Z)
  const filterTypes = useMemo(() => {
    const set = new Set<string>(LETTER_TYPES.map((t) => t.label));
    for (const r of initialRows) {
      if (r.letter_type) set.add(r.letter_type);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "id"));
  }, [initialRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter((r) => {
      if (selectedYears.length > 0 && !selectedYears.includes(String(r.seq_year))) return false;
      if (selectedTypes.length > 0 && !selectedTypes.includes(r.letter_type)) return false;
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(r.archiveStatus)) return false;
      if (q) {
        const hay = `${r.letter_number} ${r.requester_name} ${r.letter_type} ${r.subject ?? ""} ${r.attachment_label ?? ""} ${r.notes ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case "seq_desc":
          return b.seq_year - a.seq_year || b.seq_no - a.seq_no;
        case "seq_asc":
          return a.seq_year - b.seq_year || a.seq_no - b.seq_no;
        case "date_desc":
          return b.letter_date.localeCompare(a.letter_date) || b.seq_no - a.seq_no;
        case "date_asc":
          return a.letter_date.localeCompare(b.letter_date) || a.seq_no - b.seq_no;
      }
    });
    return list;
  }, [enriched, search, selectedYears, selectedTypes, selectedStatuses, sortBy]);

  // Hitung nomor urut terakhir per tahun agar pratinjau batch akurat (001, 002, dst.)
  const maxSeqByYear = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of initialRows) {
      const prev = map.get(r.seq_year) ?? 0;
      if (r.seq_no > prev) map.set(r.seq_year, r.seq_no);
    }
    return map;
  }, [initialRows]);

  const previewNumbers = useMemo(() => {
    if (editingRow) {
      const item = draftItems[0];
      if (!item) return [];
      const code = resolveLetterTypeCode(item.form.letterType);
      return [formatLetterNumber(editingRow.seq_no, code, item.form.letterDate || todayYmd)];
    }
    const usedPerYear = new Map<number, number>();
    return draftItems.map((item) => {
      const dateStr = item.form.letterDate || todayYmd;
      const yr = Number(dateStr.slice(0, 4)) || Number(todayYmd.slice(0, 4));
      const base = maxSeqByYear.get(yr) ?? 0;
      const offset = (usedPerYear.get(yr) ?? 0) + 1;
      usedPerYear.set(yr, offset);
      const code = resolveLetterTypeCode(item.form.letterType);
      return formatLetterNumber(base + offset, code, dateStr);
    });
  }, [editingRow, draftItems, maxSeqByYear, todayYmd]);

  const anyUploading = draftItems.some((d) => d.uploading);
  const activeFilterCount = selectedYears.length + selectedTypes.length + selectedStatuses.length;
  const ACTION_NEEDED_STATUSES: LetterArchiveStatus[] = [
    "Belum Ada Lampiran",
    "Data Belum Lengkap",
    "Tujuan Kosong",
  ];
  const isStatusCardActive = (targets: LetterArchiveStatus[]) =>
    selectedStatuses.length === targets.length && targets.every((t) => selectedStatuses.includes(t));
  const toggleStatusCard = (targets: LetterArchiveStatus[]) => {
    setSelectedStatuses((prev) =>
      prev.length === targets.length && targets.every((t) => prev.includes(t)) ? [] : targets,
    );
  };

  function openCreateModal() {
    setEditingRow(null);
    setDraftItems([makeDefaultLetterDraft(todayYmd, currentUserName)]);
    setModalOpen(true);
  }

  function openEditModal(row: LetterRow) {
    setEditingRow(row);
    setDraftItems([
      {
        key: makeDraftKey(),
        form: {
          letterType: row.letter_type,
          letterDate: row.letter_date,
          requesterName: row.requester_name,
          subject: row.subject ?? "",
          attachmentLabel: row.attachment_label ?? "",
          attachmentUrl: row.attachment_url ?? "",
          driveFileId: row.drive_file_id ?? "",
          notes: row.notes ?? "",
        },
        uploadScope: defaultDocScopeForCategory(row.letter_type),
        uploading: false,
        uploadMsg: null,
      },
    ]);
    setModalOpen(true);
  }

  function updateDraft(key: string, updater: (prev: LetterDraftItem) => LetterDraftItem) {
    setDraftItems((prev) => prev.map((it) => (it.key === key ? updater(it) : it)));
  }

  function addAnotherLetterDraft() {
    setDraftItems((prev) => {
      const last = prev[prev.length - 1];
      const nextType =
        last?.form.letterType === "Perjanjian Kerja (PK)"
          ? "Perjanjian Kerahasiaan (NDA)"
          : last?.form.letterType || "Perjanjian Kerja (PK)";
      const nextDate = last?.form.letterDate || todayYmd;
      const nextRequester = last?.form.requesterName || currentUserName;
      return [...prev, makeDefaultLetterDraft(nextDate, nextRequester, nextType)];
    });
  }

  function removeDraft(key: string) {
    setDraftItems((prev) => (prev.length > 1 ? prev.filter((it) => it.key !== key) : prev));
  }

  async function handleFileUpload(key: string, scope: "hr" | "legal", file: File | null) {
    if (!file) return;
    updateDraft(key, (it) => ({ ...it, uploading: true, uploadMsg: null }));
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", scope);
      const res = await fetch("/api/legal/upload", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        driveFileId?: string;
        webViewLink?: string;
        fileName?: string;
      };
      if (!res.ok || !data.ok) {
        updateDraft(key, (it) => ({
          ...it,
          uploading: false,
          uploadMsg: { ok: false, text: data.message ?? "Gagal mengunggah file ke Google Drive." },
        }));
      } else {
        updateDraft(key, (it) => ({
          ...it,
          uploading: false,
          form: {
            ...it.form,
            attachmentLabel: it.form.attachmentLabel.trim() || data.fileName || file.name,
            attachmentUrl: data.webViewLink ?? it.form.attachmentUrl,
            driveFileId: data.driveFileId ?? it.form.driveFileId,
          },
          uploadMsg: {
            ok: true,
            text: `File "${file.name}" berhasil masuk ke Google Drive (${
              scope === "hr" ? "Kontrak Kerja & NDA Karyawan" : "PKS/MOU/NDA"
            }).`,
          },
        }));
      }
    } catch (e) {
      updateDraft(key, (it) => ({
        ...it,
        uploading: false,
        uploadMsg: { ok: false, text: (e as Error).message || "Gagal mengunggah file." },
      }));
    }
  }

  function handleSaveLetter(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const res = editingRow
        ? await updateLetterNumberAction(editingRow.id, draftItems[0].form)
        : await createLetterNumbersBatchAction(draftItems.map((d) => d.form));
      setBanner({ ok: res.ok, text: res.message });
      if (res.ok) {
        setModalOpen(false);
        router.refresh();
      }
    });
  }

  function handleDelete(row: LetterRow) {
    if (!window.confirm(`Hapus nomor surat ${row.letter_number} dari portal? (Baris di Google Sheets tidak ikut dihapus.)`)) {
      return;
    }
    setBanner(null);
    startTransition(async () => {
      const res = await deleteLetterNumberAction(row.id);
      setBanner({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  }

  function handleOpenSyncPreview() {
    setSyncModalOpen(true);
    setSyncPreview(null);
    setSyncError(null);
    setSyncBusy("preview");
    startTransition(async () => {
      const res = await previewLettersSheetAction();
      if (res.ok) setSyncPreview(res);
      else setSyncError(res.message);
      setSyncBusy(null);
    });
  }

  function handleApplyImport() {
    setSyncBusy("apply");
    setSyncError(null);
    startTransition(async () => {
      const res = await importLettersSheetAction();
      setSyncBusy(null);
      if (res.ok) {
        setSyncModalOpen(false);
        setBanner({ ok: true, text: res.message });
        router.refresh();
      } else {
        setSyncError(res.message);
      }
    });
  }

  return (
    <div className="space-y-4">
      {/* Header & tombol aksi utama */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Penomoran Surat</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Ambil nomor surat keluar otomatis (bisa beberapa surat sekaligus), unggah lampiran ke Google Drive, dan sinkron dua arah dengan Google Sheets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && sheetConfigured && (
            <button
              type="button"
              onClick={handleOpenSyncPreview}
              disabled={isPending}
              className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
            >
              Tarik dari Google Sheets
            </button>
          )}
          <a
            href="/api/legal/surat/export"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Ekspor Excel
          </a>
          {suratSheetUrl && (
            <a
              href={suratSheetUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Buka Sheets ↗
            </a>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            + Ambil Nomor Surat
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            banner.ok
              ? "border-brand-200 bg-brand-50 text-brand-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Ringkasan KPI (klik untuk menyaring tabel) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setSelectedStatuses([])}
          className={`rounded-xl border bg-white p-3.5 text-left transition hover:border-brand-300 hover:bg-brand-50/30 ${
            selectedStatuses.length === 0 ? "border-brand-400 ring-2 ring-brand-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-xs text-slate-500">Total Surat</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{kpi.total}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleStatusCard(["Lengkap"])}
          className={`rounded-xl border bg-white p-3.5 text-left transition hover:border-brand-300 hover:bg-brand-50/30 ${
            isStatusCardActive(["Lengkap"]) ? "border-brand-500 ring-2 ring-brand-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-xs text-slate-500">Arsip Lengkap</p>
          <p className="mt-1 text-2xl font-bold text-brand-700">{kpi.lengkap}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleStatusCard(["Belum Ada Lampiran"])}
          className={`rounded-xl border bg-white p-3.5 text-left transition hover:border-amber-300 hover:bg-amber-50/30 ${
            isStatusCardActive(["Belum Ada Lampiran"]) ? "border-amber-500 ring-2 ring-amber-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-xs text-slate-500">Belum Ada Lampiran</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{kpi.belumLampiran}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleStatusCard(ACTION_NEEDED_STATUSES)}
          title="Total surat yang statusnya belum Lengkap (Belum Ada Lampiran + Tujuan Kosong + Data Belum Lengkap)."
          className={`rounded-xl border bg-white p-3.5 text-left transition hover:border-red-300 hover:bg-red-50/30 ${
            isStatusCardActive(ACTION_NEEDED_STATUSES) ? "border-red-500 ring-2 ring-red-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-xs text-slate-500">Perlu Tindakan</p>
          <p className="mt-1 text-2xl font-bold text-red-600">{kpi.perluTindakan}</p>
          <p className="mt-0.5 text-[10px] text-slate-400">Total surat selain Arsip Lengkap</p>
        </button>
      </div>

      {/* Pencarian, Urutan, dan Tombol Filter Multi-Select */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor surat, perihal, atau requester…"
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
          />
          <SearchableSelect
            ariaLabel="Urutkan nomor surat"
            value={sortBy}
            onChange={(v) => setSortBy(v as SortKey)}
            searchable={false}
            options={[
              { value: "seq_desc", label: "Urut: Nomor Terbaru" },
              { value: "seq_asc", label: "Urut: Nomor Terlama" },
              { value: "date_desc", label: "Urut: Tanggal Terbaru" },
              { value: "date_asc", label: "Urut: Tanggal Terlama" },
            ]}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 hover:border-brand-400"
          />
          {(activeFilterCount > 0 || search.trim() !== "") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedYears([]);
                setSelectedTypes([]);
                setSelectedStatuses([]);
                setSortBy("seq_desc");
                clearPageFilters("legal-surat");
                showToast("Filter penomoran surat direset", { variant: "info" });
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
            >
              Reset Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
            </button>
          )}
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-2.5">
          {filterYears.length > 0 && (
            <MultiFilterPills
              label="Tahun"
              options={filterYears.map((y) => ({ value: y, label: y }))}
              selected={selectedYears}
              onToggle={(v) => setSelectedYears((prev) => toggleMultiFilter(prev, v))}
              onClear={() => setSelectedYears([])}
            />
          )}
          <MultiFilterPills
            label="Status"
            options={ARCHIVE_STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
            selected={selectedStatuses}
            onToggle={(v) => setSelectedStatuses((prev) => toggleMultiFilter(prev, v))}
            onClear={() => setSelectedStatuses([])}
          />
          <MultiFilterPills
            label="Jenis Surat"
            options={filterTypes.map((t) => ({ value: t, label: t }))}
            selected={selectedTypes}
            onToggle={(v) => setSelectedTypes((prev) => toggleMultiFilter(prev, v))}
            onClear={() => setSelectedTypes([])}
          />
        </div>
      </div>

      {/* Tabel padat Penomoran Surat */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {initialRows.length === 0 ? (
              <div className="space-y-2">
                <p className="font-medium text-slate-700">Belum ada data nomor surat di portal.</p>
                {canManage && sheetConfigured && (
                  <p>
                    Klik tombol <strong>Tarik dari Google Sheets</strong> di kanan atas untuk mengimpor seluruh data 2026
                    dari <em>Database Nomor Surat</em> sekaligus.
                  </p>
                )}
              </div>
            ) : (
              "Tidak ada surat yang cocok dengan filter yang dipilih."
            )}
          </div>
        ) : (
          <>
            {/* Tampilan HP: kartu ringkas 1 layar tanpa geser samping */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filtered.map((row) => {
                const canEdit = canManage || row.created_by === currentUserId;
                return (
                  <div key={row.id} className="flex flex-col gap-1.5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-all font-mono text-xs font-bold text-slate-900">
                          {row.letter_number}
                          {row.sheet_row && (
                            <span className="ml-1.5 font-sans text-[10px] font-normal text-slate-400">
                              #{row.sheet_row}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatDate(row.letter_date)} · {row.requester_name}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeClassForArchive(
                          row.archiveStatus,
                        )}`}
                      >
                        {row.archiveStatus}
                      </span>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        {row.subject || <span className="font-normal italic text-slate-400">Tujuan belum diisi</span>}
                      </p>
                      <p className="text-[11px] text-slate-500">{row.letter_type}</p>
                    </div>

                    {(row.attachment_url || row.attachment_label) && (
                      <div className="text-xs">
                        {row.attachment_url ? (
                          <a
                            href={row.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-brand-700 underline hover:text-brand-800"
                          >
                            📎 {row.attachment_label || "Buka dokumen"} ↗
                          </a>
                        ) : (
                          <span className="text-slate-600">📎 {row.attachment_label}</span>
                        )}
                      </div>
                    )}

                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {trackedSet.has(row.id) ? (
                        <Link
                          href="/legal/dokumen"
                          className="rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-100"
                        >
                          Di Tracker
                        </Link>
                      ) : (
                        canManage &&
                        isTrackableLetterType(row.letter_type) && (
                          <Link
                            href={`/legal/dokumen?dari_surat=${row.id}`}
                            className="rounded-lg border border-brand-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                          >
                            + Tracker
                          </Link>
                        )
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Edit
                        </button>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleDelete(row)}
                          disabled={isPending}
                          className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tampilan desktop & tablet (kolom dipadatkan agar tidak overflow di 1265px) */}
            <table className="hidden w-full text-left text-xs md:table">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Nomor, Tanggal &amp; Requester</th>
                  <th className="px-3 py-2.5 font-semibold">Jenis &amp; Perihal</th>
                  <th className="px-3 py-2.5 font-semibold">Lampiran</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => {
                  const canEdit = canManage || row.created_by === currentUserId;
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">
                          {row.letter_number}
                          {row.sheet_row && (
                            <span className="ml-1.5 font-sans text-[10px] font-normal text-slate-400" title="Tersinkron ke baris Sheets">
                              #{row.sheet_row}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {formatDate(row.letter_date)} · <span className="text-slate-700">{row.requester_name}</span>
                        </div>
                      </td>
                      <td className="max-w-[260px] px-3 py-2.5 align-top">
                        <div className="break-words font-medium text-slate-900">
                          {row.subject || <span className="italic text-slate-400">Tujuan belum diisi</span>}
                        </div>
                        <div className="text-[11px] text-slate-500">{row.letter_type}</div>
                      </td>
                      <td className="max-w-[160px] px-3 py-2.5 align-top">
                        {row.attachment_url ? (
                          <a
                            href={row.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                            title={row.attachment_label || "Buka dokumen"}
                            className="block truncate font-medium text-brand-700 underline hover:text-brand-800"
                          >
                            {row.attachment_label || "Buka dokumen"} ↗
                          </a>
                        ) : row.attachment_label ? (
                          <span className="block truncate text-slate-700" title={row.attachment_label}>
                            {row.attachment_label}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top whitespace-nowrap">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClassForArchive(
                            row.archiveStatus,
                          )}`}
                        >
                          {row.archiveStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top text-right whitespace-nowrap">
                        <div className="flex flex-wrap justify-end gap-1">
                          {trackedSet.has(row.id) ? (
                            <Link
                              href="/legal/dokumen"
                              className="inline-block rounded border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-800 hover:bg-brand-100"
                              title="Sudah tercatat di Tracker Dokumen Legal"
                            >
                              Di Tracker
                            </Link>
                          ) : (
                            canManage &&
                            isTrackableLetterType(row.letter_type) && (
                              <Link
                                href={`/legal/dokumen?dari_surat=${row.id}`}
                                className="inline-block rounded border border-brand-300 bg-white px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-50"
                                title="Catat surat ini ke Tracker Dokumen Legal"
                              >
                                + Tracker
                              </Link>
                            )
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Edit
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleDelete(row)}
                              disabled={isPending}
                              className="rounded border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </div>

      {/* Modal Tambah (bisa multi-surat dalam 1 form) / Edit Nomor Surat */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-100 bg-white px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingRow
                    ? "Edit Nomor Surat"
                    : draftItems.length > 1
                      ? `Ambil ${draftItems.length} Nomor Surat Sekaligus`
                      : "Ambil Nomor Surat Baru"}
                </h2>
                {!editingRow && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Bisa tambah lebih dari 1 surat sekaligus (misalnya PKWT + NDA) dengan tombol di bawah form.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveLetter} className="flex min-h-0 flex-1 flex-col text-xs">
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {draftItems.map((item, idx) => (
                <div
                  key={item.key}
                  className={`space-y-3 ${
                    draftItems.length > 1 ? "rounded-xl border border-slate-200 bg-slate-50/40 p-3.5" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {draftItems.length > 1 && (
                        <span className="rounded-md bg-brand-700 px-2 py-0.5 text-[11px] font-semibold text-white">
                          Surat #{idx + 1}
                        </span>
                      )}
                      <span className="font-mono text-xs font-semibold text-brand-700">
                        Pratinjau: {previewNumbers[idx]}
                      </span>
                    </div>
                    {!editingRow && draftItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeDraft(item.key)}
                        className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
                      >
                        Hapus Surat #{idx + 1}
                      </button>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">Jenis Surat *</span>
                      <SearchableSelect
                        required
                        ariaLabel="Jenis Surat"
                        searchPlaceholder="Cari jenis surat atau kode…"
                        value={item.form.letterType}
                        onChange={(val) => {
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, letterType: val },
                            uploadScope: defaultDocScopeForCategory(val),
                          }));
                        }}
                        options={LETTER_TYPES.map((t) => ({
                          value: t.label,
                          label: `${t.label} (kode ${t.code})`,
                        }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 hover:border-brand-400"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">Tanggal Surat *</span>
                      <input
                        type="date"
                        required
                        value={item.form.letterDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, letterDate: val },
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                      <div className="mt-0.5">
                        <DatePreview value={item.form.letterDate} compact />
                      </div>
                    </label>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">Requester *</span>
                      <input
                        type="text"
                        required
                        value={item.form.requesterName}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, requesterName: val },
                          }));
                        }}
                        placeholder="Nama pengaju surat"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">Tujuan / Perihal</span>
                      <input
                        type="text"
                        value={item.form.subject}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, subject: val },
                          }));
                        }}
                        placeholder="Contoh: PKWT Budi Santoso / MOU Universitas X"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </label>
                  </div>

                  {/* Upload file langsung ke folder Drive tujuan */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">Unggah File ke Google Drive (Opsional)</span>
                      <SearchableSelect
                        ariaLabel="Folder Google Drive"
                        value={item.uploadScope}
                        onChange={(v) => {
                          const val = v as "hr" | "legal";
                          updateDraft(item.key, (prev) => ({ ...prev, uploadScope: val }));
                        }}
                        searchable={false}
                        options={[
                          { value: "hr", label: "Folder: Kontrak Kerja & NDA Karyawan" },
                          { value: "legal", label: "Folder: PKS / MOU / NDA Mitra / BAST" },
                        ]}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700 hover:border-brand-400"
                      />
                    </div>
                    <input
                      type="file"
                      disabled={item.uploading}
                      onChange={(e) => handleFileUpload(item.key, item.uploadScope, e.target.files?.[0] ?? null)}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-800"
                    />
                    {item.uploading && <p className="text-[11px] text-brand-700">Sedang mengunggah ke Google Drive…</p>}
                    {item.uploadMsg && (
                      <p className={`text-[11px] ${item.uploadMsg.ok ? "text-brand-800" : "text-red-700"}`}>
                        {item.uploadMsg.text}
                      </p>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">Nama / Label Lampiran</span>
                      <input
                        type="text"
                        value={item.form.attachmentLabel}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, attachmentLabel: val },
                          }));
                        }}
                        placeholder="Contoh: PKWT Budi.pdf"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">Tautan Dokumen (URL)</span>
                      <AutoUrlInput
                        ariaLabel="Tautan Dokumen"
                        value={item.form.attachmentUrl}
                        onChange={(val) => {
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, attachmentUrl: val },
                          }));
                        }}
                        placeholder="Terisi otomatis saat upload atau tempel link"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="font-medium text-slate-700">Catatan</span>
                    <textarea
                      rows={2}
                      value={item.form.notes}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateDraft(item.key, (prev) => ({
                          ...prev,
                          form: { ...prev.form, notes: val },
                        }));
                      }}
                      placeholder="Catatan tambahan (opsional)"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                  </label>
                </div>
              ))}

              {!editingRow && (
                <button
                  type="button"
                  onClick={addAnotherLetterDraft}
                  className="w-full rounded-xl border border-dashed border-brand-400 bg-brand-50/40 px-3 py-2.5 text-xs font-semibold text-brand-800 hover:bg-brand-50"
                >
                  + Tambah Surat Lain dalam Form Ini
                </button>
              )}

              </div>
              <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isPending || anyUploading}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {isPending
                    ? "Menyimpan & Sinkron ke Sheets…"
                    : editingRow
                      ? "Simpan Perubahan"
                      : draftItems.length > 1
                        ? `Simpan ${draftItems.length} Surat & Sinkron ke Sheets`
                        : "Simpan & Sinkron ke Sheets"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pratinjau Tarik dari Google Sheets */}
      {syncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Tarik Data dari Google Sheets</h2>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            {syncBusy === "preview" && (
              <p className="mt-4 text-sm text-slate-600">Sedang membaca tab &quot;Database Nomor Surat&quot;…</p>
            )}

            {syncError && (
              <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{syncError}</p>
            )}

            {syncPreview && (
              <div className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-brand-200 bg-brand-50 p-2.5">
                    <p className="text-slate-600">Data Baru</p>
                    <p className="mt-0.5 text-lg font-bold text-brand-800">{syncPreview.newCount}</p>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                    <p className="text-slate-600">Diperbarui</p>
                    <p className="mt-0.5 text-lg font-bold text-amber-800">{syncPreview.updatedCount}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-slate-600">Sudah Sama</p>
                    <p className="mt-0.5 text-lg font-bold text-slate-700">{syncPreview.unchangedCount}</p>
                  </div>
                </div>

                {syncPreview.skippedCount > 0 && (
                  <p className="text-slate-500">
                    Catatan: {syncPreview.skippedCount} baris dilewati karena belum memiliki nomor/tanggal/jenis surat
                    yang valid.
                  </p>
                )}

                {syncPreview.samples.length > 0 && (
                  <div className="rounded-lg border border-slate-200 p-2.5">
                    <p className="mb-1.5 font-semibold text-slate-700">Contoh perubahan yang akan masuk:</p>
                    <ul className="space-y-1 text-[11px] text-slate-600">
                      {syncPreview.samples.map((s) => (
                        <li key={s.key}>
                          <span
                            className={`mr-1.5 rounded px-1.5 py-0.5 font-semibold ${
                              s.kind === "baru" ? "bg-brand-100 text-brand-800" : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {s.kind === "baru" ? "BARU" : "UBAH"}
                          </span>
                          <span className="font-mono font-semibold text-slate-800">{s.key}</span> — {s.summary}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSyncModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    disabled={syncBusy === "apply" || (syncPreview.newCount === 0 && syncPreview.updatedCount === 0)}
                    onClick={handleApplyImport}
                    className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    {syncBusy === "apply"
                      ? "Mengimpor…"
                      : syncPreview.newCount === 0 && syncPreview.updatedCount === 0
                        ? "Sudah Sinkron"
                        : `Terapkan Impor (${syncPreview.newCount + syncPreview.updatedCount})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

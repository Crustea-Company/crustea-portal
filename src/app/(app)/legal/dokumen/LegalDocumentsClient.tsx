"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clearPageFilters, loadPageFilters, savePageFilters } from "@/lib/filter-storage";
import { formatDate } from "@/lib/format";
import { showToast } from "@/lib/toast";
import {
  LEGAL_DOC_CATEGORIES,
  LEGAL_DOC_STAGES,
  LEGAL_SIGNATURE_STATUSES,
  LETTER_TYPES,
  addMonthsToYmd,
  computeLegalDocStatus,
  defaultDocScopeForCategory,
  defaultLegalCategoryForLetterType,
  defaultLetterTypeForLegalCategory,
  type LegalContractStatus,
  type LegalDocScope,
  type LegalDocStage,
  type LegalSignatureStatus,
} from "@/lib/legal-docs";
import type { SheetSyncPreview } from "@/lib/legal-sheets-sync";
import AutoUrlInput from "@/components/AutoUrlInput";
import DatePreview from "@/components/DatePreview";
import SearchableSelect from "@/components/SearchableSelect";
import MultiFilterPills, { toggleMultiFilter } from "../MultiFilterPills";
import {
  createLegalDocumentsBatchAction,
  deleteLegalDocumentAction,
  importLegalDocsSheetAction,
  previewLegalDocsSheetAction,
  updateLegalDocumentAction,
  type LegalDocFormInput,
} from "./actions";

export type LegalDocRow = {
  id: string;
  title: string;
  category: string;
  doc_scope: LegalDocScope;
  parties: string;
  employee_id: string | null;
  letter_number_id: string | null;
  start_date: string | null;
  start_date_note: string | null;
  end_date: string | null;
  duration_months: number | null;
  stage: LegalDocStage;
  signature_status: LegalSignatureStatus;
  document_url: string | null;
  drive_file_id: string | null;
  notes: string | null;
  sheet_row: number | null;
  synced_at: string | null;
};

export type LetterOption = {
  id: string;
  letter_number: string;
  letter_type: string;
  letter_date: string;
  subject: string | null;
  attachment_label: string | null;
  attachment_url: string | null;
  drive_file_id: string | null;
};

export type EmployeeOption = {
  id: string;
  full_name: string;
  emp_status: string;
};

type Props = {
  initialRows: LegalDocRow[];
  letters: LetterOption[];
  employees: EmployeeOption[];
  todayYmd: string;
  canManage: boolean;
  sheetConfigured: boolean;
  trackerSheetUrl: string | null;
  prefillFromLetterId: string | null;
};

type SortKey = "expiring_soon" | "newest" | "title_asc" | "end_desc";

type LegalDraftItem = {
  key: string;
  form: LegalDocFormInput;
  uploading: boolean;
  uploadMsg: { ok: boolean; text: string } | null;
};

const CONTRACT_STATUS_OPTIONS: LegalContractStatus[] = [
  "Aktif",
  "Belum Efektif",
  "Dibatalkan",
  "Expired",
  "Tanggal Belum Diisi",
  "Warning <30 Hari",
];

function badgeClassForStatus(status: LegalContractStatus): string {
  switch (status) {
    case "Aktif":
      return "bg-brand-100 text-brand-800";
    case "Warning <30 Hari":
      return "bg-amber-100 text-amber-800";
    case "Expired":
      return "bg-red-100 text-red-800";
    case "Belum Efektif":
      return "bg-sky-100 text-sky-800";
    case "Tanggal Belum Diisi":
      return "bg-slate-200 text-slate-700";
    case "Dibatalkan":
      return "bg-slate-100 text-slate-500 line-through";
  }
}

let docDraftCounter = 1;
function makeDocDraftKey(): string {
  docDraftCounter += 1;
  return `legal-doc-draft-${docDraftCounter}`;
}

function makeDefaultDocDraft(todayYmd: string, overrides?: Partial<LegalDocFormInput>): LegalDraftItem {
  const category = overrides?.category ?? "PKWT";
  const docScope = overrides?.docScope ?? defaultDocScopeForCategory(category);
  return {
    key: makeDocDraftKey(),
    form: {
      title: "",
      category,
      docScope,
      parties: "Crustea x ",
      employeeId: "",
      startDate: todayYmd,
      endDate: "",
      durationMonths: "",
      stage: "Efektif",
      signatureStatus: "Kedua Pihak",
      documentUrl: "",
      driveFileId: "",
      uploadedFileName: "",
      notes: "",
      letterMode: "auto",
      letterNumberId: "",
      letterType: defaultLetterTypeForLegalCategory(category),
      ...overrides,
    },
    uploading: false,
    uploadMsg: null,
  };
}

export default function LegalDocumentsClient({
  initialRows,
  letters,
  employees,
  todayYmd,
  canManage,
  sheetConfigured,
  trackerSheetUrl,
  prefillFromLetterId,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Pencarian, urutan, & filter tombol multi-select (otomatis diingat di perangkat)
  const [search, setSearch] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [onlyActionNeeded, setOnlyActionNeeded] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("expiring_soon");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [selectedStages, setSelectedStages] = useState<string[]>([]);
  const [selectedSigs, setSelectedSigs] = useState<string[]>([]);
  const [filterHydrated, setFilterHydrated] = useState(false);

  useEffect(() => {
    const saved = loadPageFilters<{
      selectedCategories: string[];
      selectedStatuses: string[];
      onlyActionNeeded?: boolean;
      sortBy: SortKey;
      selectedScopes: string[];
      selectedStages: string[];
      selectedSigs: string[];
    }>("legal-dokumen");
    if (saved) {
      if (Array.isArray(saved.selectedCategories)) setSelectedCategories(saved.selectedCategories);
      if (Array.isArray(saved.selectedStatuses)) setSelectedStatuses(saved.selectedStatuses);
      if (typeof saved.onlyActionNeeded === "boolean") setOnlyActionNeeded(saved.onlyActionNeeded);
      if (saved.sortBy && ["expiring_soon", "newest", "title_asc", "end_desc"].includes(saved.sortBy)) {
        setSortBy(saved.sortBy);
      }
      if (Array.isArray(saved.selectedScopes)) setSelectedScopes(saved.selectedScopes);
      if (Array.isArray(saved.selectedStages)) setSelectedStages(saved.selectedStages);
      if (Array.isArray(saved.selectedSigs)) setSelectedSigs(saved.selectedSigs);
    }
    setFilterHydrated(true);
  }, []);

  useEffect(() => {
    if (!filterHydrated) return;
    savePageFilters("legal-dokumen", {
      selectedCategories,
      selectedStatuses,
      onlyActionNeeded,
      sortBy,
      selectedScopes,
      selectedStages,
      selectedSigs,
    });
  }, [
    filterHydrated,
    selectedCategories,
    selectedStatuses,
    onlyActionNeeded,
    sortBy,
    selectedScopes,
    selectedStages,
    selectedSigs,
  ]);

  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Modal Tambah (bisa 1 atau banyak dokumen sekaligus) / Edit Dokumen Legal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<LegalDocRow | null>(null);
  const [draftItems, setDraftItems] = useState<LegalDraftItem[]>(() => [makeDefaultDocDraft(todayYmd)]);

  // Modal Pratinjau Tarik dari Google Sheets
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncPreview, setSyncPreview] = useState<SheetSyncPreview | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState<"preview" | "apply" | null>(null);

  const letterById = useMemo(() => new Map(letters.map((l) => [l.id, l])), [letters]);

  // Jika dibuka dari tombol "+ Tracker" di halaman Penomoran Surat (?dari_surat=...)
  useEffect(() => {
    if (!prefillFromLetterId || !canManage) return;
    const src = letterById.get(prefillFromLetterId);
    if (!src) return;
    const cat = defaultLegalCategoryForLetterType(src.letter_type);
    const scope = defaultDocScopeForCategory(cat);
    setEditingRow(null);
    setDraftItems([
      makeDefaultDocDraft(todayYmd, {
        title: src.subject || `${src.letter_type} (${src.letter_number})`,
        category: cat,
        docScope: scope,
        parties: "Crustea x ",
        employeeId: "",
        startDate: src.letter_date || todayYmd,
        stage: src.attachment_url ? "Efektif" : "Draf",
        signatureStatus: src.attachment_url ? "Kedua Pihak" : "Belum",
        documentUrl: src.attachment_url ?? "",
        driveFileId: src.drive_file_id ?? "",
        uploadedFileName: src.attachment_label ?? "",
        letterMode: "link",
        letterNumberId: src.id,
        letterType: src.letter_type,
      }),
    ]);
    setModalOpen(true);
  }, [prefillFromLetterId, canManage, letterById, todayYmd]);

  const enriched = useMemo(() => {
    return initialRows.map((row) => {
      const computed = computeLegalDocStatus(
        {
          startDate: row.start_date,
          endDate: row.end_date,
          stage: row.stage,
          signatureStatus: row.signature_status,
        },
        todayYmd,
      );
      const linkedLetter = row.letter_number_id ? letterById.get(row.letter_number_id) ?? null : null;
      return {
        ...row,
        computedStatus: computed.status,
        daysRemaining: computed.daysRemaining,
        remainingLabel: computed.remainingLabel,
        actionNeeded: computed.actionNeeded,
        linkedLetter,
      };
    });
  }, [initialRows, todayYmd, letterById]);

  const kpi = useMemo(() => {
    let aktif = 0;
    let warning = 0;
    let expired = 0;
    let belumEfektif = 0;
    let perluTindakan = 0;
    for (const r of enriched) {
      if (r.computedStatus === "Aktif") aktif++;
      else if (r.computedStatus === "Warning <30 Hari") warning++;
      else if (r.computedStatus === "Expired") expired++;
      else if (r.computedStatus === "Belum Efektif") belumEfektif++;
      if (r.actionNeeded !== "-") perluTindakan++;
    }
    return { total: enriched.length, aktif, warning, expired, belumEfektif, perluTindakan };
  }, [enriched]);

  // Normalisasi kategori agar tidak duplikat (mis. MoU vs MOU) dan kunci "Lainnya" di paling bawah A-Z
  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of LEGAL_DOC_CATEGORIES) {
      const key = c.trim().toLowerCase();
      if (key && !map.has(key)) map.set(key, c.trim());
    }
    for (const r of initialRows) {
      const raw = r.category?.trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      if (!map.has(key)) map.set(key, raw);
    }
    return [...map.values()].sort((a, b) => {
      const aOther = a.toLowerCase() === "lainnya";
      const bOther = b.toLowerCase() === "lainnya";
      if (aOther !== bOther) return aOther ? 1 : -1;
      return a.localeCompare(b, "id");
    });
  }, [initialRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedCatKeys = new Set(selectedCategories.map((c) => c.trim().toLowerCase()));
    const list = enriched.filter((r) => {
      if (selectedCatKeys.size > 0 && !selectedCatKeys.has(r.category.trim().toLowerCase())) return false;
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(r.computedStatus)) return false;
      if (onlyActionNeeded && r.actionNeeded === "-") return false;
      if (selectedScopes.length > 0 && !selectedScopes.includes(r.doc_scope)) return false;
      if (selectedStages.length > 0 && !selectedStages.includes(r.stage)) return false;
      if (selectedSigs.length > 0 && !selectedSigs.includes(r.signature_status)) return false;
      if (q) {
        const hay = `${r.title} ${r.category} ${r.parties} ${r.notes ?? ""} ${r.linkedLetter?.letter_number ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case "expiring_soon": {
          const aScore = a.daysRemaining === null ? 999_999 : a.daysRemaining;
          const bScore = b.daysRemaining === null ? 999_999 : b.daysRemaining;
          return aScore - bScore;
        }
        case "newest":
          return (b.start_date ?? "").localeCompare(a.start_date ?? "") || b.title.localeCompare(a.title, "id");
        case "title_asc":
          return a.title.localeCompare(b.title, "id");
        case "end_desc":
          return (b.end_date ?? "").localeCompare(a.end_date ?? "");
      }
    });
    return list;
  }, [
    enriched,
    search,
    selectedCategories,
    selectedStatuses,
    onlyActionNeeded,
    selectedScopes,
    selectedStages,
    selectedSigs,
    sortBy,
  ]);

  const anyUploading = draftItems.some((d) => d.uploading);
  const activeExtraCount = selectedScopes.length + selectedStages.length + selectedSigs.length;
  const totalActiveFilters =
    selectedCategories.length + selectedStatuses.length + (onlyActionNeeded ? 1 : 0) + activeExtraCount;
  const isSingleStatusActive = (st: LegalContractStatus) =>
    !onlyActionNeeded && selectedStatuses.length === 1 && selectedStatuses[0] === st;
  const toggleSingleStatusCard = (st: LegalContractStatus) => {
    setOnlyActionNeeded(false);
    setSelectedStatuses((prev) => (prev.length === 1 && prev[0] === st ? [] : [st]));
  };

  function openCreateModal() {
    setEditingRow(null);
    setDraftItems([makeDefaultDocDraft(todayYmd)]);
    setModalOpen(true);
  }

  function openEditModal(row: LegalDocRow) {
    setEditingRow(row);
    setDraftItems([
      makeDefaultDocDraft(todayYmd, {
        title: row.title,
        category: row.category,
        docScope: row.doc_scope,
        parties: row.parties,
        employeeId: row.employee_id ?? "",
        startDate: row.start_date ?? "",
        endDate: row.end_date ?? "",
        durationMonths: row.duration_months ? String(row.duration_months) : "",
        stage: row.stage,
        signatureStatus: row.signature_status,
        documentUrl: row.document_url ?? "",
        driveFileId: row.drive_file_id ?? "",
        uploadedFileName: "",
        notes: row.notes ?? "",
        letterMode: row.letter_number_id ? "link" : "none",
        letterNumberId: row.letter_number_id ?? "",
        letterType: defaultLetterTypeForLegalCategory(row.category),
      }),
    ]);
    setModalOpen(true);
  }

  function updateDraft(key: string, updater: (prev: LegalDraftItem) => LegalDraftItem) {
    setDraftItems((prev) => prev.map((it) => (it.key === key ? updater(it) : it)));
  }

  function addAnotherDocDraft() {
    setDraftItems((prev) => {
      const last = prev[prev.length - 1]?.form;
      if (!last) return [...prev, makeDefaultDocDraft(todayYmd)];

      // Bantuan pintar: kalau dokumen sebelumnya PKWT/PKWTT, dokumen berikutnya otomatis disiapkan NDA Karyawan untuk orang yang sama
      let nextCategory = last.category;
      if (last.category === "PKWT" || last.category === "PKWTT") {
        nextCategory = "NDA Karyawan";
      } else if (last.category === "PKS" || last.category === "MOU") {
        nextCategory = "NDA Mitra";
      }

      const nextScope = defaultDocScopeForCategory(nextCategory);
      const emp = last.employeeId ? employees.find((e) => e.id === last.employeeId) : null;
      const autoTitle = emp ? `${nextCategory} - ${emp.full_name}` : "";

      return [
        ...prev,
        makeDefaultDocDraft(todayYmd, {
          title: autoTitle,
          category: nextCategory,
          docScope: nextScope,
          parties: last.parties,
          employeeId: nextScope === "hr" ? last.employeeId : "",
          startDate: last.startDate || todayYmd,
          endDate: "",
          durationMonths: "",
          stage: last.stage,
          signatureStatus: last.signatureStatus,
          letterMode: "auto",
          letterNumberId: "",
          letterType: defaultLetterTypeForLegalCategory(nextCategory),
        }),
      ];
    });
  }

  function removeDraft(key: string) {
    setDraftItems((prev) => (prev.length > 1 ? prev.filter((it) => it.key !== key) : prev));
  }

  function handleCategoryChange(key: string, cat: string) {
    const scope = defaultDocScopeForCategory(cat);
    const letterType = defaultLetterTypeForLegalCategory(cat);
    updateDraft(key, (prev) => ({
      ...prev,
      form: { ...prev.form, category: cat, docScope: scope, letterType },
    }));
  }

  function handleEmployeeSelect(key: string, empId: string) {
    const emp = employees.find((e) => e.id === empId);
    updateDraft(key, (prev) => {
      const nextParties = emp ? `Crustea x ${emp.full_name}` : prev.form.parties;
      const nextTitle =
        emp && !prev.form.title.trim() ? `${prev.form.category} - ${emp.full_name}` : prev.form.title;
      return { ...prev, form: { ...prev.form, employeeId: empId, parties: nextParties, title: nextTitle } };
    });
  }

  function handleStartOrDurationChange(key: string, nextStart: string, nextDuration: string) {
    const months = Number.parseInt(nextDuration, 10);
    const autoEnd =
      nextStart && Number.isFinite(months) && months > 0 ? addMonthsToYmd(nextStart, months) : null;
    updateDraft(key, (prev) => ({
      ...prev,
      form: {
        ...prev.form,
        startDate: nextStart,
        durationMonths: nextDuration,
        endDate: autoEnd ?? prev.form.endDate,
      },
    }));
  }

  async function handleFileUpload(key: string, docScope: LegalDocScope, file: File | null) {
    if (!file) return;
    updateDraft(key, (prev) => ({ ...prev, uploading: true, uploadMsg: null }));
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", docScope);
      const res = await fetch("/api/legal/upload", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        driveFileId?: string;
        webViewLink?: string;
        fileName?: string;
      };
      if (!res.ok || !data.ok) {
        updateDraft(key, (prev) => ({
          ...prev,
          uploading: false,
          uploadMsg: { ok: false, text: data.message ?? "Gagal mengunggah file ke Google Drive." },
        }));
      } else {
        updateDraft(key, (prev) => ({
          ...prev,
          uploading: false,
          form: {
            ...prev.form,
            documentUrl: data.webViewLink ?? prev.form.documentUrl,
            driveFileId: data.driveFileId ?? prev.form.driveFileId,
            uploadedFileName: data.fileName ?? file.name,
          },
          uploadMsg: {
            ok: true,
            text: `File "${file.name}" berhasil masuk ke folder Drive (${
              docScope === "hr" ? "[Kontrak Kerja 2026 Updated]" : "PKS/MOU/NDA"
            }).`,
          },
        }));
      }
    } catch (e) {
      updateDraft(key, (prev) => ({
        ...prev,
        uploading: false,
        uploadMsg: { ok: false, text: (e as Error).message || "Gagal mengunggah file." },
      }));
    }
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    startTransition(async () => {
      const res = editingRow
        ? await updateLegalDocumentAction(editingRow.id, draftItems[0].form)
        : await createLegalDocumentsBatchAction(draftItems.map((d) => d.form));
      setBanner({ ok: res.ok, text: res.message });
      if (res.ok) {
        setModalOpen(false);
        if (prefillFromLetterId) {
          router.replace("/legal/dokumen");
        }
        router.refresh();
      }
    });
  }

  function handleDelete(row: LegalDocRow) {
    if (!window.confirm(`Hapus "${row.title}" dari Tracker portal? (Baris di Google Sheets tidak ikut dihapus.)`)) {
      return;
    }
    setBanner(null);
    startTransition(async () => {
      const res = await deleteLegalDocumentAction(row.id);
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
      const res = await previewLegalDocsSheetAction();
      if (res.ok) setSyncPreview(res);
      else setSyncError(res.message);
      setSyncBusy(null);
    });
  }

  function handleApplyImport() {
    setSyncBusy("apply");
    setSyncError(null);
    startTransition(async () => {
      const res = await importLegalDocsSheetAction();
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
      {/* Header & tombol aksi */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Tracker Dokumen Legal</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Pantau PKWT, PKWTT, NDA, PKS, MOU, BAST, dan SPK — bisa unggah beberapa dokumen sekaligus ke Drive, terhubung ke Penomoran Surat, dan sinkron dua arah dengan Google Sheets.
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
            href="/api/legal/dokumen/export"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Ekspor Excel
          </a>
          {trackerSheetUrl && (
            <a
              href={trackerSheetUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Buka Sheets ↗
            </a>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              + Tambah Dokumen Legal
            </button>
          )}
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
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          onClick={() => {
            setSelectedStatuses([]);
            setOnlyActionNeeded(false);
          }}
          className={`rounded-xl border bg-white p-3 text-left transition hover:border-brand-300 hover:bg-brand-50/30 ${
            selectedStatuses.length === 0 && !onlyActionNeeded
              ? "border-brand-400 ring-2 ring-brand-500/30"
              : "border-slate-200"
          }`}
        >
          <p className="text-[11px] text-slate-500">Total Dokumen</p>
          <p className="mt-1 text-xl font-bold text-slate-900">{kpi.total}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleSingleStatusCard("Aktif")}
          className={`rounded-xl border bg-white p-3 text-left transition hover:border-brand-300 hover:bg-brand-50/30 ${
            isSingleStatusActive("Aktif") ? "border-brand-500 ring-2 ring-brand-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-[11px] text-slate-500">Aktif</p>
          <p className="mt-1 text-xl font-bold text-brand-700">{kpi.aktif}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleSingleStatusCard("Warning <30 Hari")}
          className={`rounded-xl border bg-white p-3 text-left transition hover:border-amber-300 hover:bg-amber-50/30 ${
            isSingleStatusActive("Warning <30 Hari") ? "border-amber-500 ring-2 ring-amber-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-[11px] text-slate-500">Warning &lt;30 Hari</p>
          <p className="mt-1 text-xl font-bold text-amber-600">{kpi.warning}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleSingleStatusCard("Expired")}
          className={`rounded-xl border bg-white p-3 text-left transition hover:border-red-300 hover:bg-red-50/30 ${
            isSingleStatusActive("Expired") ? "border-red-500 ring-2 ring-red-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-[11px] text-slate-500">Expired</p>
          <p className="mt-1 text-xl font-bold text-red-600">{kpi.expired}</p>
        </button>
        <button
          type="button"
          onClick={() => toggleSingleStatusCard("Belum Efektif")}
          className={`rounded-xl border bg-white p-3 text-left transition hover:border-sky-300 hover:bg-sky-50/30 ${
            isSingleStatusActive("Belum Efektif") ? "border-sky-500 ring-2 ring-sky-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-[11px] text-slate-500">Belum Efektif</p>
          <p className="mt-1 text-xl font-bold text-sky-700">{kpi.belumEfektif}</p>
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedStatuses([]);
            setOnlyActionNeeded((v) => !v);
          }}
          title="Menampilkan semua dokumen yang memiliki catatan tindak lanjut"
          className={`rounded-xl border bg-white p-3 text-left transition hover:border-orange-300 hover:bg-orange-50/30 ${
            onlyActionNeeded ? "border-orange-500 ring-2 ring-orange-500/30" : "border-slate-200"
          }`}
        >
          <p className="text-[11px] text-slate-500">Perlu Tindakan</p>
          <p className="mt-1 text-xl font-bold text-orange-600">{kpi.perluTindakan}</p>
        </button>
      </div>

      {/* Pencarian, Urutan, dan Tombol Filter Multi-Select */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama perjanjian, para pihak, atau nomor surat…"
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
          />
          <SearchableSelect
            ariaLabel="Urutkan dokumen legal"
            value={sortBy}
            onChange={(v) => setSortBy(v as SortKey)}
            searchable={false}
            options={[
              { value: "expiring_soon", label: "Urut: Segera Berakhir" },
              { value: "newest", label: "Urut: Mulai Terbaru" },
              { value: "end_desc", label: "Urut: Habis Paling Lama" },
              { value: "title_asc", label: "Urut: Nama A–Z" },
            ]}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 hover:border-brand-400"
          />
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              activeExtraCount > 0 || showMoreFilters
                ? "border-brand-400 bg-brand-50 text-brand-800"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            Filter Lanjutan{activeExtraCount > 0 ? ` (${activeExtraCount})` : ""}
          </button>
          {(totalActiveFilters > 0 || search.trim() !== "") && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedCategories([]);
                setSelectedStatuses([]);
                setOnlyActionNeeded(false);
                setSelectedScopes([]);
                setSelectedStages([]);
                setSelectedSigs([]);
                setSortBy("expiring_soon");
                clearPageFilters("legal-dokumen");
                showToast("Filter dokumen legal direset", { variant: "info" });
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
            >
              Reset{totalActiveFilters > 0 ? ` (${totalActiveFilters})` : ""}
            </button>
          )}
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-2.5">
          <MultiFilterPills
            label="Kategori"
            options={categoryOptions.map((c) => ({ value: c, label: c }))}
            selected={selectedCategories}
            onToggle={(v) => setSelectedCategories((prev) => toggleMultiFilter(prev, v))}
            onClear={() => setSelectedCategories([])}
          />
          <MultiFilterPills
            label="Status"
            options={CONTRACT_STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
            selected={selectedStatuses}
            onToggle={(v) => setSelectedStatuses((prev) => toggleMultiFilter(prev, v))}
            onClear={() => setSelectedStatuses([])}
          />
        </div>

        {showMoreFilters && (
          <div className="space-y-2 border-t border-slate-100 pt-2.5">
            <MultiFilterPills
              label="Folder Drive"
              options={[
                { value: "hr", label: "HR & Karyawan (Kontrak Kerja)" },
                { value: "legal", label: "Legal & Mitra (PKS/MOU/NDA)" },
              ]}
              selected={selectedScopes}
              onToggle={(v) => setSelectedScopes((prev) => toggleMultiFilter(prev, v))}
              onClear={() => setSelectedScopes([])}
            />
            <MultiFilterPills
              label="Tahap"
              options={LEGAL_DOC_STAGES.map((st) => ({ value: st, label: st }))}
              selected={selectedStages}
              onToggle={(v) => setSelectedStages((prev) => toggleMultiFilter(prev, v))}
              onClear={() => setSelectedStages([])}
            />
            <MultiFilterPills
              label="Status TTD"
              options={LEGAL_SIGNATURE_STATUSES.map((sg) => ({ value: sg, label: sg }))}
              selected={selectedSigs}
              onToggle={(v) => setSelectedSigs((prev) => toggleMultiFilter(prev, v))}
              onClear={() => setSelectedSigs([])}
            />
          </div>
        )}
      </div>

      {/* Tabel padat Tracker Dokumen Legal */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {initialRows.length === 0 ? (
              <div className="space-y-2">
                <p className="font-medium text-slate-700">Belum ada dokumen di Tracker portal.</p>
                {canManage && sheetConfigured && (
                  <p>
                    Klik tombol <strong>Tarik dari Google Sheets</strong> di kanan atas untuk mengimpor seluruh data dari{" "}
                    <em>Crustea Legal Document Tracker | 2026</em>.
                  </p>
                )}
              </div>
            ) : (
              "Tidak ada dokumen yang cocok dengan filter yang dipilih."
            )}
          </div>
        ) : (
          <>
            {/* Tampilan HP: kartu ringkas 1 layar tanpa geser samping */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filtered.map((row) => (
                <div key={row.id} className="flex flex-col gap-1.5 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-xs font-bold text-slate-900">
                        {row.title}
                        {row.sheet_row && (
                          <span className="ml-1.5 text-[10px] font-normal text-slate-400">#{row.sheet_row}</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">{row.parties}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeClassForStatus(
                        row.computedStatus,
                      )}`}
                    >
                      {row.computedStatus}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{row.category}</span>
                    <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500">
                      {row.doc_scope === "hr" ? "Folder HR" : "Folder Legal"}
                    </span>
                    {row.linkedLetter && (
                      <Link
                        href="/legal/surat"
                        className="rounded bg-brand-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-brand-800"
                      >
                        Surat: {row.linkedLetter.letter_number}
                      </Link>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50/90 px-2.5 py-1.5 text-[11px]">
                    <div>
                      <p className="text-[10px] text-slate-400">Periode</p>
                      <p className="text-slate-700">
                        {row.start_date ? formatDate(row.start_date) : row.start_date_note || "-"} →{" "}
                        {row.end_date ? formatDate(row.end_date) : "-"}
                      </p>
                      <p className="text-[10px] text-slate-500">{row.remainingLabel}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">Tahap / TTD</p>
                      <p className="font-medium text-slate-800">{row.stage}</p>
                      <p className="text-[10px] text-slate-500">TTD: {row.signature_status}</p>
                    </div>
                  </div>

                  {row.actionNeeded !== "-" && (
                    <p className="text-[11px] font-medium text-orange-700">Tindak lanjut: {row.actionNeeded}</p>
                  )}
                  {row.notes && <p className="text-[11px] text-slate-500">{row.notes}</p>}

                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {row.document_url && (
                      <a
                        href={row.document_url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                      >
                        Buka dokumen ↗
                      </a>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(row)}
                          disabled={isPending}
                          className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Tampilan desktop & tablet (kolom dipadatkan agar tidak overflow di 1265px) */}
            <table className="hidden w-full text-left text-xs md:table">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Perjanjian, Pihak &amp; Kategori</th>
                  <th className="px-3 py-2.5 font-semibold">Periode</th>
                  <th className="px-3 py-2.5 font-semibold">Status &amp; Sisa</th>
                  <th className="px-3 py-2.5 font-semibold">Tahap, TTD &amp; Dokumen</th>
                  {canManage && <th className="px-3 py-2.5 text-right font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="max-w-[290px] px-3 py-2.5 align-top">
                      <div className="break-words font-semibold text-slate-900">
                        {row.title}
                        {row.sheet_row && (
                          <span className="ml-1.5 text-[10px] font-normal text-slate-400" title="Baris Google Sheets">
                            #{row.sheet_row}
                          </span>
                        )}
                      </div>
                      <div className="break-words text-[11px] text-slate-600">{row.parties}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          {row.category}
                        </span>
                        <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500">
                          {row.doc_scope === "hr" ? "Folder HR" : "Folder Legal"}
                        </span>
                        {row.linkedLetter && (
                          <Link
                            href="/legal/surat"
                            className="inline-block rounded bg-brand-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-brand-800 hover:bg-brand-100"
                          >
                            Surat: {row.linkedLetter.letter_number}
                          </Link>
                        )}
                      </div>
                      {row.notes && <div className="mt-0.5 text-[11px] text-slate-500 line-clamp-1">{row.notes}</div>}
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap text-slate-600">
                      <div>Mulai: {row.start_date ? formatDate(row.start_date) : row.start_date_note || "-"}</div>
                      <div>Habis: {row.end_date ? formatDate(row.end_date) : "-"}</div>
                    </td>
                    <td className="max-w-[175px] px-3 py-2.5 align-top">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClassForStatus(
                          row.computedStatus,
                        )}`}
                      >
                        {row.computedStatus}
                      </span>
                      <div className="mt-0.5 text-[11px] text-slate-500">{row.remainingLabel}</div>
                      {row.actionNeeded !== "-" && (
                        <div className="break-words text-[10px] font-medium text-orange-700">{row.actionNeeded}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap text-slate-700">
                      <div className="font-medium">{row.stage}</div>
                      <div className="text-[11px] text-slate-500">TTD: {row.signature_status}</div>
                      <div className="mt-0.5">
                        {row.document_url ? (
                          <a
                            href={row.document_url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-brand-700 underline hover:text-brand-800"
                          >
                            Buka dokumen ↗
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">Belum ada dokumen</span>
                        )}
                      </div>
                    </td>
                    {canManage && (
                      <td className="px-3 py-2.5 align-top text-right whitespace-nowrap">
                        <div className="flex flex-wrap justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(row)}
                            disabled={isPending}
                            className="rounded border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      {/* Modal Tambah (bisa multi-dokumen dalam 1 form) / Edit Dokumen Legal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-100 bg-white px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingRow
                    ? "Edit Dokumen Legal"
                    : draftItems.length > 1
                      ? `Tambah ${draftItems.length} Dokumen Legal Sekaligus`
                      : "Tambah Dokumen Legal Baru"}
                </h2>
                {!editingRow && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Bisa input PKWT + NDA (atau beberapa dokumen lain) sekaligus dalam satu form.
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

            <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col text-xs">
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {draftItems.map((item, idx) => (
                <div
                  key={item.key}
                  className={`space-y-3 ${
                    draftItems.length > 1 ? "rounded-xl border border-slate-200 bg-slate-50/40 p-3.5" : ""
                  }`}
                >
                  {draftItems.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-brand-700 px-2 py-0.5 text-[11px] font-semibold text-white">
                          Dokumen #{idx + 1}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {item.form.docScope === "hr" ? "Folder HR" : "Folder Legal"}
                        </span>
                      </div>
                      {!editingRow && (
                        <button
                          type="button"
                          onClick={() => removeDraft(item.key)}
                          className="rounded border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
                        >
                          Hapus Dokumen #{idx + 1}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">Kategori Dokumen *</span>
                      <SearchableSelect
                        required
                        ariaLabel="Kategori Dokumen"
                        searchPlaceholder="Cari kategori…"
                        value={item.form.category}
                        onChange={(val) => handleCategoryChange(item.key, val)}
                        options={categoryOptions.map((c) => ({ value: c, label: c }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 hover:border-brand-400"
                      />
                    </label>

                    <label className="block">
                      <span className="font-medium text-slate-700">Folder Tujuan Google Drive *</span>
                      <SearchableSelect
                        ariaLabel="Folder Tujuan Google Drive"
                        searchable={false}
                        value={item.form.docScope}
                        onChange={(v) => {
                          const val = v as LegalDocScope;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, docScope: val },
                          }));
                        }}
                        options={[
                          { value: "hr", label: "Kontrak Kerja & NDA Karyawan — Kontrak Kerja 2026" },
                          { value: "legal", label: "PKS / MOU / NDA Mitra / BAST — Folder PKS/MOU/NDA" },
                        ]}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 hover:border-brand-400"
                      />
                    </label>
                  </div>

                  {item.form.docScope === "hr" && (
                    <label className="block">
                      <span className="font-medium text-slate-700">Pilih Karyawan (Opsional — isi otomatis Para Pihak)</span>
                      <SearchableSelect
                        ariaLabel="Pilih Karyawan"
                        searchPlaceholder="Cari nama karyawan…"
                        value={item.form.employeeId}
                        onChange={(val) => handleEmployeeSelect(item.key, val)}
                        options={[
                          { value: "", label: "-- Pilih karyawan (opsional) --" },
                          ...employees.map((emp) => ({
                            value: emp.id,
                            label: `${emp.full_name} (${emp.emp_status})`,
                          })),
                        ]}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 hover:border-brand-400"
                      />
                    </label>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">Nama Perjanjian / Dokumen *</span>
                      <input
                        type="text"
                        required
                        value={item.form.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, title: val },
                          }));
                        }}
                        placeholder="Contoh: PKWT - Budi Santoso (2026)"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </label>

                    <label className="block">
                      <span className="font-medium text-slate-700">Para Pihak *</span>
                      <input
                        type="text"
                        required
                        value={item.form.parties}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, parties: val },
                          }));
                        }}
                        placeholder="Contoh: Crustea x Budi Santoso"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      />
                    </label>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block">
                      <span className="font-medium text-slate-700">Tanggal Mulai / TTD</span>
                      <input
                        type="date"
                        value={item.form.startDate}
                        onChange={(e) => handleStartOrDurationChange(item.key, e.target.value, item.form.durationMonths)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                      <div className="mt-0.5">
                        <DatePreview value={item.form.startDate} compact />
                      </div>
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">Durasi (Bulan)</span>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={item.form.durationMonths}
                        onChange={(e) => handleStartOrDurationChange(item.key, item.form.startDate, e.target.value)}
                        placeholder="Mis. 6 atau 12"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">Tanggal Habis Kontrak</span>
                      <input
                        type="date"
                        value={item.form.endDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, endDate: val },
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                      <div className="mt-0.5">
                        <DatePreview value={item.form.endDate} compact />
                      </div>
                    </label>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-medium text-slate-700">Tahap Dokumen</span>
                      <SearchableSelect
                        ariaLabel="Tahap Dokumen"
                        searchable={false}
                        value={item.form.stage}
                        onChange={(v) => {
                          const val = v as LegalDocStage;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, stage: val },
                          }));
                        }}
                        options={LEGAL_DOC_STAGES.map((st) => ({ value: st, label: st }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 hover:border-brand-400"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-slate-700">Tanda Tangan Pihak Terkait</span>
                      <SearchableSelect
                        ariaLabel="Tanda Tangan Pihak Terkait"
                        searchable={false}
                        value={item.form.signatureStatus}
                        onChange={(v) => {
                          const val = v as LegalSignatureStatus;
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, signatureStatus: val },
                          }));
                        }}
                        options={LEGAL_SIGNATURE_STATUSES.map((sg) => ({ value: sg, label: sg }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 hover:border-brand-400"
                      />
                    </label>
                  </div>

                  {/* Unggah file langsung ke folder Drive yang sudah ada */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <p className="font-semibold text-slate-800">
                      Unggah File ke Google Drive — {item.form.docScope === "hr" ? "Kontrak Kerja 2026" : "PKS/MOU/NDA"}
                    </p>
                    <input
                      type="file"
                      disabled={item.uploading}
                      onChange={(e) => handleFileUpload(item.key, item.form.docScope, e.target.files?.[0] ?? null)}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-800"
                    />
                    {item.uploading && <p className="text-[11px] text-brand-700">Sedang mengunggah file ke Google Drive…</p>}
                    {item.uploadMsg && (
                      <p className={`text-[11px] ${item.uploadMsg.ok ? "text-brand-800" : "text-red-700"}`}>
                        {item.uploadMsg.text}
                      </p>
                    )}
                    <AutoUrlInput
                      ariaLabel="Tautan Google Drive"
                      value={item.form.documentUrl}
                      onChange={(val) => {
                        updateDraft(item.key, (prev) => ({
                          ...prev,
                          form: { ...prev.form, documentUrl: val },
                        }));
                      }}
                      placeholder="Atau tempel tautan Google Drive yang sudah ada (https://...)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                    />
                  </div>

                  {/* Sinkronisasi dengan halaman Penomoran Surat */}
                  <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3 space-y-2">
                    <p className="font-semibold text-brand-900">Sinkronisasi ke Penomoran Surat</p>
                    <div className="flex flex-wrap gap-3">
                      {!editingRow && (
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={`letterMode-${item.key}`}
                            checked={item.form.letterMode === "auto"}
                            onChange={() =>
                              updateDraft(item.key, (prev) => ({
                                ...prev,
                                form: { ...prev.form, letterMode: "auto" },
                              }))
                            }
                          />
                          <span>Buat nomor surat otomatis</span>
                        </label>
                      )}
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={`letterMode-${item.key}`}
                          checked={item.form.letterMode === "link"}
                          onChange={() =>
                            updateDraft(item.key, (prev) => ({
                              ...prev,
                              form: { ...prev.form, letterMode: "link" },
                            }))
                          }
                        />
                        <span>Tautkan ke nomor surat yang ada</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={`letterMode-${item.key}`}
                          checked={item.form.letterMode === "none"}
                          onChange={() =>
                            updateDraft(item.key, (prev) => ({
                              ...prev,
                              form: { ...prev.form, letterMode: "none", letterNumberId: "" },
                            }))
                          }
                        />
                        <span>Tanpa nomor surat</span>
                      </label>
                    </div>

                    {item.form.letterMode === "auto" && !editingRow && (
                      <label className="block">
                        <span className="text-[11px] text-slate-700">Jenis Surat di Database Nomor Surat:</span>
                        <SearchableSelect
                          ariaLabel="Jenis Surat"
                          searchPlaceholder="Cari jenis surat…"
                          value={item.form.letterType}
                          onChange={(val) => {
                            updateDraft(item.key, (prev) => ({
                              ...prev,
                              form: { ...prev.form, letterType: val },
                            }));
                          }}
                          options={LETTER_TYPES.map((t) => ({
                            value: t.label,
                            label: `${t.label} (kode ${t.code})`,
                          }))}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 hover:border-brand-400"
                        />
                      </label>
                    )}

                    {item.form.letterMode === "link" && (
                      <SearchableSelect
                        ariaLabel="Nomor surat"
                        searchPlaceholder="Cari nomor surat atau perihal…"
                        value={item.form.letterNumberId}
                        onChange={(val) => {
                          updateDraft(item.key, (prev) => ({
                            ...prev,
                            form: { ...prev.form, letterNumberId: val },
                          }));
                        }}
                        options={[
                          { value: "", label: "-- Pilih nomor surat --" },
                          ...letters.map((l) => ({
                            value: l.id,
                            label: `${l.letter_number} — ${l.subject || l.letter_type}`,
                          })),
                        ]}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 hover:border-brand-400"
                      />
                    )}
                  </div>

                  <label className="block">
                    <span className="font-medium text-slate-700">Catatan Legal / Tindak Lanjut</span>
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
                  onClick={addAnotherDocDraft}
                  className="w-full rounded-xl border border-dashed border-brand-400 bg-brand-50/40 px-3 py-2.5 text-xs font-semibold text-brand-800 hover:bg-brand-50"
                >
                  + Tambah Dokumen Lain dalam Form Ini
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
                        ? `Simpan ${draftItems.length} Dokumen & Sinkron ke Sheets`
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
              <h2 className="text-base font-bold text-slate-900">Tarik Data dari Google Sheets Tracker</h2>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            {syncBusy === "preview" && (
              <p className="mt-4 text-sm text-slate-600">Sedang membaca tab &quot;Updated Tracker&quot;…</p>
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
                    Catatan: {syncPreview.skippedCount} baris dilewati karena nama perjanjian kosong.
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
                          <span className="font-semibold text-slate-800">{s.key}</span> — {s.summary}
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

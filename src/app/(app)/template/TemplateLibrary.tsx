"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import AutoUrlInput from "@/components/AutoUrlInput";
import DatePreview from "@/components/DatePreview";
import Highlight from "@/components/Highlight";
import SearchableMultiSelect from "@/components/SearchableMultiSelect";
import SearchableSelect from "@/components/SearchableSelect";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { deletePendingDriveUpload } from "@/lib/drive-client";
import { formatDate } from "@/lib/format";
import { formatBytesId } from "@/lib/gdrive-rules";
import { searchTerms } from "@/lib/search";
import {
  formItemsToModuleAttachments,
  moduleAttachmentHref,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_MAP,
  TEMPLATE_SORTS,
  TEMPLATE_STATUS_INFO,
  TEMPLATE_STATUS_KEYS,
  detectPlatformFromUrl,
  filterTemplates,
  isTemplateCategory,
  type CompanyTemplate,
  type TemplateCategory,
  type TemplateInput,
  type TemplateSort,
  type TemplateStatus,
  type TemplateViewTab,
} from "@/lib/templates";
import {
  deleteCompanyTemplate,
  quickUpdateTemplateStatus,
  saveCompanyTemplate,
  toggleTemplatePin,
} from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-xs font-semibold text-slate-700";

const SORTED_TEMPLATE_CATEGORIES = [...TEMPLATE_CATEGORIES].sort((a, b) => {
  const aOther = a.key === "other_verify" || a.shortLabel.toLowerCase().includes("lainnya");
  const bOther = b.key === "other_verify" || b.shortLabel.toLowerCase().includes("lainnya");
  if (aOther !== bOther) return aOther ? 1 : -1;
  return a.shortLabel.localeCompare(b.shortLabel, "id");
});

function emptyDraft(today: string, defaultCategory: TemplateCategory = "template_form"): TemplateInput {
  return {
    title: "",
    category: defaultCategory,
    sub_label: "",
    dept_code: "",
    status: "final",
    platform: "",
    external_url: "",
    description: "",
    review_note: "",
    is_pinned: false,
    last_updated_on: today,
  };
}

export default function TemplateLibrary({
  templates,
  attachmentsByTemplate,
  departments,
  employeeId,
  canManage,
  today,
  initial,
}: {
  templates: CompanyTemplate[];
  attachmentsByTemplate: Record<string, ModuleAttachmentRow[]>;
  departments: { code: string; name: string }[];
  employeeId: string;
  canManage: boolean;
  today: string;
  initial: {
    view: TemplateViewTab;
    category: string;
    dept: string;
    q: string;
  };
}) {
  const router = useRouter();
  const [view, setView] = useState<TemplateViewTab>(initial.view);
  const [categories, setCategories] = useState<TemplateCategory[]>(
    isTemplateCategory(initial.category) ? [initial.category] : [],
  );
  const [depts, setDepts] = useState<string[]>(initial.dept ? [initial.dept] : []);
  const [statusFilters, setStatusFilters] = useState<TemplateStatus[]>([]);
  const [platformFilters, setPlatformFilters] = useState<string[]>([]);
  const [onlyReviewNote, setOnlyReviewNote] = useState(false);
  const [sort, setSort] = useState<TemplateSort>("default");
  const [filterOpen, setFilterOpen] = useState(false);
  const [q, setQ] = useState<string>(initial.q);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  function toggleCard(id: string) {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  // State modal tambah / ubah template
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TemplateInput>(() => emptyDraft(today));
  const [formItems, setFormItems] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const deptNameByCode = useMemo(
    () => new Map(departments.map((d) => [d.code, d.name])),
    [departments],
  );

  const activeCount = useMemo(
    () => templates.filter((t) => t.status !== "archived").length,
    [templates],
  );
  const archivedCount = templates.length - activeCount;

  const hasQuery = q.trim().length > 0;
  const qTerms = useMemo(() => searchTerms(q), [q]);

  const platformOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of templates) {
      const p = t.platform || (t.external_url ? detectPlatformFromUrl(t.external_url) : "Google Drive");
      if (p) set.add(p);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "id"));
  }, [templates]);

  const activeFilterCount =
    (depts.length > 0 ? 1 : 0) +
    (statusFilters.length > 0 ? 1 : 0) +
    (platformFilters.length > 0 ? 1 : 0) +
    (onlyReviewNote ? 1 : 0);

  // Hitung jumlah per kategori pada tampilan & filter departemen/pencarian saat ini
  const countsByCategory = useMemo(() => {
    const base = filterTemplates(templates, {
      view,
      depts,
      statuses: statusFilters,
      platforms: platformFilters,
      onlyWithReviewNote: onlyReviewNote,
      q,
      sort,
    });
    const map = new Map<TemplateCategory, number>();
    for (const t of base) map.set(t.category, (map.get(t.category) ?? 0) + 1);
    return { total: base.length, map };
  }, [templates, view, depts, statusFilters, platformFilters, onlyReviewNote, q, sort]);

  const visible = useMemo(
    () =>
      filterTemplates(templates, {
        view,
        categories,
        depts,
        statuses: statusFilters,
        platforms: platformFilters,
        onlyWithReviewNote: onlyReviewNote,
        q,
        sort,
      }),
    [templates, view, categories, depts, statusFilters, platformFilters, onlyReviewNote, q, sort],
  );

  const toggleCategory = (key: TemplateCategory) => {
    setCategories((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  function openNew() {
    setFormError("");
    setEditingId(null);
    setForm(emptyDraft(today, categories.length === 1 ? categories[0] : "template_form"));
    setFormItems([]);
    setEditorOpen(true);
  }

  function openEdit(item: CompanyTemplate) {
    setFormError("");
    setEditingId(item.id);
    setForm({
      title: item.title,
      category: item.category,
      sub_label: item.sub_label ?? "",
      dept_code: item.dept_code ?? "",
      status: item.status,
      platform: item.platform ?? "",
      external_url: item.external_url ?? "",
      description: item.description ?? "",
      review_note: item.review_note ?? "",
      is_pinned: item.is_pinned,
      last_updated_on: item.last_updated_on ?? today,
    });
    const existingAtts = attachmentsByTemplate[item.id] ?? [];
    setFormItems(moduleAttachmentsToFormItems(existingAtts, employeeId));
    setEditorOpen(true);
  }

  function closeEditor() {
    // Bersihkan file Google Drive yang baru diunggah tetapi batal disimpan.
    for (const item of formItems) {
      if (item.kind === "file" && !item.id && item.drive_upload_id) {
        void deletePendingDriveUpload(item.drive_upload_id);
      }
    }
    setEditorOpen(false);
    setEditingId(null);
    setFormItems([]);
    setFormError("");
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (uploading) return setFormError("Tunggu proses unggah file selesai terlebih dahulu.");
    if (!form.external_url.trim() && formItems.length === 0) {
      return setFormError("Wajib mengisi minimal 1 tautan eksternal atau melampirkan file sebelum menyimpan.");
    }
    setSaving(true);
    const res = await saveCompanyTemplate(form, editingId, formItemsToModuleAttachments(formItems));
    setSaving(false);
    if (!res.ok) return setFormError(res.message);

    setEditorOpen(false);
    setEditingId(null);
    setFormItems([]);
    setFeedback({
      ok: true,
      text: editingId ? `Template "${form.title.trim()}" berhasil diperbarui.` : `Template "${form.title.trim()}" berhasil ditambahkan.`,
    });
    router.refresh();
  }

  async function handleTogglePin(item: CompanyTemplate) {
    setFeedback(null);
    setBusyId(item.id);
    const res = await toggleTemplatePin(item.id, !item.is_pinned);
    setBusyId(null);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setFeedback({
      ok: true,
      text: !item.is_pinned ? `"${item.title}" disematkan sebagai Unggulan.` : `Sematkan dilepas dari "${item.title}".`,
    });
    router.refresh();
  }

  async function handleQuickStatus(item: CompanyTemplate, nextStatus: TemplateStatus) {
    if (nextStatus === item.status) return;
    setFeedback(null);
    setBusyId(item.id);
    const res = await quickUpdateTemplateStatus(item.id, nextStatus);
    setBusyId(null);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setFeedback({
      ok: true,
      text: `Status "${item.title}" diubah menjadi ${TEMPLATE_STATUS_INFO[nextStatus].label}.`,
    });
    router.refresh();
  }

  async function handleDelete(item: CompanyTemplate) {
    if (!window.confirm(`Hapus "${item.title}" dari Perpustakaan Template? File unggahan terkait (jika ada) akan dipindahkan ke Sampah Google Drive.`)) {
      return;
    }
    setFeedback(null);
    setBusyId(item.id);
    const res = await deleteCompanyTemplate(item.id);
    setBusyId(null);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setFeedback({ ok: true, text: `"${item.title}" berhasil dihapus.` });
    router.refresh();
  }

  async function copyUrl(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setFeedback({ ok: false, text: "Gagal menyalin link. Silakan klik kanan lalu salin tautan." });
    }
  }

  const resetFilters = () => {
    setQ("");
    setCategories([]);
    setDepts([]);
    setStatusFilters([]);
    setPlatformFilters([]);
    setOnlyReviewNote(false);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Perpustakaan Perusahaan</p>
          <h1 className="text-2xl font-bold text-slate-900">Template &amp; Materi</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Template siap pakai (Canva, Word, Excel, PDF, Google Docs) dan materi resmi perusahaan dalam satu tempat.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openNew}
            className="rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
          >
            + Tambah template
          </button>
        )}
      </div>

      {/* Ringkasan & Pencarian */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari judul, topik, catatan, atau pembuat (mis. Compro, Aquagrowth, Kop Surat, PKS)…"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-600/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as TemplateSort)}
              searchable={false}
              ariaLabel="Urutkan template"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              options={Object.entries(TEMPLATE_SORTS).map(([k, lbl]) => ({
                value: k,
                label: `Urut: ${lbl}`,
              }))}
            />

            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              aria-expanded={filterOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                filterOpen || activeFilterCount > 0
                  ? "border-brand-600 bg-brand-50 text-brand-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span aria-hidden>⛃</span>
              <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
            </button>

            {(activeFilterCount > 0 || q || categories.length > 0) && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {filterOpen && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Departemen</span>
              <SearchableMultiSelect
                values={depts}
                onChange={setDepts}
                placeholder="Semua departemen"
                selectedLabel={(n) => `${n} departemen`}
                ariaLabel="Departemen"
                searchPlaceholder="Cari departemen…"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={[
                  { value: "UMUM", label: "Umum (Lintas Dept)" },
                  ...departments.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
                ]}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Status dokumen</span>
              <SearchableMultiSelect
                values={statusFilters}
                onChange={(vals) => setStatusFilters(vals as TemplateStatus[])}
                searchable={false}
                disabled={view === "archived"}
                placeholder="Semua status"
                selectedLabel={(n) => `${n} status`}
                ariaLabel="Status dokumen"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                options={TEMPLATE_STATUS_KEYS.filter((k) => view === "all" || k !== "archived").map((k) => ({
                  value: k,
                  label: TEMPLATE_STATUS_INFO[k].label,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Platform</span>
              <SearchableMultiSelect
                values={platformFilters}
                onChange={setPlatformFilters}
                placeholder="Semua platform"
                selectedLabel={(n) => `${n} platform`}
                ariaLabel="Platform"
                searchPlaceholder="Cari platform…"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                options={platformOptions.map((p) => ({ value: p, label: p }))}
              />
            </div>

            <label className="flex items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyReviewNote}
                onChange={(e) => setOnlyReviewNote(e.target.checked)}
                className="h-4 w-4 accent-brand-700"
              />
              <span>Ada catatan revisi</span>
            </label>
          </div>
        )}

        {/* Tab Aktif vs Arsip vs Semua */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "active", label: `Aktif (${activeCount})` },
                { key: "archived", label: `Arsip / Referensi (${archivedCount})` },
                { key: "all", label: `Semua (${templates.length})` },
              ] as { key: TemplateViewTab; label: string }[]
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setView(t.key);
                  if (t.key === "archived") setStatusFilters([]);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  view === t.key && !hasQuery
                    ? "bg-brand-800 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {hasQuery ? (
            <span className="text-xs font-medium text-brand-800">
              Pencarian mencakup Aktif &amp; Arsip · ditemukan <strong>{visible.length}</strong> item
            </span>
          ) : (
            <span className="text-xs text-slate-500">
              Menampilkan <strong>{visible.length}</strong> item
            </span>
          )}
        </div>

        {/* Filter Kategori (hanya tampilkan kategori berisi > 0 agar tidak perlu scroll melewati opsi kosong, bisa pilih lebih dari satu) */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategories([])}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              categories.length === 0
                ? "bg-brand-700 text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            Semua kategori ({countsByCategory.total})
          </button>
          {SORTED_TEMPLATE_CATEGORIES.filter((c) => (countsByCategory.map.get(c.key) ?? 0) > 0 || categories.includes(c.key)).map(
            (c) => {
              const count = countsByCategory.map.get(c.key) ?? 0;
              const active = categories.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => toggleCategory(c.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-brand-700 text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {active ? "✓ " : ""}
                  {c.shortLabel} ({count})
                </button>
              );
            },
          )}
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
            feedback.ok
              ? "border-brand-200 bg-brand-50 text-brand-900"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-semibold opacity-70 hover:opacity-100">
            Tutup
          </button>
        </div>
      )}

      {/* Daftar Kartu Template & Materi */}
      {visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-semibold text-slate-800">Tidak ada template atau materi yang cocok.</p>
          <p className="text-xs text-slate-500">
            {view === "active" && !hasQuery && archivedCount > 0
              ? `Coba buka tab "Arsip / Referensi (${archivedCount})" atau ketik kata kunci di kotak pencarian.`
              : "Coba ubah kata kunci pencarian atau hapus filter kategori/departemen."}
          </p>
          {(q || categories.length > 0 || depts.length > 0 || statusFilters.length > 0 || platformFilters.length > 0 || onlyReviewNote) && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset filter
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
          {visible.map((item) => {
            const catDef = TEMPLATE_CATEGORY_MAP[item.category];
            const statusDef = TEMPLATE_STATUS_INFO[item.status];
            const atts = attachmentsByTemplate[item.id] ?? [];
            const platformLabel = item.platform || (item.external_url ? detectPlatformFromUrl(item.external_url) : atts.length > 0 ? "Google Drive" : "");
            const deptLabel = item.dept_code ? (deptNameByCode.get(item.dept_code) ? `${item.dept_code}` : item.dept_code) : "Umum";
            const isBusy = busyId === item.id;
            const isOpen = Boolean(expandedCards[item.id]);

            return (
              <article
                key={item.id}
                role="button"
                tabIndex={0}
                aria-expanded={isOpen}
                onClick={() => toggleCard(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleCard(item.id);
                  }
                }}
                className={`cursor-pointer rounded-2xl border transition-all ${
                  isOpen
                    ? "border-brand-400 bg-white shadow-md ring-1 ring-brand-200/70"
                    : item.is_pinned
                      ? "border-brand-300 bg-brand-50/25 shadow-xs hover:border-brand-400"
                      : "border-slate-200 bg-white shadow-xs hover:border-brand-300 hover:bg-slate-50/60"
                }`}
              >
                {/* Header ringkas kartu */}
                <div className="flex items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.is_pinned && (
                        <span className="rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-semibold text-white">
                          ★ Unggulan
                        </span>
                      )}
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusDef.style}`}>
                        {statusDef.shortLabel}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {catDef.shortLabel}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {deptLabel}
                      </span>
                      {platformLabel && (
                        <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {platformLabel}
                        </span>
                      )}
                    </div>

                    <h2 className="mt-1.5 text-base font-bold leading-snug text-slate-900">
                      <Highlight text={item.title} terms={qTerms} />
                    </h2>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      {item.sub_label && (
                        <span>
                          Topik: <Highlight text={item.sub_label} terms={qTerms} />
                        </span>
                      )}
                      {item.last_updated_on && <span>· Update {formatDate(item.last_updated_on)}</span>}
                      {item.review_note && !isOpen && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                          Ada catatan revisi
                        </span>
                      )}
                      {atts.length > 0 && !isOpen && (
                        <span className="font-medium text-brand-700">· {atts.length} file Drive</span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {!isOpen && item.external_url && (
                      <a
                        href={item.external_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="hidden rounded-lg bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800 sm:inline-flex"
                      >
                        Buka ↗
                      </a>
                    )}
                    <span
                      aria-hidden
                      className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs transition-transform duration-200 ${
                        isOpen
                          ? "rotate-180 border-brand-300 bg-brand-50 text-brand-800"
                          : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      ▾
                    </span>
                  </div>
                </div>

                {/* Detail lengkap saat kartu di-expand */}
                {isOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5"
                  >
                    {item.description && (
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Keterangan / Konteks</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                          <Highlight text={item.description} terms={qTerms} />
                        </p>
                      </div>
                    )}

                    {item.review_note && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
                        <p className="font-semibold text-amber-900">Catatan revisi / perhatian:</p>
                        <p className="mt-0.5 whitespace-pre-wrap">
                          <Highlight text={item.review_note} terms={qTerms} />
                        </p>
                      </div>
                    )}

                    {/* Tombol buka link eksternal + daftar file Google Drive */}
                    <div className="flex flex-col gap-2">
                      {item.external_url && (
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={item.external_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                          >
                            <span>
                              {platformLabel && platformLabel !== "Link Eksternal"
                                ? `Buka di ${platformLabel}`
                                : "Buka Link"}
                            </span>
                            <span aria-hidden>↗</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => void copyUrl(item.id, item.external_url!)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {copiedId === item.id ? "✓ Tersalin" : "Salin link"}
                          </button>
                        </div>
                      )}

                      {atts.length > 0 && (
                        <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-600">
                              File terlampir ({atts.length})
                            </span>
                            {atts.length > 1 && (
                              <Link
                                href={`/template/${item.id}/lampiran`}
                                className="text-[11px] font-semibold text-brand-700 hover:underline"
                              >
                                📁 Buka Galeri ({atts.length})
                              </Link>
                            )}
                          </div>
                          <ul className="flex flex-col gap-1">
                            {atts.map((att) => {
                              const href = moduleAttachmentHref(att);
                              const isDrive = att.kind === "gdrive" && Boolean(att.drive_upload_id);
                              const ext =
                                att.kind === "link"
                                  ? "Link"
                                  : (att.name.split(".").pop()?.slice(0, 6) ?? "File");
                              return (
                                <li key={att.id} className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                    <span className="shrink-0 rounded bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 ring-1 ring-slate-200">
                                      {ext}
                                    </span>
                                    {href ? (
                                      <a
                                        href={href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="min-w-0 truncate font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                                      >
                                        {att.name}
                                      </a>
                                    ) : (
                                      <span className="min-w-0 truncate text-slate-600">{att.name}</span>
                                    )}
                                    {isDrive && att.size_bytes ? (
                                      <span className="shrink-0 text-[11px] text-slate-400">
                                        ({formatBytesId(att.size_bytes)})
                                      </span>
                                    ) : null}
                                  </div>
                                  {isDrive && href && (
                                    <a
                                      href={`${href}?unduh=1`}
                                      className="shrink-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                    >
                                      Unduh
                                    </a>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {!item.external_url && atts.length === 0 && (
                        <p className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                          Tautan belum tersedia — hubungi pembuat
                        </p>
                      )}
                    </div>

                    {/* Footer metadata + aksi cepat pengelola */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-500">
                      <span>
                        {item.last_updated_on ? `Update ${formatDate(item.last_updated_on)}` : "Tanpa tanggal"}
                        {item.updated_by_label ? ` · ${item.updated_by_label}` : ""}
                      </span>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SearchableSelect
                            value={item.status}
                            disabled={isBusy}
                            searchable={false}
                            ariaLabel={`Ubah status ${item.title}`}
                            onChange={(v) => void handleQuickStatus(item, v as TemplateStatus)}
                            className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700 disabled:opacity-50"
                            options={TEMPLATE_STATUS_KEYS.map((k) => ({
                              value: k,
                              label: TEMPLATE_STATUS_INFO[k].shortLabel,
                            }))}
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleTogglePin(item)}
                            title={item.is_pinned ? "Lepas dari Unggulan" : "Sematkan sebagai Unggulan"}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium disabled:opacity-50 ${
                              item.is_pinned
                                ? "border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            {item.is_pinned ? "★ Pin" : "☆ Pin"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEdit(item)}
                            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(item)}
                            className="rounded-md border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            Hapus
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Tambah / Ubah Template */}
      {editorOpen && canManage && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          onClick={closeEditor}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingId ? "Ubah Template / Materi" : "Tambah Template / Materi Baru"}
                </h2>
                <p className="text-xs text-slate-500">
                  Bisa berupa link Canva/Google Docs, file unggahan Word/Excel/PDF/PPT ke Google Drive, atau keduanya sekaligus.
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                aria-label="Tutup"
                className="rounded-lg px-2.5 py-1 text-sm font-medium text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="mt-4 flex flex-col gap-3.5">
              <label className={labelClass}>
                <span>Judul template / materi *</span>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Contoh: Company Profile Crustea 2026 (ID) atau Template PKS Kemitraan"
                  className={inputClass}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className={labelClass}>
                  <span>Kategori *</span>
                  <SearchableSelect
                    value={form.category}
                    onChange={(v) => setForm({ ...form, category: v as TemplateCategory })}
                    ariaLabel="Kategori"
                    searchPlaceholder="Cari kategori…"
                    className={inputClass}
                    options={SORTED_TEMPLATE_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))}
                  />
                  <span className="font-normal text-[11px] text-slate-500">
                    {TEMPLATE_CATEGORY_MAP[form.category].hint}
                  </span>
                </div>

                <label className={labelClass}>
                  <span>Topik / Sub-label (opsional)</span>
                  <input
                    type="text"
                    maxLength={100}
                    value={form.sub_label}
                    onChange={(e) => setForm({ ...form, sub_label: e.target.value })}
                    placeholder="Contoh: Company Profile, Aquagrowth, HR, Legal"
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className={labelClass}>
                  <span>Departemen pemilik</span>
                  <SearchableSelect
                    value={form.dept_code}
                    onChange={(v) => setForm({ ...form, dept_code: v })}
                    ariaLabel="Departemen pemilik"
                    searchPlaceholder="Cari departemen…"
                    className={inputClass}
                    options={[
                      { value: "", label: "Umum (Semua Dept)" },
                      ...departments.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })),
                    ]}
                  />
                </div>

                <div className={labelClass}>
                  <span>Status dokumen *</span>
                  <SearchableSelect
                    value={form.status}
                    onChange={(v) => setForm({ ...form, status: v as TemplateStatus })}
                    searchable={false}
                    ariaLabel="Status dokumen"
                    className={inputClass}
                    options={TEMPLATE_STATUS_KEYS.map((k) => ({
                      value: k,
                      label: TEMPLATE_STATUS_INFO[k].label,
                    }))}
                  />
                </div>

                <label className={labelClass}>
                  <span>Tanggal pembaruan</span>
                  <input
                    type="date"
                    value={form.last_updated_on}
                    onChange={(e) => setForm({ ...form, last_updated_on: e.target.value })}
                    className={inputClass}
                  />
                  <DatePreview value={form.last_updated_on} compact />
                </label>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-2 text-xs font-medium text-brand-900">
                <input
                  type="checkbox"
                  checked={form.is_pinned}
                  onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })}
                  className="h-4 w-4 accent-brand-700"
                />
                <span>★ Sematkan sebagai Unggulan (selalu tampil di bagian paling atas daftar)</span>
              </label>

              {/* Link Eksternal */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className={`${labelClass} sm:col-span-2`}>
                  <span>Link eksternal utama (Canva, Google Docs/Sheets/Slides, dsb.)</span>
                  <AutoUrlInput
                    ariaLabel="Link eksternal utama"
                    value={form.external_url}
                    onChange={(nextUrl) => {
                      const auto = detectPlatformFromUrl(nextUrl);
                      setForm((prev) => ({
                        ...prev,
                        external_url: nextUrl,
                        platform: prev.platform && prev.platform !== detectPlatformFromUrl(prev.external_url) ? prev.platform : auto,
                      }));
                    }}
                    placeholder="https://www.canva.com/... atau https://docs.google.com/..."
                    className={inputClass}
                  />
                </label>

                <label className={labelClass}>
                  <span>Platform (otomatis)</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={form.platform}
                    onChange={(e) => setForm({ ...form, platform: e.target.value })}
                    placeholder="Canva / Google Docs"
                    className={inputClass}
                  />
                </label>
              </div>

              {/* File Google Drive (Word/Excel/PDF/PPT/Link tambahan) */}
              <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-semibold text-slate-800">
                  Unggah file langsung ke Google Drive (Word, Excel, PDF, PPT, gambar) atau link tambahan
                </p>
                <p className="text-[11px] text-slate-500">
                  Disimpan otomatis di folder{" "}
                  <span className="font-mono text-slate-700">
                    Crustea Portal/Template/{TEMPLATE_CATEGORY_MAP[form.category].folderName}
                  </span>
                </p>
                <FileOrLinkInput
                  compact
                  items={formItems}
                  onChange={setFormItems}
                  onUploadingChange={setUploading}
                  uploadContext={{
                    module: "template",
                    purpose: "file",
                    sublabel: form.category,
                    employeeId,
                  }}
                />
              </div>

              <label className={labelClass}>
                <span>Keterangan / Cara pakai (opsional)</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Jelaskan singkat kegunaan template ini, kapan dipakai, atau perubahan terakhirnya."
                  className={inputClass}
                />
              </label>

              <label className={labelClass}>
                <span>Catatan revisi / perhatian (opsional)</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={form.review_note}
                  onChange={(e) => setForm({ ...form, review_note: e.target.value })}
                  placeholder="Mis. 'Foto EBII masih versi lama, perlu update sebelum kirim ke investor'."
                  className={inputClass}
                />
              </label>

              {formError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{formError}</p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={closeEditor}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {saving ? "Menyimpan…" : editingId ? "Simpan perubahan" : "Simpan template"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

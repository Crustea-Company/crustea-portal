"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import AutoUrlInput from "@/components/AutoUrlInput";
import DatePreview from "@/components/DatePreview";
import Highlight from "@/components/Highlight";
import PicGroupCard from "@/components/PicGroupCard";
import SearchableSelect from "@/components/SearchableSelect";
import CollapsibleCard from "@/components/CollapsibleCard";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { groupItemsByPic } from "@/lib/group-by-pic";
import { deletePendingDriveUpload } from "@/lib/drive-client";
import { formatDate } from "@/lib/format";
import { formatBytesId } from "@/lib/gdrive-rules";
import {
  formItemsToModuleAttachments,
  moduleAttachmentHref,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import { searchTerms } from "@/lib/search";
import {
  DM_CONTENT_KINDS,
  DM_CONTENT_SORTS,
  DM_KANBAN_STATUSES,
  DM_LANGUAGES,
  DM_PILLAR_KEYS,
  DM_PILLAR_LABEL,
  DM_PLATFORMS,
  DM_STATUS_INFO,
  DM_STATUS_KEYS,
  buildMonthCalendarGrid,
  filterDmContentItems,
  shiftMonthYm,
  type DmContentInput,
  type DmContentItem,
  type DmContentKind,
  type DmContentRequestInput,
  type DmContentSort,
  type DmContentStatus,
  type DmLanguage,
  type DmPillar,
} from "@/lib/digital-marketing";
import {
  deleteDmContent,
  quickUpdateDmStatus,
  saveDmContent,
  submitDmContentRequest,
} from "./actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-xs font-semibold text-slate-700";

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function formatMonthTitle(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${m[1]}-${m[2]}-01T00:00:00Z`),
  );
}

function emptyEditor(): DmContentInput {
  return {
    title: "",
    content_kind: "social",
    pillar: "edukasi_budidaya",
    platforms: ["Instagram Feed"],
    language: "",
    status: "idea",
    publish_date: "",
    pic_content_id: "",
    pic_content_label: "",
    pic_design_id: "",
    pic_design_label: "",
    hook: "",
    key_points: "",
    caption: "",
    cta: "",
    design_url: "",
    published_links: {},
    notes: "",
  };
}

function emptyRequest(): DmContentRequestInput {
  return {
    title: "",
    content_kind: "social",
    pillar: "actual_activity",
    platforms: ["Instagram Feed"],
    publish_date: "",
    key_points: "",
    design_url: "",
    notes: "",
  };
}

export default function ContentBoard({
  items,
  attachmentsByItem,
  employees,
  employeeId,
  canManage,
  today,
  initial,
}: {
  items: DmContentItem[];
  attachmentsByItem: Record<string, ModuleAttachmentRow[]>;
  employees: { id: string; full_name: string; dept_code: string | null }[];
  employeeId: string;
  canManage: boolean;
  today: string;
  initial: {
    q: string;
    kind: string;
    itemId: string;
    view: "daftar" | "kanban" | "kalender" | "pic";
  };
}) {
  const router = useRouter();
  const [view, setView] = useState<"daftar" | "kanban" | "kalender" | "pic">(initial.view);
  const [kindTab, setKindTab] = useState<"all" | "social" | "article" | "requests">(
    initial.kind === "article" ? "article" : initial.kind === "social" ? "social" : "all",
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [pillarFilter, setPillarFilter] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [picFilter, setPicFilter] = useState("");
  const [sort, setSort] = useState<DmContentSort>("date_desc");
  const [filterOpen, setFilterOpen] = useState(false);
  const [q, setQ] = useState(initial.q);
  const [calMonth, setCalMonth] = useState(today.slice(0, 7));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() =>
    initial.itemId ? { [initial.itemId]: true } : {},
  );

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  // Modal Detail (baca-saja untuk Kanban/Kalender) atau Editor (pengelola DM)
  const [detailItem, setDetailItem] = useState<DmContentItem | null>(null);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DmContentInput>(() => emptyEditor());
  const [formItems, setFormItems] = useState<AttachmentItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Modal Request Konten / Desain (semua karyawan aktif)
  const [reqOpen, setReqOpen] = useState(false);
  const [reqForm, setReqForm] = useState<DmContentRequestInput>(emptyRequest);
  const [reqItems, setReqItems] = useState<AttachmentItem[]>([]);
  const [reqUploading, setReqUploading] = useState(false);
  const [reqSaving, setReqSaving] = useState(false);
  const [reqError, setReqError] = useState("");

  const qTerms = useMemo(() => searchTerms(q), [q]);

  const counts = useMemo(() => {
    let social = 0;
    let article = 0;
    let requests = 0;
    let inReview = 0;
    for (const it of items) {
      if (it.content_kind === "social") social++;
      else article++;
      if (it.is_request) requests++;
      if (it.status === "review") inReview++;
    }
    return { total: items.length, social, article, requests, inReview };
  }, [items]);

  const picOptions = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.pic_content_label) set.add(it.pic_content_label);
      if (it.pic_design_label) set.add(it.pic_design_label);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "id"));
  }, [items]);

  const activeFilterCount = [statusFilter, pillarFilter, platformFilter, picFilter].filter(Boolean).length;

  const filtered = useMemo(
    () =>
      filterDmContentItems(items, {
        kind: kindTab === "social" || kindTab === "article" ? kindTab : undefined,
        onlyRequests: kindTab === "requests",
        status: statusFilter,
        pillar: pillarFilter,
        platform: platformFilter,
        pic: picFilter,
        q,
        sort,
      }),
    [items, kindTab, statusFilter, pillarFilter, platformFilter, picFilter, q, sort],
  );

  // Kelompokkan item berdasar tanggal tayang untuk Kalender Bulanan
  const calCells = useMemo(() => buildMonthCalendarGrid(calMonth), [calMonth]);
  const itemsByDate = useMemo(() => {
    const map = new Map<string, DmContentItem[]>();
    for (const it of filtered) {
      if (!it.publish_date) continue;
      const bucket = map.get(it.publish_date);
      if (bucket) bucket.push(it);
      else map.set(it.publish_date, [it]);
    }
    return map;
  }, [filtered]);
  const unscheduledInCal = useMemo(() => filtered.filter((it) => !it.publish_date), [filtered]);

  function itemToEditor(it: DmContentItem): DmContentInput {
    return {
      title: it.title,
      content_kind: it.content_kind,
      pillar: it.pillar,
      platforms: it.platforms,
      language: it.language ?? "",
      status: it.status,
      publish_date: it.publish_date ?? "",
      pic_content_id: it.pic_content_id ?? "",
      pic_content_label: it.pic_content_label ?? "",
      pic_design_id: it.pic_design_id ?? "",
      pic_design_label: it.pic_design_label ?? "",
      hook: it.hook ?? "",
      key_points: it.key_points ?? "",
      caption: it.caption ?? "",
      cta: it.cta ?? "",
      design_url: it.design_url ?? "",
      published_links: { ...it.published_links },
      notes: it.notes ?? "",
    };
  }

  function discardPending(list: AttachmentItem[]) {
    for (const item of list) {
      if (item.kind === "file" && !item.id && item.drive_upload_id) {
        void deletePendingDriveUpload(item.drive_upload_id);
      }
    }
  }

  function openNewContent() {
    setFormError("");
    setEditingId(null);
    const base = emptyEditor();
    if (kindTab === "article") {
      base.content_kind = "article";
      base.pillar = "artikel_website";
      base.platforms = ["Website / Blog"];
      base.language = "ID";
    }
    setForm(base);
    setFormItems([]);
    setEditorOpen(true);
  }

  function openCard(it: DmContentItem) {
    if (canManage) {
      setFormError("");
      setEditingId(it.id);
      setForm(itemToEditor(it));
      setFormItems(moduleAttachmentsToFormItems(attachmentsByItem[it.id] ?? [], employeeId));
      setEditorOpen(true);
    } else {
      setDetailItem(it);
    }
  }

  function closeEditor() {
    discardPending(formItems);
    setEditorOpen(false);
    setEditingId(null);
    setFormItems([]);
    setFormError("");
  }

  function closeRequest() {
    discardPending(reqItems);
    setReqOpen(false);
    setReqItems([]);
    setReqError("");
  }

  function togglePlatform(list: string[], plat: string): string[] {
    return list.includes(plat) ? list.filter((p) => p !== plat) : [...list, plat];
  }

  async function handleSaveEditor(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (uploading) return setFormError("Tunggu unggahan file selesai terlebih dahulu.");
    setSaving(true);
    const res = await saveDmContent(form, editingId, formItemsToModuleAttachments(formItems));
    setSaving(false);
    if (!res.ok) return setFormError(res.message);

    setEditorOpen(false);
    setEditingId(null);
    setFormItems([]);
    setFeedback({
      ok: true,
      text: editingId ? `Konten "${form.title.trim()}" berhasil diperbarui.` : `Konten "${form.title.trim()}" berhasil ditambahkan.`,
    });
    router.refresh();
  }

  async function handleSendRequest(e: React.FormEvent) {
    e.preventDefault();
    setReqError("");
    if (reqUploading) return setReqError("Tunggu unggahan file selesai terlebih dahulu.");
    setReqSaving(true);
    const res = await submitDmContentRequest(reqForm, formItemsToModuleAttachments(reqItems));
    setReqSaving(false);
    if (!res.ok) return setReqError(res.message);

    setReqOpen(false);
    setReqForm(emptyRequest());
    setReqItems([]);
    setFeedback({
      ok: true,
      text: `Request konten "${reqForm.title.trim()}" terkirim ke tahap Ide/Brief dan notifikasi sudah dikirim ke tim Digital Marketing.`,
    });
    router.refresh();
  }

  async function handleQuickStatus(it: DmContentItem, nextStatus: DmContentStatus) {
    if (nextStatus === it.status) return;
    setFeedback(null);
    setBusyId(it.id);
    const res = await quickUpdateDmStatus(it.id, nextStatus);
    setBusyId(null);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setFeedback({ ok: true, text: `Status "${it.title}" diubah ke ${DM_STATUS_INFO[nextStatus].label}.` });
    router.refresh();
  }

  async function handleDelete(it: DmContentItem) {
    if (!window.confirm(`Hapus konten "${it.title}"? File bahan Google Drive terkait juga akan dipindahkan ke Sampah.`)) {
      return;
    }
    setFeedback(null);
    setBusyId(it.id);
    const res = await deleteDmContent(it.id);
    setBusyId(null);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setEditorOpen(false);
    setEditingId(null);
    setFeedback({ ok: true, text: `Konten "${it.title}" berhasil dihapus.` });
    router.refresh();
  }

  async function copyCaption(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setFeedback({ ok: false, text: "Gagal menyalin teks." });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Digital Marketing</p>
          <h1 className="text-2xl font-bold text-slate-900">Content Planning</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Kelola jadwal konten media sosial multi-platform, artikel website, serta permintaan desain/konten dari divisi lain.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setReqError("");
              setReqForm(emptyRequest());
              setReqItems([]);
              setReqOpen(true);
            }}
            className="rounded-lg border border-brand-600 bg-brand-50 px-3.5 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-100"
          >
            + Request Konten / Desain
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openNewContent}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              + Buat Konten
            </button>
          )}
        </div>
      </div>

      {/* Bar Filter & Pengalih Tampilan */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        {/* Tab Jenis & Pengalih Tampilan (Daftar / Kanban / Kalender) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "all", label: `Semua (${counts.total})` },
                { key: "social", label: `Media Sosial (${counts.social})` },
                { key: "article", label: `Artikel Website (${counts.article})` },
                { key: "requests", label: `Request Divisi (${counts.requests})` },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setKindTab(t.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  kindTab === t.key
                    ? "bg-brand-800 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            {(
              [
                { key: "daftar", label: "Daftar" },
                { key: "kanban", label: "Kanban" },
                { key: "kalender", label: "Kalender" },
                { key: "pic", label: "Per PIC" },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setView(m.key)}
                className={`rounded-lg px-3 py-1.5 transition-colors ${
                  view === m.key ? "bg-white text-brand-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Baris Pencarian + Urutkan + Tombol Filter */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari judul, hook, caption, PIC…"
            className="flex-1 rounded-xl border border-slate-300 bg-slate-50/70 px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white"
          />
          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={sort}
              onChange={(v) => setSort(v as DmContentSort)}
              options={Object.entries(DM_CONTENT_SORTS).map(([k, lbl]) => ({ value: k, label: `Urut: ${lbl}` }))}
              searchable={false}
              ariaLabel="Urutkan konten"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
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

            {(activeFilterCount > 0 || q) && (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setStatusFilter("");
                  setPillarFilter("");
                  setPlatformFilter("");
                  setPicFilter("");
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Panel Filter buka-tutup */}
        {filterOpen && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Pilar konten</span>
              <SearchableSelect
                value={pillarFilter}
                onChange={setPillarFilter}
                options={[
                  { value: "", label: "Semua pilar" },
                  ...[...DM_PILLAR_KEYS]
                    .sort((a, b) => {
                      if (a === "lainnya" || b === "lainnya") return a === "lainnya" ? 1 : -1;
                      return DM_PILLAR_LABEL[a].localeCompare(DM_PILLAR_LABEL[b], "id");
                    })
                    .map((k) => ({ value: k, label: DM_PILLAR_LABEL[k] })),
                ]}
                searchPlaceholder="Cari pilar…"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              />
            </div>
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Platform / Format</span>
              <SearchableSelect
                value={platformFilter}
                onChange={setPlatformFilter}
                options={[
                  { value: "", label: "Semua platform" },
                  ...[...DM_PLATFORMS].sort((a, b) => a.localeCompare(b, "id")).map((p) => ({ value: p, label: p })),
                ]}
                searchPlaceholder="Cari platform…"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              />
            </div>
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Status tahap</span>
              <SearchableSelect
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: "", label: "Semua status" },
                  ...DM_STATUS_KEYS.map((k) => ({ value: k, label: DM_STATUS_INFO[k].label })),
                ]}
                searchable={false}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              />
            </div>
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>PIC Konten / Desain</span>
              <SearchableSelect
                value={picFilter}
                onChange={setPicFilter}
                options={[
                  { value: "", label: "Semua PIC" },
                  ...picOptions.map((p) => ({ value: p, label: p })),
                ]}
                searchPlaceholder="Cari PIC…"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              />
            </div>
          </div>
        )}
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

      {/* TAMPILAN 1: DAFTAR (Kartu yang bisa diklik untuk expand detail) */}
      {view === "daftar" && (
        filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            Belum ada konten yang cocok dengan filter ini.
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {filtered.map((it) => {
              const st = DM_STATUS_INFO[it.status];
              const atts = attachmentsByItem[it.id] ?? [];
              const pubEntries = Object.entries(it.published_links);
              const isBusy = busyId === it.id;
              const isOpen = Boolean(expandedIds[it.id]);

              return (
                <article
                  key={it.id}
                  onClick={() => toggleExpand(it.id)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleExpand(it.id);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border transition-all ${
                    isOpen
                      ? "border-brand-400 bg-white shadow-md ring-1 ring-brand-200/70"
                      : "border-slate-200 bg-white shadow-xs hover:border-brand-300 hover:bg-slate-50/60"
                  }`}
                >
                  {/* Header ringkas kartu */}
                  <div className="flex items-start justify-between gap-3 p-3.5 sm:p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>
                          {st.shortLabel}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {DM_PILLAR_LABEL[it.pillar]}
                        </span>
                        {it.language && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                            {it.language}
                          </span>
                        )}
                        {it.is_request && (
                          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            Request{it.requested_dept ? ` · ${it.requested_dept}` : ""}
                            {it.requester?.full_name ? ` (${it.requester.full_name})` : ""}
                          </span>
                        )}
                        {it.publish_date && (
                          <span className="text-xs font-medium text-slate-600">
                            · Tayang {formatDate(it.publish_date)}
                          </span>
                        )}
                      </div>

                      <h2 className="mt-1.5 text-sm font-bold leading-snug text-slate-900 sm:text-base">
                        <Highlight text={it.title} terms={qTerms} />
                      </h2>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                        {it.platforms.map((p) => (
                          <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                            {p}
                          </span>
                        ))}
                        {(it.pic_content_label || it.pic_design_label) && (
                          <span className="text-slate-500">
                            · PIC:{" "}
                            {[
                              it.pic_content_label ? `Konten ${it.pic_content_label}` : null,
                              it.pic_design_label ? `Desain ${it.pic_design_label}` : null,
                            ]
                              .filter(Boolean)
                              .join(" / ")}
                          </span>
                        )}
                        {!isOpen && (atts.length > 0 || it.design_url || pubEntries.length > 0) && (
                          <span className="text-brand-700">
                            ·{" "}
                            {[
                              it.design_url ? "Desain" : null,
                              pubEntries.length > 0 ? `${pubEntries.length} link tayang` : null,
                              atts.length > 0 ? `${atts.length} file` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Ikon expand + pintasan kanan */}
                    <div className="flex shrink-0 items-center gap-2">
                      {!isOpen && it.design_url && (
                        <a
                          href={it.design_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="hidden rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 sm:inline-flex"
                        >
                          Desain ↗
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

                  {/* Isi lengkap saat kartu di-expand */}
                  {isOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/50 px-3.5 py-3.5 sm:px-4"
                    >
                      <dl className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                        <div>
                          <dt className="text-slate-500">Jenis</dt>
                          <dd className="font-semibold text-slate-800">{DM_CONTENT_KINDS[it.content_kind]}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Tanggal tayang</dt>
                          <dd className="font-semibold text-slate-800">
                            {it.publish_date ? formatDate(it.publish_date) : "Belum dijadwal"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">PIC Konten / Penulis</dt>
                          <dd className="font-semibold text-slate-800">{it.pic_content_label || "-"}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">PIC Desain / Video</dt>
                          <dd className="font-semibold text-slate-800">{it.pic_design_label || "-"}</dd>
                        </div>
                      </dl>

                      {it.hook && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Hook</p>
                          <p className="mt-0.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800">
                            <Highlight text={it.hook} terms={qTerms} />
                          </p>
                        </div>
                      )}

                      {it.key_points && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Isi Utama / Brief</p>
                          <p className="mt-0.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800">
                            <Highlight text={it.key_points} terms={qTerms} />
                          </p>
                        </div>
                      )}

                      {it.caption && (
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Caption &amp; Hashtag</p>
                            <button
                              type="button"
                              onClick={() => void copyCaption(it.id, it.caption!)}
                              className="text-xs font-semibold text-brand-700 hover:underline"
                            >
                              {copiedId === it.id ? "✓ Tersalin" : "Salin caption"}
                            </button>
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800">
                            <Highlight text={it.caption} terms={qTerms} />
                          </p>
                        </div>
                      )}

                      {it.cta && (
                        <div className="text-xs text-slate-700">
                          <span className="font-semibold text-slate-600">Call to Action (CTA): </span>
                          {it.cta}
                        </div>
                      )}

                      {it.notes && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                          <span className="font-semibold">Catatan: </span>
                          <span className="whitespace-pre-wrap">
                            <Highlight text={it.notes} terms={qTerms} />
                          </span>
                        </div>
                      )}

                      {/* Tautan Desain, Link Tayang per Platform, & File Google Drive */}
                      <div className="flex flex-wrap items-center gap-2">
                        {it.design_url && (
                          <a
                            href={it.design_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                          >
                            Buka Desain / Dokumen ↗
                          </a>
                        )}
                        {pubEntries.map(([plat, url]) => (
                          <a
                            key={plat}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Tayang: {plat} ↗
                          </a>
                        ))}
                        {atts.length > 1 && (
                          <Link
                            href={`/digital-marketing/${it.id}/lampiran`}
                            className="inline-flex items-center gap-1 rounded-lg border border-brand-600 bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                          >
                            📁 Buka Galeri ({atts.length})
                          </Link>
                        )}
                      </div>

                      {atts.length > 0 && (
                        <div className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white p-2.5">
                          <p className="text-[11px] font-semibold text-slate-600">File Bahan Terlampir ({atts.length})</p>
                          <ul className="flex flex-col gap-1">
                            {atts.map((att) => {
                              const href = moduleAttachmentHref(att);
                              const isDrive = att.kind === "gdrive" && Boolean(att.drive_upload_id);
                              return (
                                <li key={att.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                    <a
                                      href={href ?? "#"}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-w-0 truncate font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900"
                                    >
                                      {att.name}
                                    </a>
                                    {isDrive && att.size_bytes ? (
                                      <span className="shrink-0 text-[11px] text-slate-400">({formatBytesId(att.size_bytes)})</span>
                                    ) : null}
                                  </div>
                                  {isDrive && href && (
                                    <a
                                      href={`${href}?unduh=1`}
                                      className="shrink-0 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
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

                      {!it.hook && !it.key_points && !it.caption && !it.notes && !it.design_url && pubEntries.length === 0 && atts.length === 0 && (
                        <p className="text-xs italic text-slate-500">
                          Belum ada brief, caption, atau tautan tambahan pada konten ini.
                        </p>
                      )}

                      {/* Bar aksi bawah kartu */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                        <button
                          type="button"
                          onClick={() => toggleExpand(it.id)}
                          className="text-xs font-medium text-slate-500 hover:text-slate-800"
                        >
                          ▴ Tutup rincian
                        </button>

                        {canManage && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <SearchableSelect
                              value={it.status}
                              disabled={isBusy}
                              ariaLabel={`Ubah status ${it.title}`}
                              onChange={(v) => void handleQuickStatus(it, v as DmContentStatus)}
                              options={DM_STATUS_KEYS.map((k) => ({ value: k, label: DM_STATUS_INFO[k].label }))}
                              searchable={false}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openCard(it)}
                              className="rounded-lg border border-brand-600 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
                            >
                              Ubah konten
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(it)}
                              className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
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
        )
      )}

      {/* TAMPILAN 2: PAPAN KANBAN (5 TAHAP ALUR) */}
      {view === "kanban" && (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {DM_KANBAN_STATUSES.map((stKey) => {
            const st = DM_STATUS_INFO[stKey];
            const colItems = filtered.filter((i) => i.status === stKey);
            return (
              <div
                key={stKey}
                className={`flex min-w-[270px] max-w-[310px] flex-1 flex-col gap-2 rounded-2xl border border-slate-200 border-t-4 bg-slate-50/70 p-3 ${st.columnAccent}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">{st.label}</h2>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                    {colItems.length}
                  </span>
                </div>

                {colItems.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-white/60 p-4 text-center text-xs text-slate-400">
                    Kosong
                  </p>
                ) : (
                  <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto pr-0.5">
                    {colItems.map((it) => (
                      <div
                        key={it.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openCard(it)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openCard(it);
                          }
                        }}
                        className="flex cursor-pointer flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-xs transition-colors hover:border-brand-400 hover:bg-brand-50/20"
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          {it.is_request && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              Request{it.requested_dept ? ` ${it.requested_dept}` : ""}
                            </span>
                          )}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {DM_PILLAR_LABEL[it.pillar]}
                          </span>
                        </div>
                        <p className="text-left text-xs font-bold leading-snug text-slate-900">
                          {it.title}
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {it.platforms.slice(0, 3).map((p) => (
                            <span key={p} className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-900">
                              {p}
                            </span>
                          ))}
                          {it.platforms.length > 3 && (
                            <span className="text-[10px] text-slate-400">+{it.platforms.length - 3}</span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                          <span>{it.publish_date ? formatDate(it.publish_date) : "Belum dijadwal"}</span>
                          {it.pic_content_label && <span className="truncate">{it.pic_content_label}</span>}
                        </div>
                        {canManage && (
                          <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                            <SearchableSelect
                              value={it.status}
                              disabled={busyId === it.id}
                              ariaLabel={`Pindah status ${it.title}`}
                              onChange={(v) => void handleQuickStatus(it, v as DmContentStatus)}
                              options={DM_STATUS_KEYS.map((k) => ({ value: k, label: `→ ${DM_STATUS_INFO[k].label}` }))}
                              searchable={false}
                              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAMPILAN PER PIC */}
      {view === "pic" && (
        filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            Belum ada konten yang cocok dengan filter ini.
          </div>
        ) : (
          <div className="anim-page-in flex flex-col gap-3">
            {groupItemsByPic(filtered, {
              getPic: (it) => {
                const pics: { key: string | null; name: string | null }[] = [];
                if (it.pic_content_id || it.pic_content_label) {
                  pics.push({ key: it.pic_content_id ?? it.pic_content_label, name: it.pic_content_label });
                }
                if (it.pic_design_id || it.pic_design_label) {
                  pics.push({ key: it.pic_design_id ?? it.pic_design_label, name: it.pic_design_label });
                }
                return pics;
              },
              unassignedLabel: "Belum ada PIC Konten / Desain",
              sort: "count_desc",
            }).map((g) => {
              const publishedCount = g.items.filter((x) => x.status === "published").length;
              const reviewCount = g.items.filter((x) => x.status === "review").length;
              return (
                <PicGroupCard
                  key={g.key}
                  name={g.name}
                  unassigned={g.isUnassigned}
                  countLabel={`${g.items.length} konten`}
                  metric={publishedCount > 0 ? `${publishedCount} tayang` : `${g.items.length} item`}
                  metricSub={reviewCount > 0 ? `${reviewCount} menunggu review` : undefined}
                >
                  <ul className="divide-y divide-slate-100">
                    {g.items.map((it) => {
                      const st = DM_STATUS_INFO[it.status];
                      return (
                        <li key={`${g.key}-${it.id}`} className="px-4 py-3 hover:bg-slate-50">
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => openCard(it)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                openCard(it);
                              }
                            }}
                            className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>
                                  {st.shortLabel}
                                </span>
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                  {DM_PILLAR_LABEL[it.pillar]}
                                </span>
                                {it.publish_date && (
                                  <span className="text-xs text-slate-500">· Tayang {formatDate(it.publish_date)}</span>
                                )}
                              </div>
                              <p className="mt-1 truncate font-semibold text-slate-900">
                                <Highlight text={it.title} terms={qTerms} />
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                                {it.platforms.slice(0, 3).map((p) => (
                                  <span key={p} className="rounded bg-brand-50 px-1.5 py-0.5 font-medium text-brand-900">
                                    {p}
                                  </span>
                                ))}
                                {it.platforms.length > 3 && <span>+{it.platforms.length - 3}</span>}
                              </div>
                            </div>
                            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                              {canManage && (
                                <SearchableSelect
                                  value={it.status}
                                  disabled={busyId === it.id}
                                  ariaLabel={`Pindah status ${it.title}`}
                                  onChange={(v) => void handleQuickStatus(it, v as DmContentStatus)}
                                  options={DM_STATUS_KEYS.map((k) => ({ value: k, label: `→ ${DM_STATUS_INFO[k].label}` }))}
                                  searchable={false}
                                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
                                />
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </PicGroupCard>
              );
            })}
          </div>
        )
      )}

      {/* TAMPILAN 3: KALENDER TAYANG BULANAN */}
      {view === "kalender" && (
        <CollapsibleCard
          title={formatMonthTitle(calMonth)}
          titleClassName="text-base font-bold text-slate-900"
          actions={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCalMonth((m) => shiftMonthYm(m, -1))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ← Bulan lalu
              </button>
              <button
                type="button"
                onClick={() => setCalMonth(today.slice(0, 7))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Bulan ini
              </button>
              <button
                type="button"
                onClick={() => setCalMonth((m) => shiftMonthYm(m, 1))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Bulan depan →
              </button>
            </div>
          }
          bodyClassName="flex flex-col gap-3"
        >
          <div className="overflow-x-auto">
            <div className="grid min-w-[640px] grid-cols-7 gap-1">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1 text-center text-xs font-semibold text-slate-500">
                  {w}
                </div>
              ))}
              {calCells.map((cell) => {
                const dayItems = itemsByDate.get(cell.ymd) ?? [];
                const isToday = cell.ymd === today;
                return (
                  <div
                    key={cell.ymd}
                    className={`min-h-[96px] rounded-xl border p-1.5 ${
                      !cell.inMonth
                        ? "border-slate-100 bg-slate-50/50 text-slate-400"
                        : isToday
                          ? "border-brand-500 bg-brand-50/40"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-semibold ${
                          isToday ? "rounded-full bg-brand-700 px-1.5 py-0.5 text-white" : ""
                        }`}
                      >
                        {cell.day}
                      </span>
                      {dayItems.length > 0 && (
                        <span className="text-[10px] font-medium text-slate-400">{dayItems.length}</span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-col gap-1">
                      {dayItems.slice(0, 3).map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => openCard(it)}
                          title={`${it.title} (${DM_STATUS_INFO[it.status].label})`}
                          className={`truncate rounded-md border px-1.5 py-0.5 text-left text-[11px] font-medium ${DM_STATUS_INFO[it.status].style}`}
                        >
                          {it.title}
                        </button>
                      ))}
                      {dayItems.length > 3 && (
                        <span className="px-1 text-[10px] font-semibold text-slate-500">
                          +{dayItems.length - 3} lainnya
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {unscheduledInCal.length > 0 && (
            <CollapsibleCard
              size="sm"
              tone="muted"
              title={`Belum dijadwalkan tanggal tayangnya (${unscheduledInCal.length} konten)`}
              titleClassName="text-xs font-semibold text-slate-700"
            >
              <div className="flex flex-wrap gap-1.5">
                {unscheduledInCal.slice(0, 12).map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => openCard(it)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500"
                  >
                    {it.title}
                  </button>
                ))}
                {unscheduledInCal.length > 12 && (
                  <span className="self-center text-xs text-slate-500">
                    +{unscheduledInCal.length - 12} lainnya (lihat tab Daftar)
                  </span>
                )}
              </div>
            </CollapsibleCard>
          )}
        </CollapsibleCard>
      )}

      {/* MODAL BACA-SAJA (untuk non-DM) */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${DM_STATUS_INFO[detailItem.status].style}`}>
                    {DM_STATUS_INFO[detailItem.status].label}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {DM_PILLAR_LABEL[detailItem.pillar]}
                  </span>
                </div>
                <h2 className="mt-1.5 text-lg font-bold text-slate-900">{detailItem.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="Tutup"
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 flex flex-col gap-3 text-sm">
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-slate-500">Tanggal tayang</dt>
                  <dd className="font-semibold text-slate-800">
                    {detailItem.publish_date ? formatDate(detailItem.publish_date) : "Belum dijadwal"}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Platform</dt>
                  <dd className="font-semibold text-slate-800">{detailItem.platforms.join(", ") || "-"}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">PIC Konten / Penulis</dt>
                  <dd className="font-semibold text-slate-800">{detailItem.pic_content_label || "-"}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">PIC Desain / Video</dt>
                  <dd className="font-semibold text-slate-800">{detailItem.pic_design_label || "-"}</dd>
                </div>
              </dl>

              {detailItem.hook && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Hook</p>
                  <p className="mt-0.5 whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 text-xs text-slate-800">{detailItem.hook}</p>
                </div>
              )}
              {detailItem.key_points && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Isi Utama / Brief</p>
                  <p className="mt-0.5 whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 text-xs text-slate-800">{detailItem.key_points}</p>
                </div>
              )}
              {detailItem.caption && (
                <div>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-500">Caption</p>
                    <button
                      type="button"
                      onClick={() => void copyCaption(detailItem.id, detailItem.caption!)}
                      className="text-xs font-semibold text-brand-700 hover:underline"
                    >
                      {copiedId === detailItem.id ? "✓ Tersalin" : "Salin caption"}
                    </button>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 text-xs text-slate-800">{detailItem.caption}</p>
                </div>
              )}
              {detailItem.cta && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Call to Action (CTA)</p>
                  <p className="mt-0.5 text-xs text-slate-800">{detailItem.cta}</p>
                </div>
              )}
              {detailItem.design_url && (
                <a
                  href={detailItem.design_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex self-start items-center gap-1 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  Buka Desain / Dokumen ↗
                </a>
              )}
              {Object.keys(detailItem.published_links).length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Link Postingan Tayang</p>
                  <ul className="mt-1 flex flex-col gap-1 text-xs">
                    {Object.entries(detailItem.published_links).map(([plat, url]) => (
                      <li key={plat}>
                        <span className="font-semibold text-slate-700">{plat}: </span>
                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                          Buka postingan ↗
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(attachmentsByItem[detailItem.id]?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">File Bahan Terlampir</p>
                  <ul className="mt-1 flex flex-col gap-1 text-xs">
                    {(attachmentsByItem[detailItem.id] ?? []).map((att) => {
                      const href = moduleAttachmentHref(att);
                      return (
                        <li key={att.id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1">
                          <a href={href ?? "#"} target="_blank" rel="noopener noreferrer" className="truncate font-medium text-brand-700 underline">
                            {att.name}
                          </a>
                          {att.size_bytes ? <span className="text-slate-400">{formatBytesId(att.size_bytes)}</span> : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {detailItem.notes && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Catatan</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-700">{detailItem.notes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDITOR LENGKAP (Pengelola DM) */}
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
              <h2 className="text-lg font-bold text-slate-900">
                {editingId ? "Detail & Ubah Konten" : "Buat Konten Baru"}
              </h2>
              <button type="button" onClick={closeEditor} aria-label="Tutup" className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100">
                ✕
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEditor(e)} className="mt-4 flex flex-col gap-3.5">
              <label className={labelClass}>
                <span>Judul / Topik Konten *</span>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Contoh: Cara Mini Aerator Menghemat Listrik Tambak Hingga 80%"
                  className={inputClass}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className={labelClass}>
                  <span>Jenis *</span>
                  <SearchableSelect
                    value={form.content_kind}
                    onChange={(v) => {
                      const nextKind = v as DmContentKind;
                      setForm((prev) => ({
                        ...prev,
                        content_kind: nextKind,
                        pillar: nextKind === "article" ? "artikel_website" : prev.pillar,
                        platforms: nextKind === "article" ? ["Website / Blog"] : prev.platforms,
                      }));
                    }}
                    options={Object.entries(DM_CONTENT_KINDS).map(([k, lbl]) => ({ value: k, label: lbl }))}
                    searchable={false}
                    className={inputClass}
                  />
                </div>

                <div className={labelClass}>
                  <span>Pilar Konten *</span>
                  <SearchableSelect
                    value={form.pillar}
                    onChange={(v) => setForm({ ...form, pillar: v as DmPillar })}
                    options={[...DM_PILLAR_KEYS]
                      .sort((a, b) => {
                        if (a === "lainnya" || b === "lainnya") return a === "lainnya" ? 1 : -1;
                        return DM_PILLAR_LABEL[a].localeCompare(DM_PILLAR_LABEL[b], "id");
                      })
                      .map((k) => ({ value: k, label: DM_PILLAR_LABEL[k] }))}
                    searchPlaceholder="Cari pilar…"
                    className={inputClass}
                  />
                </div>

                <div className={labelClass}>
                  <span>Status *</span>
                  <SearchableSelect
                    value={form.status}
                    onChange={(v) => setForm({ ...form, status: v as DmContentStatus })}
                    options={DM_STATUS_KEYS.map((k) => ({ value: k, label: DM_STATUS_INFO[k].label }))}
                    searchable={false}
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Multi-platform checkboxes */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">Platform / Format (boleh pilih lebih dari satu)</span>
                <div className="flex flex-wrap gap-1.5">
                  {[...DM_PLATFORMS].sort((a, b) => a.localeCompare(b, "id")).map((plat) => {
                    const checked = form.platforms.includes(plat);
                    return (
                      <button
                        key={plat}
                        type="button"
                        onClick={() => setForm({ ...form, platforms: togglePlatform(form.platforms, plat) })}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          checked
                            ? "border-brand-700 bg-brand-700 text-white"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {plat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className={labelClass}>
                  <span>Tanggal tayang</span>
                  <input
                    type="date"
                    value={form.publish_date}
                    onChange={(e) => setForm({ ...form, publish_date: e.target.value })}
                    className={inputClass}
                  />
                  <DatePreview value={form.publish_date} compact />
                </label>

                <div className={labelClass}>
                  <span>PIC Konten / Postingan / Penulis</span>
                  <SearchableSelect
                    value={form.pic_content_id}
                    onChange={(v) => setForm({ ...form, pic_content_id: v })}
                    options={[
                      { value: "", label: form.pic_content_label ? `(${form.pic_content_label})` : "Pilih karyawan…" },
                      ...employees.map((emp) => ({
                        value: emp.id,
                        label: `${emp.full_name}${emp.dept_code ? ` (${emp.dept_code})` : ""}`,
                      })),
                    ]}
                    searchPlaceholder="Cari karyawan…"
                    className={inputClass}
                  />
                </div>

                <div className={labelClass}>
                  <span>PIC Desain / Video</span>
                  <SearchableSelect
                    value={form.pic_design_id}
                    onChange={(v) => setForm({ ...form, pic_design_id: v })}
                    options={[
                      { value: "", label: form.pic_design_label ? `(${form.pic_design_label})` : "Pilih karyawan…" },
                      ...employees.map((emp) => ({
                        value: emp.id,
                        label: `${emp.full_name}${emp.dept_code ? ` (${emp.dept_code})` : ""}`,
                      })),
                    ]}
                    searchPlaceholder="Cari karyawan…"
                    className={inputClass}
                  />
                </div>
              </div>

              {form.content_kind === "article" && (
                <div className={labelClass}>
                  <span>Bahasa artikel</span>
                  <SearchableSelect
                    value={form.language}
                    onChange={(v) => setForm({ ...form, language: v as DmLanguage | "" })}
                    options={[
                      { value: "", label: "Pilih bahasa…" },
                      ...DM_LANGUAGES.map((l) => ({ value: l, label: l })),
                    ]}
                    searchable={false}
                    className={inputClass}
                  />
                </div>
              )}

              <label className={labelClass}>
                <span>Link Desain / Draft Dokumen (Canva, Google Docs, Drive)</span>
                <AutoUrlInput
                  ariaLabel="Link Desain atau Draft Dokumen"
                  value={form.design_url}
                  onChange={(v) => setForm({ ...form, design_url: v })}
                  placeholder="https://www.canva.com/... atau https://docs.google.com/..."
                  className={inputClass}
                />
              </label>

              {/* Upload file bahan/desain ke Google Drive */}
              <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-semibold text-slate-800">
                  Lampiran file bahan / foto / video (disimpan otomatis ke Google Drive Digital Marketing)
                </p>
                <FileOrLinkInput
                  compact
                  items={formItems}
                  onChange={setFormItems}
                  onUploadingChange={setUploading}
                  uploadContext={{
                    module: "dm_content",
                    purpose: "asset",
                    employeeId,
                  }}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className={labelClass}>
                  <span>Hook / Kalimat Pembuka</span>
                  <input
                    type="text"
                    maxLength={600}
                    value={form.hook}
                    onChange={(e) => setForm({ ...form, hook: e.target.value })}
                    placeholder="Contoh: Kenapa listrik tambak makin bengkak?"
                    className={inputClass}
                  />
                </label>
                <label className={labelClass}>
                  <span>Call to Action (CTA)</span>
                  <input
                    type="text"
                    maxLength={500}
                    value={form.cta}
                    onChange={(e) => setForm({ ...form, cta: e.target.value })}
                    placeholder="Contoh: DM kami untuk jadwal demo gratis!"
                    className={inputClass}
                  />
                </label>
              </div>

              <label className={labelClass}>
                <span>Isi Utama / Brief</span>
                <textarea
                  rows={2}
                  maxLength={3000}
                  value={form.key_points}
                  onChange={(e) => setForm({ ...form, key_points: e.target.value })}
                  placeholder="Poin-poin penting yang harus disampaikan di slide/video/artikel."
                  className={inputClass}
                />
              </label>

              <label className={labelClass}>
                <span>Caption &amp; Hashtag</span>
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={form.caption}
                  onChange={(e) => setForm({ ...form, caption: e.target.value })}
                  placeholder="Tulis caption siap salin + hashtag di sini."
                  className={inputClass}
                />
              </label>

              {/* Link hasil postingan per platform terpilih */}
              {form.platforms.length > 0 && (
                <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-xs font-semibold text-slate-700">Link hasil postingan per platform (isi setelah tayang)</p>
                  {form.platforms.map((plat) => (
                    <label key={plat} className="flex flex-col gap-1 text-xs text-slate-600 sm:flex-row sm:items-center">
                      <span className="w-36 shrink-0 font-medium">{plat}</span>
                      <div className="min-w-0 flex-1">
                        <AutoUrlInput
                          ariaLabel={`Link tayang ${plat}`}
                          value={form.published_links[plat] ?? ""}
                          onChange={(v) =>
                            setForm({
                              ...form,
                              published_links: { ...form.published_links, [plat]: v },
                            })
                          }
                          placeholder={`https://... link tayang ${plat}`}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-brand-600"
                        />
                      </div>
                    </label>
                  ))}
                </div>
              )}

              <label className={labelClass}>
                <span>Catatan / Masukan Review</span>
                <textarea
                  rows={2}
                  maxLength={3000}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Catatan revisi, arahan CMO/CEO, atau referensi tambahan."
                  className={inputClass}
                />
              </label>

              {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{formError}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div>
                  {editingId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        const target = items.find((i) => i.id === editingId);
                        if (target) void handleDelete(target);
                      }}
                      className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      Hapus konten
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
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
                    {saving ? "Menyimpan…" : editingId ? "Simpan perubahan" : "Simpan konten"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REQUEST KONTEN / DESAIN (Semua Karyawan Aktif) */}
      {reqOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          onClick={closeRequest}
        >
          <div
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Request Konten / Desain ke Tim DM</h2>
                <p className="text-xs text-slate-500">
                  Permintaan akan masuk ke kolom <strong>Ide / Brief</strong> dan otomatis mengirim notifikasi ke tim Digital Marketing.
                </p>
              </div>
              <button type="button" onClick={closeRequest} aria-label="Tutup" className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100">
                ✕
              </button>
            </div>

            <form onSubmit={(e) => void handleSendRequest(e)} className="mt-4 flex flex-col gap-3">
              <label className={labelClass}>
                <span>Judul / Kebutuhan Konten atau Desain *</span>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={reqForm.title}
                  onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })}
                  placeholder="Contoh: Poster Lowongan Magang Finance atau Konten Kunjungan Tambak Jepara"
                  className={inputClass}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className={labelClass}>
                  <span>Jenis</span>
                  <SearchableSelect
                    value={reqForm.content_kind}
                    onChange={(v) => setReqForm({ ...reqForm, content_kind: v as DmContentKind })}
                    options={Object.entries(DM_CONTENT_KINDS).map(([k, lbl]) => ({ value: k, label: lbl }))}
                    searchable={false}
                    className={inputClass}
                  />
                </div>

                <label className={labelClass}>
                  <span>Target tanggal tayang (opsional)</span>
                  <input
                    type="date"
                    value={reqForm.publish_date}
                    onChange={(e) => setReqForm({ ...reqForm, publish_date: e.target.value })}
                    className={inputClass}
                  />
                  <DatePreview value={reqForm.publish_date} compact />
                </label>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700">Usulan platform (opsional)</span>
                <div className="flex flex-wrap gap-1.5">
                  {[...DM_PLATFORMS].sort((a, b) => a.localeCompare(b, "id")).map((plat) => {
                    const checked = reqForm.platforms.includes(plat);
                    return (
                      <button
                        key={plat}
                        type="button"
                        onClick={() => setReqForm({ ...reqForm, platforms: togglePlatform(reqForm.platforms, plat) })}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                          checked
                            ? "border-brand-700 bg-brand-700 text-white"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {plat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className={labelClass}>
                <span>Brief / Poin pesan yang ingin disampaikan</span>
                <textarea
                  rows={3}
                  maxLength={3000}
                  value={reqForm.key_points}
                  onChange={(e) => setReqForm({ ...reqForm, key_points: e.target.value })}
                  placeholder="Jelaskan pesan utama, target audiens, tanggal acara, atau detail yang wajib muncul."
                  className={inputClass}
                />
              </label>

              <label className={labelClass}>
                <span>Link bahan / referensi (Google Drive, Docs, Canva — opsional)</span>
                <AutoUrlInput
                  ariaLabel="Link bahan atau referensi"
                  value={reqForm.design_url}
                  onChange={(v) => setReqForm({ ...reqForm, design_url: v })}
                  placeholder="https://..."
                  className={inputClass}
                />
              </label>

              <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-xs font-semibold text-slate-800">Unggah foto/bahan mentah (opsional)</p>
                <FileOrLinkInput
                  compact
                  items={reqItems}
                  onChange={setReqItems}
                  onUploadingChange={setReqUploading}
                  uploadContext={{
                    module: "dm_content",
                    purpose: "asset",
                    employeeId,
                  }}
                />
              </div>

              {reqError && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{reqError}</p>}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={reqSaving}
                  onClick={closeRequest}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={reqSaving || reqUploading}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {reqSaving ? "Mengirim…" : "Kirim Request ke DM"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

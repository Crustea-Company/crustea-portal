"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import AutoUrlInput from "@/components/AutoUrlInput";
import Highlight from "@/components/Highlight";
import SearchableSelect from "@/components/SearchableSelect";
import { normalizeText, searchTerms } from "@/lib/search";
import {
  DM_COMMUNITY_STATUS_INFO,
  DM_INFLUENCER_STATUS_INFO,
  formatFollowerCount,
  formatInfluencerHandle,
  parseFollowerCount,
  type DmCommunity,
  type DmCommunityStatus,
  type DmInfluencer,
  type DmInfluencerStatus,
} from "@/lib/digital-marketing";
import {
  deleteDmCommunity,
  deleteDmInfluencer,
  saveDmCommunity,
  saveDmInfluencer,
  type DmCommunityInput,
  type DmInfluencerInput,
} from "../actions";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelClass = "flex flex-col gap-1 text-xs font-semibold text-slate-700";

const EMPTY_INF: DmInfluencerInput = {
  name: "",
  platform: "Instagram",
  niche: "",
  followers: "",
  ratecard: "",
  profile_url: "",
  insight: "",
  status: "prospect",
  notes: "",
};

const EMPTY_COMM: DmCommunityInput = {
  name: "",
  platform: "Facebook",
  focus: "",
  status: "joined",
  group_url: "",
  notes: "",
};

export default function DirectoryView({
  influencers,
  communities,
  canManage,
  initialTab,
  initialQuery,
}: {
  influencers: DmInfluencer[];
  communities: DmCommunity[];
  canManage: boolean;
  initialTab: "influencer" | "komunitas";
  initialQuery: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"influencer" | "komunitas">(initialTab);
  const [q, setQ] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [onlyRatecard, setOnlyRatecard] = useState(false);
  const [infSort, setInfSort] = useState<"followers_desc" | "followers_asc" | "name_asc" | "name_desc" | "updated_desc">("followers_desc");
  const [commSort, setCommSort] = useState<"name_asc" | "name_desc" | "status" | "updated_desc">("name_asc");
  const [filterOpen, setFilterOpen] = useState(false);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  function toggleCard(id: string) {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function copyLink(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 2000);
    } catch {
      setFeedback({ ok: false, text: "Gagal menyalin link." });
    }
  }

  // Modal Influencer
  const [infModal, setInfModal] = useState(false);
  const [infEditId, setInfEditId] = useState<string | null>(null);
  const [infForm, setInfForm] = useState<DmInfluencerInput>(EMPTY_INF);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  // Modal Komunitas
  const [commModal, setCommModal] = useState(false);
  const [commEditId, setCommEditId] = useState<string | null>(null);
  const [commForm, setCommForm] = useState<DmCommunityInput>(EMPTY_COMM);

  const qTerms = useMemo(() => searchTerms(q), [q]);

  const platformOptions = useMemo(() => {
    const src = tab === "influencer" ? influencers.map((i) => i.platform) : communities.map((c) => c.platform);
    return [...new Set(src.filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
  }, [tab, influencers, communities]);

  const activeFilterCount =
    tab === "influencer"
      ? [statusFilter, platformFilter, onlyRatecard ? "1" : ""].filter(Boolean).length
      : [statusFilter, platformFilter].filter(Boolean).length;

  const filteredInf = useMemo(() => {
    const list = influencers.filter((i) => {
      if (statusFilter && i.status !== statusFilter) return false;
      if (platformFilter && i.platform.toLowerCase() !== platformFilter.toLowerCase()) return false;
      if (onlyRatecard && !(i.ratecard ?? "").trim()) return false;
      if (qTerms.length === 0) return true;
      const hay = normalizeText([i.name, i.platform, i.niche ?? "", i.followers ?? "", i.ratecard ?? "", i.notes ?? ""].join(" "));
      return qTerms.every((t) => hay.includes(t));
    });
    return [...list].sort((a, b) => {
      if (infSort === "name_asc") return a.name.localeCompare(b.name, "id");
      if (infSort === "name_desc") return b.name.localeCompare(a.name, "id");
      if (infSort === "updated_desc") return b.updated_at.localeCompare(a.updated_at);
      const fa = parseFollowerCount(a.followers);
      const fb = parseFollowerCount(b.followers);
      if (infSort === "followers_asc") {
        const va = fa < 0 ? Number.MAX_SAFE_INTEGER : fa;
        const vb = fb < 0 ? Number.MAX_SAFE_INTEGER : fb;
        if (va !== vb) return va - vb;
        return a.name.localeCompare(b.name, "id");
      }
      if (fb !== fa) return fb - fa;
      return a.name.localeCompare(b.name, "id");
    });
  }, [influencers, statusFilter, platformFilter, onlyRatecard, qTerms, infSort]);

  const filteredComm = useMemo(() => {
    const list = communities.filter((c) => {
      if (statusFilter && c.status !== statusFilter) return false;
      if (platformFilter && c.platform.toLowerCase() !== platformFilter.toLowerCase()) return false;
      if (qTerms.length === 0) return true;
      const hay = normalizeText([c.name, c.platform, c.focus ?? "", c.notes ?? ""].join(" "));
      return qTerms.every((t) => hay.includes(t));
    });
    const stRank: Record<DmCommunityStatus, number> = { joined: 0, target: 1, inactive: 2 };
    return [...list].sort((a, b) => {
      if (commSort === "name_desc") return b.name.localeCompare(a.name, "id");
      if (commSort === "updated_desc") return b.updated_at.localeCompare(a.updated_at);
      if (commSort === "status") {
        const diff = stRank[a.status] - stRank[b.status];
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name, "id");
    });
  }, [communities, statusFilter, platformFilter, qTerms, commSort]);

  async function submitInf(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setSaving(true);
    const res = await saveDmInfluencer(infForm, infEditId);
    setSaving(false);
    if (!res.ok) return setErr(res.message);
    setInfModal(false);
    setFeedback({ ok: true, text: infEditId ? "Data influencer diperbarui." : "Influencer berhasil ditambahkan." });
    router.refresh();
  }

  async function removeInf(item: DmInfluencer) {
    if (!window.confirm(`Hapus influencer "${item.name}"?`)) return;
    const res = await deleteDmInfluencer(item.id);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setFeedback({ ok: true, text: `Influencer "${item.name}" dihapus.` });
    router.refresh();
  }

  async function submitComm(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setSaving(true);
    const res = await saveDmCommunity(commForm, commEditId);
    setSaving(false);
    if (!res.ok) return setErr(res.message);
    setCommModal(false);
    setFeedback({ ok: true, text: commEditId ? "Data grup komunitas diperbarui." : "Grup komunitas berhasil ditambahkan." });
    router.refresh();
  }

  async function removeComm(item: DmCommunity) {
    if (!window.confirm(`Hapus grup "${item.name}"?`)) return;
    const res = await deleteDmCommunity(item.id);
    if (!res.ok) return setFeedback({ ok: false, text: res.message });
    setFeedback({ ok: true, text: `Grup "${item.name}" dihapus.` });
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">Digital Marketing</p>
          <h1 className="text-2xl font-bold text-slate-900">Influencer &amp; Komunitas</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Database akun influencer perikanan (niche, followers, ratecard) serta daftar grup komunitas petambak.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => {
              setErr("");
              if (tab === "influencer") {
                setInfEditId(null);
                setInfForm(EMPTY_INF);
                setInfModal(true);
              } else {
                setCommEditId(null);
                setCommForm(EMPTY_COMM);
                setCommModal(true);
              }
            }}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
          >
            {tab === "influencer" ? "+ Tambah Influencer" : "+ Tambah Grup Komunitas"}
          </button>
        )}
      </div>

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTab("influencer");
                setStatusFilter("");
                setPlatformFilter("");
                setOnlyRatecard(false);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === "influencer"
                  ? "bg-brand-800 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Influencer ({influencers.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("komunitas");
                setStatusFilter("");
                setPlatformFilter("");
                setOnlyRatecard(false);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                tab === "komunitas"
                  ? "bg-brand-800 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              Grup &amp; Komunitas ({communities.length})
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              tab === "influencer"
                ? "Cari nama akun, niche, platform, atau ratecard…"
                : "Cari nama grup FB/komunitas atau topik pembahasan…"
            }
            className="flex-1 rounded-xl border border-slate-300 bg-slate-50/70 px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:bg-white"
          />

          <div className="flex flex-wrap items-center gap-2">
            {tab === "influencer" ? (
              <SearchableSelect
                value={infSort}
                onChange={(v) => setInfSort(v as typeof infSort)}
                ariaLabel="Urutkan influencer"
                searchable={false}
                options={[
                  { value: "followers_desc", label: "Urut: Followers terbanyak" },
                  { value: "followers_asc", label: "Urut: Followers terendah" },
                  { value: "name_asc", label: "Urut: Nama A–Z" },
                  { value: "name_desc", label: "Urut: Nama Z–A" },
                  { value: "updated_desc", label: "Urut: Terbaru diubah" },
                ]}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              />
            ) : (
              <SearchableSelect
                value={commSort}
                onChange={(v) => setCommSort(v as typeof commSort)}
                ariaLabel="Urutkan grup komunitas"
                searchable={false}
                options={[
                  { value: "name_asc", label: "Urut: Nama A–Z" },
                  { value: "name_desc", label: "Urut: Nama Z–A" },
                  { value: "status", label: "Urut: Status join" },
                  { value: "updated_desc", label: "Urut: Terbaru diubah" },
                ]}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              />
            )}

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
                  setPlatformFilter("");
                  setOnlyRatecard(false);
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {filterOpen && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Status</span>
              <SearchableSelect
                value={statusFilter}
                onChange={setStatusFilter}
                searchable={false}
                options={[
                  { value: "", label: "Semua status" },
                  ...(tab === "influencer"
                    ? Object.entries(DM_INFLUENCER_STATUS_INFO).map(([k, v]) => ({ value: k, label: v.label }))
                    : Object.entries(DM_COMMUNITY_STATUS_INFO).map(([k, v]) => ({ value: k, label: v.label }))),
                ]}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              />
            </div>

            <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
              <span>Platform</span>
              <SearchableSelect
                value={platformFilter}
                onChange={setPlatformFilter}
                searchPlaceholder="Cari platform…"
                options={[
                  { value: "", label: "Semua platform" },
                  ...platformOptions.map((p) => ({ value: p, label: p })),
                ]}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              />
            </div>

            {tab === "influencer" && (
              <label className="flex items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={onlyRatecard}
                  onChange={(e) => setOnlyRatecard(e.target.checked)}
                  className="h-4 w-4 accent-brand-700"
                />
                <span>Hanya yang ada ratecard</span>
              </label>
            )}
          </div>
        )}
      </section>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
            feedback.ok ? "border-brand-200 bg-brand-50 text-brand-900" : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-semibold">
            Tutup
          </button>
        </div>
      )}

      {/* TAB INFLUENCER (Kartu bisa diklik untuk expand) */}
      {tab === "influencer" && (
        filteredInf.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Tidak ada data influencer yang cocok.
          </p>
        ) : (
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            {filteredInf.map((inf) => {
              const st = DM_INFLUENCER_STATUS_INFO[inf.status];
              const isOpen = Boolean(expandedCards[inf.id]);
              return (
                <article
                  key={inf.id}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggleCard(inf.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleCard(inf.id);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border transition-all ${
                    isOpen
                      ? "border-brand-400 bg-white shadow-md ring-1 ring-brand-200/70"
                      : "border-slate-200 bg-white shadow-xs hover:border-brand-300 hover:bg-slate-50/60"
                  }`}
                >
                  {/* Header ringkas */}
                  <div className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>
                          {st.label}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {inf.platform}
                        </span>
                        {inf.followers && (
                          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-900">
                            {formatFollowerCount(inf.followers)} followers
                          </span>
                        )}
                        {inf.ratecard && !isOpen && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            Ada ratecard
                          </span>
                        )}
                      </div>
                      <h2 className="mt-1.5 text-base font-bold text-slate-900">
                        <Highlight text={formatInfluencerHandle(inf.name)} terms={qTerms} />
                      </h2>
                      {inf.niche && !isOpen && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-slate-600">
                          <Highlight text={inf.niche} terms={qTerms} />
                        </p>
                      )}
                    </div>
                    <span
                      aria-hidden
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs transition-transform duration-200 ${
                        isOpen
                          ? "rotate-180 border-brand-300 bg-brand-50 text-brand-800"
                          : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      ▾
                    </span>
                  </div>

                  {/* Detail saat expand */}
                  {isOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5"
                    >
                      {inf.niche && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Niche / Fokus Konten</p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-700">
                            <Highlight text={inf.niche} terms={qTerms} />
                          </p>
                        </div>
                      )}
                      {inf.ratecard && (
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                          <p className="font-semibold text-slate-800">Ratecard:</p>
                          <p className="mt-0.5 whitespace-pre-wrap">{inf.ratecard}</p>
                        </div>
                      )}
                      {inf.insight && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Insight</p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-700">{inf.insight}</p>
                        </div>
                      )}
                      {inf.notes && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Catatan</p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-600">{inf.notes}</p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {inf.profile_url ? (
                            <>
                              <a
                                href={inf.profile_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                              >
                                Buka Akun ↗
                              </a>
                              <button
                                type="button"
                                onClick={() => void copyLink(inf.id, inf.profile_url!)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                {copiedId === inf.id ? "✓ Tersalin" : "Salin link"}
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">Belum ada link</span>
                          )}
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setErr("");
                                setInfEditId(inf.id);
                                setInfForm({
                                  name: inf.name,
                                  platform: inf.platform,
                                  niche: inf.niche ?? "",
                                  followers: inf.followers ?? "",
                                  ratecard: inf.ratecard ?? "",
                                  profile_url: inf.profile_url ?? "",
                                  insight: inf.insight ?? "",
                                  status: inf.status,
                                  notes: inf.notes ?? "",
                                });
                                setInfModal(true);
                              }}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeInf(inf)}
                              className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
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

      {/* TAB GRUP & KOMUNITAS (Kartu bisa diklik untuk expand) */}
      {tab === "komunitas" && (
        filteredComm.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Tidak ada grup komunitas yang cocok.
          </p>
        ) : (
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            {filteredComm.map((c) => {
              const st = DM_COMMUNITY_STATUS_INFO[c.status];
              const isOpen = Boolean(expandedCards[c.id]);
              return (
                <article
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggleCard(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleCard(c.id);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border transition-all ${
                    isOpen
                      ? "border-brand-400 bg-white shadow-md ring-1 ring-brand-200/70"
                      : "border-slate-200 bg-white shadow-xs hover:border-brand-300 hover:bg-slate-50/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.style}`}>
                          {st.label}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {c.platform}
                        </span>
                      </div>
                      <h2 className="mt-1.5 text-base font-bold text-slate-900">
                        <Highlight text={c.name} terms={qTerms} />
                      </h2>
                      {c.focus && !isOpen && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-slate-600">
                          <Highlight text={c.focus} terms={qTerms} />
                        </p>
                      )}
                    </div>
                    <span
                      aria-hidden
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs transition-transform duration-200 ${
                        isOpen
                          ? "rotate-180 border-brand-300 bg-brand-50 text-brand-800"
                          : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      ▾
                    </span>
                  </div>

                  {isOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/50 px-4 py-3.5"
                    >
                      {c.focus && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Fokus / Isi Grup</p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-700">
                            <Highlight text={c.focus} terms={qTerms} />
                          </p>
                        </div>
                      )}
                      {c.notes && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Catatan</p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs text-slate-600">{c.notes}</p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {c.group_url ? (
                            <>
                              <a
                                href={c.group_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                              >
                                Buka Grup ↗
                              </a>
                              <button
                                type="button"
                                onClick={() => void copyLink(c.id, c.group_url!)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                {copiedId === c.id ? "✓ Tersalin" : "Salin link"}
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">Belum ada link</span>
                          )}
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setErr("");
                                setCommEditId(c.id);
                                setCommForm({
                                  name: c.name,
                                  platform: c.platform,
                                  focus: c.focus ?? "",
                                  status: c.status,
                                  group_url: c.group_url ?? "",
                                  notes: c.notes ?? "",
                                });
                                setCommModal(true);
                              }}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeComm(c)}
                              className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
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

      {/* MODAL TAMBAH/UBAH INFLUENCER */}
      {infModal && canManage && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onClick={() => setInfModal(false)}>
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-slate-900">{infEditId ? "Ubah Influencer" : "Tambah Influencer"}</h2>
            <form onSubmit={(e) => void submitInf(e)} className="mt-4 flex flex-col gap-3">
              <label className={labelClass}>
                <span>Nama / Handle Akun *</span>
                <input type="text" required value={infForm.name} onChange={(e) => setInfForm({ ...infForm, name: e.target.value })} className={inputClass} />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className={labelClass}>
                  <span>Platform</span>
                  <SearchableSelect
                    value={infForm.platform}
                    onChange={(v) => setInfForm({ ...infForm, platform: v })}
                    searchable={false}
                    options={[
                      { value: "Facebook", label: "Facebook" },
                      { value: "Instagram", label: "Instagram" },
                      { value: "LinkedIn", label: "LinkedIn" },
                      { value: "TikTok", label: "TikTok" },
                      { value: "YouTube", label: "YouTube" },
                    ]}
                    className={inputClass}
                  />
                </div>
                <label className={labelClass}>
                  <span>Followers</span>
                  <input type="text" value={infForm.followers} onChange={(e) => setInfForm({ ...infForm, followers: e.target.value })} placeholder="mis. 21.6K" className={inputClass} />
                </label>
                <div className={labelClass}>
                  <span>Status</span>
                  <SearchableSelect
                    value={infForm.status}
                    onChange={(v) => setInfForm({ ...infForm, status: v as DmInfluencerStatus })}
                    searchable={false}
                    options={Object.entries(DM_INFLUENCER_STATUS_INFO).map(([k, v]) => ({ value: k, label: v.label }))}
                    className={inputClass}
                  />
                </div>
              </div>
              <label className={labelClass}>
                <span>Link Profil</span>
                <AutoUrlInput ariaLabel="Link Profil" value={infForm.profile_url} onChange={(v) => setInfForm({ ...infForm, profile_url: v })} placeholder="https://..." className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>Niche / Fokus Konten</span>
                <textarea rows={2} value={infForm.niche} onChange={(e) => setInfForm({ ...infForm, niche: e.target.value })} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>Ratecard</span>
                <textarea rows={3} value={infForm.ratecard} onChange={(e) => setInfForm({ ...infForm, ratecard: e.target.value })} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>Insight / Catatan</span>
                <textarea rows={2} value={infForm.insight} onChange={(e) => setInfForm({ ...infForm, insight: e.target.value })} className={inputClass} />
              </label>
              {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInfModal(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">Batal</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white">{saving ? "Menyimpan…" : "Simpan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH/UBAH KOMUNITAS */}
      {commModal && canManage && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onClick={() => setCommModal(false)}>
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-slate-900">{commEditId ? "Ubah Grup Komunitas" : "Tambah Grup Komunitas"}</h2>
            <form onSubmit={(e) => void submitComm(e)} className="mt-4 flex flex-col gap-3">
              <label className={labelClass}>
                <span>Nama Grup / Komunitas *</span>
                <input type="text" required value={commForm.name} onChange={(e) => setCommForm({ ...commForm, name: e.target.value })} className={inputClass} />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className={labelClass}>
                  <span>Platform</span>
                  <SearchableSelect
                    value={commForm.platform}
                    onChange={(v) => setCommForm({ ...commForm, platform: v })}
                    searchable={false}
                    options={[
                      { value: "Facebook", label: "Facebook" },
                      { value: "LinkedIn", label: "LinkedIn" },
                      { value: "Telegram", label: "Telegram" },
                      { value: "WhatsApp", label: "WhatsApp" },
                    ]}
                    className={inputClass}
                  />
                </div>
                <div className={labelClass}>
                  <span>Status</span>
                  <SearchableSelect
                    value={commForm.status}
                    onChange={(v) => setCommForm({ ...commForm, status: v as DmCommunityStatus })}
                    searchable={false}
                    options={Object.entries(DM_COMMUNITY_STATUS_INFO).map(([k, v]) => ({ value: k, label: v.label }))}
                    className={inputClass}
                  />
                </div>
              </div>
              <label className={labelClass}>
                <span>Link Grup</span>
                <AutoUrlInput ariaLabel="Link Grup" value={commForm.group_url} onChange={(v) => setCommForm({ ...commForm, group_url: v })} placeholder="https://..." className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>Fokus / Isi Grup</span>
                <textarea rows={2} value={commForm.focus} onChange={(e) => setCommForm({ ...commForm, focus: e.target.value })} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>Catatan</span>
                <textarea rows={2} value={commForm.notes} onChange={(e) => setCommForm({ ...commForm, notes: e.target.value })} className={inputClass} />
              </label>
              {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCommModal(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">Batal</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white">{saving ? "Menyimpan…" : "Simpan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

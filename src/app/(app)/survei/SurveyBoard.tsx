"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import FileOrLinkInput, { type AttachmentItem } from "@/components/requests/FileOrLinkInput";
import { formatDate, formatNumber } from "@/lib/format";
import {
  formItemsToModuleAttachments,
  moduleAttachmentsToFormItems,
  type ModuleAttachmentRow,
} from "@/lib/module-attachments";
import {
  AQUA_FIELD_GUIDE,
  CULTIVATION_SYSTEMS,
  CULTIVATION_TYPES,
  INDONESIA_PROVINCES,
  INTERNET_SIGNALS,
  PLN_PHASES,
  PLN_TARIFF_GROUPS,
  PLN_VA_OPTIONS,
  PLTS_SYSTEM_TYPES,
  POWER_SOURCES,
  ROOF_OR_LAND_TYPES,
  SURVEY_COMMODITIES,
  SURVEY_LOCATION_STATUS_COLORS,
  SURVEY_LOCATION_STATUSES,
  SURVEY_PURPOSES,
  TECH_FIELD_GUIDE,
  buildGoogleMapsLink,
  extractCoordsFromMapsUrl,
  summarizeExistingPowerWatt,
  type AquaBaseline,
  type CultivationSystem,
  type CultivationType,
  type FieldSurveyInput,
  type FieldSurveyLocation,
  type FieldSurveyRecord,
  type InternetSignal,
  type PlnPhase,
  type PltsSystemType,
  type PowerSource,
  type RoofOrLandType,
  type SurveyLocationInput,
  type SurveyLocationStatus,
  type SurveyPurpose,
  type TechBaseline,
} from "@/lib/field-survey";
import {
  deleteFieldSurvey,
  deleteSurveyLocation,
  saveFieldSurvey,
  saveSurveyLocation,
} from "./actions";
import {
  buildInputsFromSurvey,
  type BudidayaCalcInput,
  type CatalogProductLite,
  type PltsCalcInput,
} from "@/lib/field-calculator";
import { regionOfProvince, type IslandRegion } from "@/lib/indonesia-map";
import FieldCalculator from "./FieldCalculator";
import IndonesiaSurveyMap from "./IndonesiaSurveyMap";

type EmployeeOption = { id: string; full_name: string; dept_code: string | null };
type CustomerOption = { id: string; name: string };
type ProjectOption = { id: string; number: string | null; name: string };

type Props = {
  locations: FieldSurveyLocation[];
  surveys: FieldSurveyRecord[];
  attachmentsBySurvey: Record<string, ModuleAttachmentRow[]>;
  employees: EmployeeOption[];
  catalog: CatalogProductLite[];
  customers: CustomerOption[];
  projects: ProjectOption[];
  employeeId: string;
  canDeleteAny: boolean;
  today: string;
  initial: { q: string; locationId: string; openNew: boolean; tab: "survei" | "kalkulator" };
};

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20";
const labelCls = "block text-xs font-medium text-slate-700 mb-1";

function emptyLocationInput(): SurveyLocationInput {
  return {
    name: "",
    owner_name: "",
    owner_phone: "",
    province: "Jawa Tengah",
    regency: "",
    district_village: "",
    address: "",
    latitude: "",
    longitude: "",
    maps_url: "",
    status: "new_survey",
    primary_commodity: "",
    customer_id: "",
    project_id: "",
    notes: "",
  };
}

function locationToInput(loc: FieldSurveyLocation): SurveyLocationInput {
  return {
    name: loc.name,
    owner_name: loc.owner_name ?? "",
    owner_phone: loc.owner_phone ?? "",
    province: loc.province,
    regency: loc.regency ?? "",
    district_village: loc.district_village ?? "",
    address: loc.address ?? "",
    latitude: loc.latitude != null ? String(loc.latitude) : "",
    longitude: loc.longitude != null ? String(loc.longitude) : "",
    maps_url: loc.maps_url ?? "",
    status: loc.status,
    primary_commodity: loc.primary_commodity ?? "",
    customer_id: loc.customer_id ?? "",
    project_id: loc.project_id ?? "",
    notes: loc.notes ?? "",
  };
}

function emptySurveyInput(locationId: string, employeeId: string, today: string): FieldSurveyInput {
  return {
    location_id: locationId,
    survey_date: today,
    surveyor_id: employeeId,
    surveyor_names: "",
    purpose: "initial_survey",
    summary: "",
    follow_up_action: "",
    aqua_baseline: {},
    tech_baseline: {},
  };
}

function numOrNull(v: string): number | null {
  const clean = v.trim().replace(",", ".");
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export default function SurveyBoard({
  locations,
  surveys,
  attachmentsBySurvey,
  employees,
  catalog,
  customers,
  projects,
  employeeId,
  canDeleteAny,
  today,
  initial,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Tab utama & seed kalkulator dari baseline survei
  const [mainTab, setMainTab] = useState<"survei" | "kalkulator">(initial.tab);
  const [calcSeed, setCalcSeed] = useState<{
    key: number;
    budidaya: BudidayaCalcInput;
    plts: PltsCalcInput;
    surveyId: string;
    internetSignal: string | null;
  } | null>(null);

  // Filter & pilihan aktif
  const [q, setQ] = useState(initial.q);
  const [activeRegion, setActiveRegion] = useState<IslandRegion | "">("");
  const [filterProvince, setFilterProvince] = useState("");
  const [filterCommodity, setFilterCommodity] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [selectedLocId, setSelectedLocId] = useState<string | null>(initial.locationId || null);
  const [showGuide, setShowGuide] = useState(false);

  // State modal Lokasi
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [locForm, setLocForm] = useState<SurveyLocationInput>(emptyLocationInput());
  const [locError, setLocError] = useState<string | null>(null);

  // State modal Survei Terpandu
  const [surveyModalOpen, setSurveyModalOpen] = useState(initial.openNew);
  const [editingSurveyId, setEditingSurveyId] = useState<string | null>(null);
  const [surveyTab, setSurveyTab] = useState<"umum" | "aqua" | "tech">("umum");
  const [createLocInline, setCreateLocInline] = useState(locations.length === 0);
  const [inlineLocForm, setInlineLocForm] = useState<SurveyLocationInput>(emptyLocationInput());
  const [surveyForm, setSurveyForm] = useState<FieldSurveyInput>(
    emptySurveyInput(initial.locationId || locations[0]?.id || "", employeeId, today),
  );
  const [surveyAttachments, setSurveyAttachments] = useState<AttachmentItem[]>([]);
  const [surveyError, setSurveyError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Kelompokkan kunjungan berdasarkan location_id
  const surveysByLocation = useMemo(() => {
    const map = new Map<string, FieldSurveyRecord[]>();
    for (const s of surveys) {
      const list = map.get(s.location_id) ?? [];
      list.push(s);
      map.set(s.location_id, list);
    }
    return map;
  }, [surveys]);

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const usedProvinces = useMemo(
    () => [...new Set(locations.map((l) => l.province))].sort((a, b) => a.localeCompare(b)),
    [locations],
  );
  const usedCommodities = useMemo(
    () =>
      [...new Set(locations.map((l) => l.primary_commodity).filter((x): x is string => Boolean(x)))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [locations],
  );

  const filteredLocations = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return locations.filter((loc) => {
      if (activeRegion && regionOfProvince(loc.province) !== activeRegion) return false;
      if (filterProvince && loc.province !== filterProvince) return false;
      if (filterCommodity && loc.primary_commodity !== filterCommodity) return false;
      if (filterStatus && loc.status !== filterStatus) return false;
      if (!needle) return true;
      const hay = [
        loc.name,
        loc.owner_name,
        loc.province,
        loc.regency,
        loc.district_village,
        loc.primary_commodity,
        loc.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [locations, q, activeRegion, filterProvince, filterCommodity, filterStatus]);

  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === selectedLocId) ?? null,
    [locations, selectedLocId],
  );
  const selectedSurveys = useMemo(
    () => (selectedLocId ? (surveysByLocation.get(selectedLocId) ?? []) : []),
    [surveysByLocation, selectedLocId],
  );

  const stats = useMemo(() => {
    const potentialCount = locations.filter((l) => l.status === "potential" || l.status === "follow_up").length;
    const convertedCount = locations.filter((l) => l.status === "converted").length;
    return {
      totalLocations: locations.length,
      totalSurveys: surveys.length,
      potentialCount,
      convertedCount,
    };
  }, [locations, surveys]);

  // ---------- Handlers Modal Lokasi ----------
  function openNewLocation() {
    setEditingLocId(null);
    setLocForm(emptyLocationInput());
    setLocError(null);
    setLocModalOpen(true);
  }

  function openEditLocation(loc: FieldSurveyLocation) {
    setEditingLocId(loc.id);
    setLocForm(locationToInput(loc));
    setLocError(null);
    setLocModalOpen(true);
  }

  function handleMapsUrlChange(url: string, target: "modal" | "inline") {
    const coords = extractCoordsFromMapsUrl(url);
    if (target === "modal") {
      setLocForm((prev) => ({
        ...prev,
        maps_url: url,
        latitude: prev.latitude || (coords ? String(coords.lat) : ""),
        longitude: prev.longitude || (coords ? String(coords.lng) : ""),
      }));
    } else {
      setInlineLocForm((prev) => ({
        ...prev,
        maps_url: url,
        latitude: prev.latitude || (coords ? String(coords.lat) : ""),
        longitude: prev.longitude || (coords ? String(coords.lng) : ""),
      }));
    }
  }

  function submitLocation(e: React.FormEvent) {
    e.preventDefault();
    setLocError(null);
    startTransition(async () => {
      const res = await saveSurveyLocation(locForm, editingLocId);
      if (!res.ok) {
        setLocError(res.message);
        return;
      }
      setLocModalOpen(false);
      setSelectedLocId(res.id);
      setFeedback(editingLocId ? "Profil lokasi berhasil diperbarui." : "Lokasi baru berhasil disimpan.");
      router.refresh();
    });
  }

  function handleDeleteLocation(loc: FieldSurveyLocation) {
    if (!window.confirm(`Hapus lokasi "${loc.name}" beserta seluruh riwayat kunjungannya?`)) return;
    startTransition(async () => {
      const res = await deleteSurveyLocation(loc.id);
      if (!res.ok) {
        setFeedback(res.message);
        return;
      }
      if (selectedLocId === loc.id) setSelectedLocId(null);
      setFeedback(`Lokasi "${loc.name}" telah dihapus.`);
      router.refresh();
    });
  }

  // ---------- Handlers Modal Survei ----------
  function openNewSurvey(forLocationId?: string) {
    const targetLocId = forLocationId ?? selectedLocId ?? locations[0]?.id ?? "";
    setEditingSurveyId(null);
    setCreateLocInline(!targetLocId);
    setInlineLocForm(emptyLocationInput());
    setSurveyForm(emptySurveyInput(targetLocId, employeeId, today));
    setSurveyAttachments([]);
    setSurveyTab("umum");
    setSurveyError(null);
    setSurveyModalOpen(true);
  }

  function openEditSurvey(s: FieldSurveyRecord) {
    setEditingSurveyId(s.id);
    setCreateLocInline(false);
    setSurveyForm({
      location_id: s.location_id,
      survey_date: s.survey_date,
      surveyor_id: s.surveyor_id ?? employeeId,
      surveyor_names: s.surveyor_names ?? "",
      purpose: s.purpose,
      summary: s.summary ?? "",
      follow_up_action: s.follow_up_action ?? "",
      aqua_baseline: { ...s.aqua_baseline },
      tech_baseline: { ...s.tech_baseline },
    });
    setSurveyAttachments(moduleAttachmentsToFormItems(attachmentsBySurvey[s.id] ?? [], employeeId));
    setSurveyTab("umum");
    setSurveyError(null);
    setSurveyModalOpen(true);
  }

  function updateAqua<K extends keyof AquaBaseline>(key: K, value: AquaBaseline[K]) {
    setSurveyForm((prev) => ({
      ...prev,
      aqua_baseline: { ...prev.aqua_baseline, [key]: value },
    }));
  }

  function updateTech<K extends keyof TechBaseline>(key: K, value: TechBaseline[K]) {
    setSurveyForm((prev) => ({
      ...prev,
      tech_baseline: { ...prev.tech_baseline, [key]: value },
    }));
  }

  function submitSurvey(e: React.FormEvent) {
    e.preventDefault();
    setSurveyError(null);
    startTransition(async () => {
      const modAttachments = formItemsToModuleAttachments(surveyAttachments);
      const res = await saveFieldSurvey(
        {
          ...surveyForm,
          location_id: createLocInline ? "" : surveyForm.location_id,
        },
        editingSurveyId,
        modAttachments,
        createLocInline ? inlineLocForm : null,
      );
      if (!res.ok) {
        setSurveyError(res.message);
        return;
      }
      setSurveyModalOpen(false);
      setFeedback(editingSurveyId ? "Catatan survei berhasil diperbarui." : "Catatan survei lapangan berhasil disimpan.");
      router.refresh();
    });
  }

  function handleDeleteSurvey(s: FieldSurveyRecord) {
    if (!window.confirm(`Hapus catatan kunjungan tanggal ${formatDate(s.survey_date)}?`)) return;
    startTransition(async () => {
      const res = await deleteFieldSurvey(s.id);
      if (!res.ok) {
        setFeedback(res.message);
        return;
      }
      setFeedback("Catatan kunjungan telah dihapus.");
      router.refresh();
    });
  }

  function openSurveyInCalculator(s: FieldSurveyRecord, loc: FieldSurveyLocation) {
    const { budidaya, plts } = buildInputsFromSurvey({
      aqua: s.aqua_baseline,
      tech: s.tech_baseline,
      province: loc.province,
    });
    setCalcSeed({
      key: Date.now(),
      budidaya,
      plts,
      surveyId: s.id,
      internetSignal: s.tech_baseline.internet_signal ?? null,
    });
    setMainTab("kalkulator");
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-logo-leaf">
            Aquaculture &amp; Tech/Ops
          </p>
          <h1 className="text-2xl font-bold text-slate-900">Survei &amp; Lapangan</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Riwayat lokasi tambak, data baseline budidaya &amp; kelistrikan, serta panduan pertanyaan lapangan agar tim
            Aquaculture dan Tech/Ops saling sinkron saat kunjungan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {showGuide ? "Tutup panduan pertanyaan" : "Panduan pertanyaan lapangan"}
          </button>
          <button
            type="button"
            onClick={openNewLocation}
            className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-100"
          >
            + Tambah lokasi
          </button>
          <button
            type="button"
            onClick={() => openNewSurvey()}
            className="rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-800"
          >
            + Catat survei baru
          </button>
        </div>
      </div>

      {/* Tab utama: Riwayat Lokasi vs Kalkulator Budidaya & PLTS */}
      <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 w-fit">
        <button
          type="button"
          onClick={() => setMainTab("survei")}
          className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
            mainTab === "survei" ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Riwayat Lokasi &amp; Survei
        </button>
        <button
          type="button"
          onClick={() => setMainTab("kalkulator")}
          className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
            mainTab === "kalkulator" ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Kalkulator Budidaya &amp; PLTS
        </button>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-900">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-brand-700 hover:underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Panduan cepat lintas divisi (bisa dibuka langsung di HP saat di tambak) */}
      {showGuide && (
        <section className="grid gap-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Panduan Data Budidaya (untuk tim Tech saat ke tambak)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pertanyaan wajib ditanyakan ke petambak agar tim Aquaculture punya baseline lengkap:
            </p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-slate-700">
              {AQUA_FIELD_GUIDE.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ol>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Panduan Data Listrik &amp; Teknis (untuk tim Aqua saat ke tambak)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pertanyaan wajib dicatat agar kebutuhan watt, aerator, PLTS, dan EBII IoT bisa langsung dihitung:
            </p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-slate-700">
              {TECH_FIELD_GUIDE.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {mainTab === "kalkulator" ? (
        <FieldCalculator
          key={calcSeed?.key ?? 0}
          catalog={catalog}
          locations={locations}
          surveys={surveys}
          initialBudidaya={calcSeed?.budidaya ?? null}
          initialPlts={calcSeed?.plts ?? null}
          initialSurveyId={calcSeed?.surveyId ?? null}
          initialInternetSignal={calcSeed?.internetSignal ?? null}
        />
      ) : (
        <>
      {/* Ringkasan angka */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Total lokasi</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{formatNumber(stats.totalLocations)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Total kunjungan</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{formatNumber(stats.totalSurveys)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Potensial / Follow-up</p>
          <p className="mt-1 text-2xl font-bold text-brand-700">{formatNumber(stats.potentialCount)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-slate-500">Jadi Proyek / Klien</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{formatNumber(stats.convertedCount)}</p>
        </div>
      </div>

      {/* Peta Sebaran Indonesia Interaktif */}
      <IndonesiaSurveyMap
        locations={locations}
        surveysByLocation={surveysByLocation}
        selectedLocId={selectedLocId}
        onSelectLocation={(id) => setSelectedLocId(id)}
        activeRegion={activeRegion}
        onChangeRegion={(reg) => {
          setActiveRegion(reg);
          if (reg) setFilterProvince("");
        }}
      />

      {/* Filter */}
      <div className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-4">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari nama tambak, petambak, daerah..."
          className={inputCls}
        />
        <select
          value={filterProvince}
          onChange={(e) => setFilterProvince(e.target.value)}
          className={inputCls}
          aria-label="Filter provinsi"
        >
          <option value="">Semua provinsi</option>
          {usedProvinces.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          value={filterCommodity}
          onChange={(e) => setFilterCommodity(e.target.value)}
          className={inputCls}
          aria-label="Filter komoditas"
        >
          <option value="">Semua komoditas</option>
          {usedCommodities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className={inputCls}
          aria-label="Filter status"
        >
          <option value="">Semua status</option>
          {Object.entries(SURVEY_LOCATION_STATUSES).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lbl}
            </option>
          ))}
        </select>
      </div>

      {/* Tabel Riwayat Lokasi */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Riwayat Lokasi Survei ({formatNumber(filteredLocations.length)})
          </h2>
          <span className="text-xs text-slate-500">Klik baris lokasi untuk melihat baseline &amp; riwayat kunjungan</span>
        </div>

        {filteredLocations.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {locations.length === 0
              ? "Belum ada data lokasi survei. Klik tombol '+ Catat survei baru' untuk mulai mencatat kunjungan pertama."
              : "Tidak ada lokasi yang cocok dengan filter pencarian."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Lokasi &amp; Wilayah</th>
                  <th className="px-4 py-2.5 font-semibold">Komoditas &amp; Skala</th>
                  <th className="px-4 py-2.5 font-semibold">Kunjungan</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLocations.map((loc) => {
                  const visits = surveysByLocation.get(loc.id) ?? [];
                  const latest = visits[0] ?? null;
                  const isSelected = selectedLocId === loc.id;
                  const pondSummary =
                    latest?.aqua_baseline.pond_count || latest?.aqua_baseline.pond_area_m2
                      ? [
                          latest.aqua_baseline.pond_count ? `${latest.aqua_baseline.pond_count} kolam` : null,
                          latest.aqua_baseline.pond_area_m2 ? `${formatNumber(latest.aqua_baseline.pond_area_m2)} m²` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : null;
                  return (
                    <tr
                      key={loc.id}
                      onClick={() => setSelectedLocId(isSelected ? null : loc.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-brand-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{loc.name}</p>
                        <p className="text-xs text-slate-500">
                          {[loc.regency, loc.province].filter(Boolean).join(", ")}
                          {loc.owner_name ? ` · ${loc.owner_name}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-slate-800">{loc.primary_commodity || latest?.aqua_baseline.commodity || "—"}</p>
                        {pondSummary && <p className="text-xs text-slate-500">{pondSummary}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{visits.length} kali</p>
                        <p className="text-xs text-slate-500">
                          {latest ? `Terakhir ${formatDate(latest.survey_date)}` : "Belum ada catatan"}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${SURVEY_LOCATION_STATUS_COLORS[loc.status]}`}
                        >
                          {SURVEY_LOCATION_STATUSES[loc.status]}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Panel Detail Lokasi & Riwayat Kunjungan */}
      {selectedLocation && (
        <section className="flex flex-col gap-4 rounded-2xl border border-brand-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">{selectedLocation.name}</h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${SURVEY_LOCATION_STATUS_COLORS[selectedLocation.status]}`}
                >
                  {SURVEY_LOCATION_STATUSES[selectedLocation.status]}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {[selectedLocation.district_village, selectedLocation.regency, selectedLocation.province]
                  .filter(Boolean)
                  .join(", ")}
                {selectedLocation.owner_name ? ` · Petambak/PIC: ${selectedLocation.owner_name}` : ""}
                {selectedLocation.owner_phone ? ` (${selectedLocation.owner_phone})` : ""}
              </p>
              {selectedLocation.address && <p className="mt-0.5 text-xs text-slate-500">{selectedLocation.address}</p>}
              {selectedLocation.notes && <p className="mt-1 text-xs text-slate-700">{selectedLocation.notes}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                {selectedLocation.customer_id && customerMap.get(selectedLocation.customer_id) ? (
                  <Link
                    href={`/pelanggan/${selectedLocation.customer_id}`}
                    className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 font-medium text-brand-800 hover:bg-brand-100"
                  >
                    Pelanggan: {customerMap.get(selectedLocation.customer_id)!.name} →
                  </Link>
                ) : null}
                {selectedLocation.project_id && projectMap.get(selectedLocation.project_id) ? (
                  <Link
                    href={`/projects/${selectedLocation.project_id}`}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    Proyek: {projectMap.get(selectedLocation.project_id)!.number ? `${projectMap.get(selectedLocation.project_id)!.number} ` : ""}
                    {projectMap.get(selectedLocation.project_id)!.name} →
                  </Link>
                ) : (
                  <Link
                    href="/projects/baru"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-600 hover:bg-slate-100"
                  >
                    + Buat peluang proyek
                  </Link>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {buildGoogleMapsLink(selectedLocation) && (
                <a
                  href={buildGoogleMapsLink(selectedLocation)!}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Buka Google Maps
                </a>
              )}
              <button
                type="button"
                onClick={() => openEditLocation(selectedLocation)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Ubah lokasi
              </button>
              <button
                type="button"
                onClick={() => openNewSurvey(selectedLocation.id)}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                + Catat kunjungan di sini
              </button>
              {(canDeleteAny || selectedLocation.created_by === employeeId) && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDeleteLocation(selectedLocation)}
                  className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  Hapus
                </button>
              )}
            </div>
          </div>

          {/* Daftar kunjungan per lokasi */}
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Riwayat Kunjungan &amp; Baseline ({selectedSurveys.length})
            </h3>
            {selectedSurveys.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                Belum ada catatan kunjungan untuk lokasi ini. Klik &quot;+ Catat kunjungan di sini&quot; untuk mulai mengisi baseline.
              </p>
            ) : (
              selectedSurveys.map((s) => {
                const atts = attachmentsBySurvey[s.id] ?? [];
                const totalWatt = summarizeExistingPowerWatt(s.tech_baseline);
                return (
                  <article key={s.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {formatDate(s.survey_date)} · {SURVEY_PURPOSES[s.purpose]}
                        </p>
                        <p className="text-xs text-slate-500">
                          Tim lapangan: {s.surveyor_names || s.surveyor?.full_name || "—"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => openSurveyInCalculator(s, selectedLocation)}
                          className="rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                        >
                          Hitung di Kalkulator
                        </button>
                        {atts.length > 0 && (
                          <Link
                            href={`/survei/${s.id}/lampiran`}
                            className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-50"
                          >
                            Lihat foto/file ({atts.length})
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditSurvey(s)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Ubah
                        </button>
                        {(canDeleteAny || s.created_by === employeeId) && (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteSurvey(s)}
                            className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    {s.summary && <p className="mt-2 text-sm text-slate-800">{s.summary}</p>}

                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      {/* Ringkasan Baseline Budidaya */}
                      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                        <p className="font-semibold text-slate-900">Baseline Budidaya (Aqua)</p>
                        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-slate-700">
                          <dt className="text-slate-500">Komoditas</dt>
                          <dd className="font-medium">{s.aqua_baseline.commodity || "—"}</dd>
                          <dt className="text-slate-500">Jenis / Sistem</dt>
                          <dd>
                            {[
                              s.aqua_baseline.cultivation_type ? CULTIVATION_TYPES[s.aqua_baseline.cultivation_type] : null,
                              s.aqua_baseline.cultivation_system ? CULTIVATION_SYSTEMS[s.aqua_baseline.cultivation_system] : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </dd>
                          <dt className="text-slate-500">Kolam &amp; Luas</dt>
                          <dd>
                            {s.aqua_baseline.pond_count ? `${s.aqua_baseline.pond_count} kolam` : "—"}
                            {s.aqua_baseline.pond_area_m2 ? ` × ${formatNumber(s.aqua_baseline.pond_area_m2)} m²` : ""}
                            {s.aqua_baseline.pond_depth_m ? ` (dalam ${s.aqua_baseline.pond_depth_m} m)` : ""}
                          </dd>
                          <dt className="text-slate-500">Padat Tebar / SR / FCR</dt>
                          <dd>
                            {[
                              s.aqua_baseline.stocking_density != null ? `${s.aqua_baseline.stocking_density}/m²` : null,
                              s.aqua_baseline.survival_rate_pct != null ? `SR ${s.aqua_baseline.survival_rate_pct}%` : null,
                              s.aqua_baseline.fcr != null ? `FCR ${s.aqua_baseline.fcr}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </dd>
                          <dt className="text-slate-500">Kualitas Air</dt>
                          <dd>
                            {[
                              s.aqua_baseline.water_ph != null ? `pH ${s.aqua_baseline.water_ph}` : null,
                              s.aqua_baseline.water_do_mg_l != null ? `DO ${s.aqua_baseline.water_do_mg_l}` : null,
                              s.aqua_baseline.water_salinity_ppt != null ? `Sal ${s.aqua_baseline.water_salinity_ppt} ppt` : null,
                              s.aqua_baseline.water_temp_c != null ? `${s.aqua_baseline.water_temp_c}°C` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </dd>
                        </dl>
                        {s.aqua_baseline.main_challenges && (
                          <p className="mt-2 border-t border-slate-100 pt-1.5 text-slate-600">
                            <span className="font-medium text-slate-800">Kendala:</span> {s.aqua_baseline.main_challenges}
                          </p>
                        )}
                      </div>

                      {/* Ringkasan Baseline Listrik & Teknis */}
                      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                        <p className="font-semibold text-slate-900">Baseline Listrik &amp; Teknis (Tech)</p>
                        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-slate-700">
                          <dt className="text-slate-500">Sumber &amp; Daya</dt>
                          <dd className="font-medium">
                            {[
                              s.tech_baseline.power_source ? POWER_SOURCES[s.tech_baseline.power_source] : null,
                              s.tech_baseline.pln_va,
                              s.tech_baseline.pln_phase ? PLN_PHASES[s.tech_baseline.pln_phase] : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </dd>
                          <dt className="text-slate-500">Tagihan / Bulan</dt>
                          <dd>
                            {s.tech_baseline.monthly_bill_rp
                              ? `Rp ${formatNumber(Math.round(s.tech_baseline.monthly_bill_rp))}`
                              : "—"}
                          </dd>
                          <dt className="text-slate-500">Aerator Eksisting</dt>
                          <dd>
                            {s.tech_baseline.existing_aerator_count
                              ? `${s.tech_baseline.existing_aerator_count} unit${
                                  s.tech_baseline.existing_aerator_watt ? ` × ${s.tech_baseline.existing_aerator_watt} W` : ""
                                }${totalWatt ? ` (${formatNumber(totalWatt)} W)` : ""}`
                              : s.tech_baseline.existing_aerator_type || "—"}
                          </dd>
                          <dt className="text-slate-500">Atap / Lahan PLTS</dt>
                          <dd>
                            {[
                              s.tech_baseline.roof_or_land_type ? ROOF_OR_LAND_TYPES[s.tech_baseline.roof_or_land_type] : null,
                              s.tech_baseline.available_area_m2 ? `${formatNumber(s.tech_baseline.available_area_m2)} m²` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </dd>
                          <dt className="text-slate-500">Sinyal Internet</dt>
                          <dd>
                            {s.tech_baseline.internet_signal ? INTERNET_SIGNALS[s.tech_baseline.internet_signal] : "—"}
                          </dd>
                        </dl>
                        {s.tech_baseline.tech_notes && (
                          <p className="mt-2 border-t border-slate-100 pt-1.5 text-slate-600">
                            <span className="font-medium text-slate-800">Catatan teknis:</span> {s.tech_baseline.tech_notes}
                          </p>
                        )}
                      </div>
                    </div>

                    {Array.isArray(s.calc_result?.recommendations) && s.calc_result.recommendations.length > 0 && (
                      <div className="mt-2.5 rounded-lg border border-brand-200 bg-brand-50/50 p-2.5 text-xs">
                        <p className="font-semibold text-brand-900">Rekomendasi Produk Tersimpan:</p>
                        <ul className="mt-1 space-y-0.5 text-slate-700">
                          {(s.calc_result.recommendations as { title?: string; quantity?: string }[]).map((r, idx) => (
                            <li key={idx}>
                              <span className="font-medium text-slate-900">{r.title}</span>
                              {r.quantity ? ` — ${r.quantity}` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {s.follow_up_action && (
                      <p className="mt-2.5 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                        <span className="font-semibold">Tindak lanjut:</span> {s.follow_up_action}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      )}
        </>
      )}

      {/* Modal Tambah / Ubah Lokasi */}
      {locModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                {editingLocId ? "Ubah Profil Lokasi" : "Tambah Lokasi Survei Baru"}
              </h2>
              <button
                type="button"
                onClick={() => setLocModalOpen(false)}
                className="text-sm font-medium text-slate-500 hover:text-slate-800"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={submitLocation} className="mt-4 flex flex-col gap-3">
              {locError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{locError}</p>
              )}

              <div>
                <label className={labelCls}>Nama Tambak / Kelompok / Lokasi *</label>
                <input
                  required
                  value={locForm.name}
                  onChange={(e) => setLocForm({ ...locForm, name: e.target.value })}
                  placeholder="Mis. Tambak Udang Pak Hendra — Sayung"
                  className={inputCls}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Nama Petambak / PIC</label>
                  <input
                    value={locForm.owner_name}
                    onChange={(e) => setLocForm({ ...locForm, owner_name: e.target.value })}
                    placeholder="Mis. Pak Hendra"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>No. HP / WhatsApp</label>
                  <input
                    value={locForm.owner_phone}
                    onChange={(e) => setLocForm({ ...locForm, owner_phone: e.target.value })}
                    placeholder="08..."
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Provinsi *</label>
                  <select
                    required
                    value={locForm.province}
                    onChange={(e) => setLocForm({ ...locForm, province: e.target.value })}
                    className={inputCls}
                  >
                    {INDONESIA_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Kabupaten / Kota</label>
                  <input
                    value={locForm.regency}
                    onChange={(e) => setLocForm({ ...locForm, regency: e.target.value })}
                    placeholder="Mis. Kab. Demak"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Kecamatan / Desa</label>
                  <input
                    value={locForm.district_village}
                    onChange={(e) => setLocForm({ ...locForm, district_village: e.target.value })}
                    placeholder="Mis. Kec. Sayung, Desa Bedono"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Komoditas Utama</label>
                  <select
                    value={locForm.primary_commodity}
                    onChange={(e) => setLocForm({ ...locForm, primary_commodity: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">— Pilih komoditas —</option>
                    {SURVEY_COMMODITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>Link Google Maps (Share Location dari HP)</label>
                <input
                  type="url"
                  value={locForm.maps_url}
                  onChange={(e) => handleMapsUrlChange(e.target.value, "modal")}
                  placeholder="https://maps.google.com/..."
                  className={inputCls}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Jika link mengandung koordinat, kolom Lintang &amp; Bujur di bawah akan terisi otomatis.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelCls}>Lintang (opsional)</label>
                  <input
                    value={locForm.latitude}
                    onChange={(e) => setLocForm({ ...locForm, latitude: e.target.value })}
                    placeholder="-6.9821"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Bujur (opsional)</label>
                  <input
                    value={locForm.longitude}
                    onChange={(e) => setLocForm({ ...locForm, longitude: e.target.value })}
                    placeholder="110.4091"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Status Lokasi</label>
                  <select
                    value={locForm.status}
                    onChange={(e) => setLocForm({ ...locForm, status: e.target.value as SurveyLocationStatus })}
                    className={inputCls}
                  >
                    {Object.entries(SURVEY_LOCATION_STATUSES).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Tautkan ke Pelanggan (opsional)</label>
                  <select
                    value={locForm.customer_id ?? ""}
                    onChange={(e) => setLocForm({ ...locForm, customer_id: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">— Belum ditautkan —</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Tautkan ke Proyek (opsional)</label>
                  <select
                    value={locForm.project_id ?? ""}
                    onChange={(e) => setLocForm({ ...locForm, project_id: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">— Belum ditautkan —</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.number ? `${p.number} — ` : ""}{p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>Catatan Umum Lokasi</label>
                <textarea
                  rows={2}
                  value={locForm.notes}
                  onChange={(e) => setLocForm({ ...locForm, notes: e.target.value })}
                  placeholder="Akses jalan, catatan pemilik, atau konteks kerja sama..."
                  className={inputCls}
                />
              </div>

              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLocModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                >
                  {isPending ? "Menyimpan..." : "Simpan lokasi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Form Survei Terpandu (3 Tab: Umum & Foto, Baseline Budidaya, Baseline Listrik & Teknis) */}
      {surveyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingSurveyId ? "Ubah Catatan Survei" : "Catat Survei Lapangan"}
                </h2>
                <p className="text-xs text-slate-500">
                  Isi data yang sempat diperoleh di lapangan; kolom lain bisa dilengkapi menyusul.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSurveyModalOpen(false)}
                className="text-sm font-medium text-slate-500 hover:text-slate-800"
              >
                Tutup
              </button>
            </div>

            {/* Tab navigasi form */}
            <div className="flex border-b border-slate-200 bg-slate-50 px-5 text-xs font-semibold">
              {(
                [
                  ["umum", "1. Lokasi & Kunjungan"],
                  ["aqua", "2. Baseline Budidaya"],
                  ["tech", "3. Baseline Listrik & Teknis"],
                ] as const
              ).map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSurveyTab(key)}
                  className={`border-b-2 px-3 py-2.5 transition-colors ${
                    surveyTab === key
                      ? "border-brand-700 text-brand-800"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <form onSubmit={submitSurvey} className="flex-1 overflow-y-auto px-5 py-4">
              {surveyError && (
                <p className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {surveyError}
                </p>
              )}

              {/* TAB 1: LOKASI & KUNJUNGAN */}
              {surveyTab === "umum" && (
                <div className="flex flex-col gap-3">
                  {!editingSurveyId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <span className="text-xs font-medium text-slate-700">Lokasi tambak:</span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setCreateLocInline(false)}
                          disabled={locations.length === 0}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                            !createLocInline
                              ? "bg-brand-700 text-white"
                              : "border border-slate-300 bg-white text-slate-700 disabled:opacity-50"
                          }`}
                        >
                          Pilih lokasi lama
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreateLocInline(true)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                            createLocInline ? "bg-brand-700 text-white" : "border border-slate-300 bg-white text-slate-700"
                          }`}
                        >
                          + Lokasi baru
                        </button>
                      </div>
                    </div>
                  )}

                  {!createLocInline ? (
                    <div>
                      <label className={labelCls}>Pilih Lokasi Tambak *</label>
                      <select
                        required
                        value={surveyForm.location_id}
                        onChange={(e) => setSurveyForm({ ...surveyForm, location_id: e.target.value })}
                        className={inputCls}
                      >
                        <option value="">— Pilih lokasi —</option>
                        {locations.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name} ({[l.regency, l.province].filter(Boolean).join(", ")})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="grid gap-3 rounded-xl border border-brand-200 bg-brand-50/30 p-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Nama Tambak / Lokasi Baru *</label>
                        <input
                          required
                          value={inlineLocForm.name}
                          onChange={(e) => setInlineLocForm({ ...inlineLocForm, name: e.target.value })}
                          placeholder="Mis. Tambak Nila Bu Siti — Kendal"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Provinsi *</label>
                        <select
                          required
                          value={inlineLocForm.province}
                          onChange={(e) => setInlineLocForm({ ...inlineLocForm, province: e.target.value })}
                          className={inputCls}
                        >
                          {INDONESIA_PROVINCES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Kabupaten / Kota</label>
                        <input
                          value={inlineLocForm.regency}
                          onChange={(e) => setInlineLocForm({ ...inlineLocForm, regency: e.target.value })}
                          placeholder="Mis. Kab. Kendal"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Nama Petambak / PIC</label>
                        <input
                          value={inlineLocForm.owner_name}
                          onChange={(e) => setInlineLocForm({ ...inlineLocForm, owner_name: e.target.value })}
                          placeholder="Nama kontak di lokasi"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Link Google Maps</label>
                        <input
                          type="url"
                          value={inlineLocForm.maps_url}
                          onChange={(e) => handleMapsUrlChange(e.target.value, "inline")}
                          placeholder="Tempel link Share Location"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Tanggal Kunjungan *</label>
                      <input
                        type="date"
                        required
                        value={surveyForm.survey_date}
                        onChange={(e) => setSurveyForm({ ...surveyForm, survey_date: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Tujuan Kunjungan</label>
                      <select
                        value={surveyForm.purpose}
                        onChange={(e) => setSurveyForm({ ...surveyForm, purpose: e.target.value as SurveyPurpose })}
                        className={inputCls}
                      >
                        {Object.entries(SURVEY_PURPOSES).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>PIC Survei Utama</label>
                      <select
                        value={surveyForm.surveyor_id}
                        onChange={(e) => setSurveyForm({ ...surveyForm, surveyor_id: e.target.value })}
                        className={inputCls}
                      >
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.full_name} {emp.dept_code ? `(${emp.dept_code})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Anggota Tim yang Turun (opsional)</label>
                      <input
                        value={surveyForm.surveyor_names}
                        onChange={(e) => setSurveyForm({ ...surveyForm, surveyor_names: e.target.value })}
                        placeholder="Mis. Silvi, Yuli"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Ringkasan Hasil Kunjungan</label>
                    <textarea
                      rows={2}
                      value={surveyForm.summary}
                      onChange={(e) => setSurveyForm({ ...surveyForm, summary: e.target.value })}
                      placeholder="Gambaran singkat kondisi tambak dan minat petambak..."
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Rencana Tindak Lanjut</label>
                    <input
                      value={surveyForm.follow_up_action}
                      onChange={(e) => setSurveyForm({ ...surveyForm, follow_up_action: e.target.value })}
                      placeholder="Mis. Kirim simulasi paket 2 Brush Aerator + PLTS minggu depan"
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Foto Lapangan / Dokumen Pendukung (tersimpan di Google Drive)</label>
                    <FileOrLinkInput
                      items={surveyAttachments}
                      onChange={setSurveyAttachments}
                      uploadContext={{
                        module: "field_survey",
                        purpose: "photo",
                        employeeId,
                        recordId: editingSurveyId,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* TAB 2: BASELINE BUDIDAYA (AQUA) */}
              {surveyTab === "aqua" && (
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3 text-xs text-brand-950">
                    <p className="font-semibold">Checklist pertanyaan budidaya (bantu tim Tech saat di tambak):</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-brand-900">
                      {AQUA_FIELD_GUIDE.map((qText, i) => (
                        <li key={i}>{qText}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls}>Komoditas</label>
                      <select
                        value={surveyForm.aqua_baseline.commodity ?? ""}
                        onChange={(e) => updateAqua("commodity", e.target.value || null)}
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {SURVEY_COMMODITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Jenis Budidaya</label>
                      <select
                        value={surveyForm.aqua_baseline.cultivation_type ?? ""}
                        onChange={(e) =>
                          updateAqua("cultivation_type", (e.target.value || null) as CultivationType | null)
                        }
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(CULTIVATION_TYPES).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Sistem Budidaya</label>
                      <select
                        value={surveyForm.aqua_baseline.cultivation_system ?? ""}
                        onChange={(e) =>
                          updateAqua("cultivation_system", (e.target.value || null) as CultivationSystem | null)
                        }
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(CULTIVATION_SYSTEMS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls}>Jumlah Kolam Aktif</label>
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={surveyForm.aqua_baseline.pond_count ?? ""}
                        onChange={(e) => updateAqua("pond_count", numOrNull(e.target.value))}
                        placeholder="Mis. 4"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Luas Rata-rata / Kolam (m²)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={surveyForm.aqua_baseline.pond_area_m2 ?? ""}
                        onChange={(e) => updateAqua("pond_area_m2", numOrNull(e.target.value))}
                        placeholder="Mis. 1000"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Kedalaman Air (m)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={surveyForm.aqua_baseline.pond_depth_m ?? ""}
                        onChange={(e) => updateAqua("pond_depth_m", numOrNull(e.target.value))}
                        placeholder="Mis. 1.2"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-4">
                    <div>
                      <label className={labelCls}>Padat Tebar (ekor/m²)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={surveyForm.aqua_baseline.stocking_density ?? ""}
                        onChange={(e) => updateAqua("stocking_density", numOrNull(e.target.value))}
                        placeholder="Mis. 30"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>SR (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        value={surveyForm.aqua_baseline.survival_rate_pct ?? ""}
                        onChange={(e) => updateAqua("survival_rate_pct", numOrNull(e.target.value))}
                        placeholder="Mis. 80"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Size Panen (ekor/kg)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={surveyForm.aqua_baseline.harvest_size_per_kg ?? ""}
                        onChange={(e) => updateAqua("harvest_size_per_kg", numOrNull(e.target.value))}
                        placeholder="Mis. 4"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>FCR</label>
                      <input
                        type="number"
                        min={0}
                        step="0.05"
                        value={surveyForm.aqua_baseline.fcr ?? ""}
                        onChange={(e) => updateAqua("fcr", numOrNull(e.target.value))}
                        placeholder="Mis. 1.25"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Lama 1 Siklus (bulan)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={surveyForm.aqua_baseline.cycle_months ?? ""}
                        onChange={(e) => updateAqua("cycle_months", numOrNull(e.target.value))}
                        placeholder="Mis. 4"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Sumber Air</label>
                      <input
                        value={surveyForm.aqua_baseline.water_source ?? ""}
                        onChange={(e) => updateAqua("water_source", e.target.value || null)}
                        placeholder="Mis. Air payau saluran irigasi / sumur bor"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label className={labelCls}>pH Air</label>
                      <input
                        type="number"
                        step="0.1"
                        value={surveyForm.aqua_baseline.water_ph ?? ""}
                        onChange={(e) => updateAqua("water_ph", numOrNull(e.target.value))}
                        placeholder="7.5"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>DO (mg/L)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={surveyForm.aqua_baseline.water_do_mg_l ?? ""}
                        onChange={(e) => updateAqua("water_do_mg_l", numOrNull(e.target.value))}
                        placeholder="5.0"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Salinitas (ppt)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={surveyForm.aqua_baseline.water_salinity_ppt ?? ""}
                        onChange={(e) => updateAqua("water_salinity_ppt", numOrNull(e.target.value))}
                        placeholder="15"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Suhu (°C)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={surveyForm.aqua_baseline.water_temp_c ?? ""}
                        onChange={(e) => updateAqua("water_temp_c", numOrNull(e.target.value))}
                        placeholder="29"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Kendala Utama Petambak</label>
                    <textarea
                      rows={2}
                      value={surveyForm.aqua_baseline.main_challenges ?? ""}
                      onChange={(e) => updateAqua("main_challenges", e.target.value || null)}
                      placeholder="Mis. DO sering turun dini hari, biaya listrik kincir tinggi..."
                      className={inputCls}
                    />
                  </div>
                </div>
              )}

              {/* TAB 3: BASELINE LISTRIK & TEKNIS (TECH) */}
              {surveyTab === "tech" && (
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
                    <p className="font-semibold">Checklist pertanyaan listrik &amp; teknis (bantu tim Aqua saat di tambak):</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-900">
                      {TECH_FIELD_GUIDE.map((qText, i) => (
                        <li key={i}>{qText}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls}>Sumber Listrik</label>
                      <select
                        value={surveyForm.tech_baseline.power_source ?? ""}
                        onChange={(e) => updateTech("power_source", (e.target.value || null) as PowerSource | null)}
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(POWER_SOURCES).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Daya Terpasang PLN</label>
                      <select
                        value={surveyForm.tech_baseline.pln_va ?? ""}
                        onChange={(e) => updateTech("pln_va", e.target.value || null)}
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {PLN_VA_OPTIONS.map((va) => (
                          <option key={va} value={va}>
                            {va}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Fase Listrik</label>
                      <select
                        value={surveyForm.tech_baseline.pln_phase ?? ""}
                        onChange={(e) => updateTech("pln_phase", (e.target.value || null) as PlnPhase | null)}
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(PLN_PHASES).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Golongan Tarif PLN</label>
                      <select
                        value={surveyForm.tech_baseline.pln_tariff_group ?? ""}
                        onChange={(e) => updateTech("pln_tariff_group", e.target.value || null)}
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {PLN_TARIFF_GROUPS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Tagihan Listrik / BBM per Bulan (Rp)</label>
                      <input
                        type="number"
                        min={0}
                        step="10000"
                        value={surveyForm.tech_baseline.monthly_bill_rp ?? ""}
                        onChange={(e) => updateTech("monthly_bill_rp", numOrNull(e.target.value))}
                        placeholder="Mis. 2500000"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-4">
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Jenis Kincir / Aerator Eksisting</label>
                      <input
                        value={surveyForm.tech_baseline.existing_aerator_type ?? ""}
                        onChange={(e) => updateTech("existing_aerator_type", e.target.value || null)}
                        placeholder="Mis. Kincir 1 HP / Blower / Belum ada"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Jumlah Unit</label>
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={surveyForm.tech_baseline.existing_aerator_count ?? ""}
                        onChange={(e) => updateTech("existing_aerator_count", numOrNull(e.target.value))}
                        placeholder="Mis. 4"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Daya / Unit (Watt)</label>
                      <input
                        type="number"
                        min={0}
                        step="10"
                        value={surveyForm.tech_baseline.existing_aerator_watt ?? ""}
                        onChange={(e) => updateTech("existing_aerator_watt", numOrNull(e.target.value))}
                        placeholder="Mis. 750"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls}>Jam Nyala / Hari</label>
                      <input
                        type="number"
                        min={0}
                        max={24}
                        step="1"
                        value={surveyForm.tech_baseline.operating_hours_per_day ?? ""}
                        onChange={(e) => updateTech("operating_hours_per_day", numOrNull(e.target.value))}
                        placeholder="Mis. 16"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Kondisi Atap / Lahan PLTS</label>
                      <select
                        value={surveyForm.tech_baseline.roof_or_land_type ?? ""}
                        onChange={(e) =>
                          updateTech("roof_or_land_type", (e.target.value || null) as RoofOrLandType | null)
                        }
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(ROOF_OR_LAND_TYPES).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Luas Area Panel (m²)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={surveyForm.tech_baseline.available_area_m2 ?? ""}
                        onChange={(e) => updateTech("available_area_m2", numOrNull(e.target.value))}
                        placeholder="Mis. 30"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelCls}>Sinyal Internet (untuk EBII IoT)</label>
                      <select
                        value={surveyForm.tech_baseline.internet_signal ?? ""}
                        onChange={(e) =>
                          updateTech("internet_signal", (e.target.value || null) as InternetSignal | null)
                        }
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(INTERNET_SIGNALS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Kebutuhan Sistem PLTS</label>
                      <select
                        value={surveyForm.tech_baseline.plts_system_type ?? ""}
                        onChange={(e) =>
                          updateTech("plts_system_type", (e.target.value || null) as PltsSystemType | null)
                        }
                        className={inputCls}
                      >
                        <option value="">— Pilih —</option>
                        {Object.entries(PLTS_SYSTEM_TYPES).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Catatan Teknis Tambahan</label>
                    <textarea
                      rows={2}
                      value={surveyForm.tech_baseline.tech_notes ?? ""}
                      onChange={(e) => updateTech("tech_notes", e.target.value || null)}
                      placeholder="Mis. Jarak panel ke kolam 40 m, tegangan sering drop sore hari..."
                      className={inputCls}
                    />
                  </div>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex gap-2">
                  {surveyTab !== "umum" && (
                    <button
                      type="button"
                      onClick={() => setSurveyTab(surveyTab === "tech" ? "aqua" : "umum")}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Sebelumnya
                    </button>
                  )}
                  {surveyTab !== "tech" && (
                    <button
                      type="button"
                      onClick={() => setSurveyTab(surveyTab === "umum" ? "aqua" : "tech")}
                      className="rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                    >
                      Lanjut ke {surveyTab === "umum" ? "Baseline Budidaya" : "Baseline Listrik"}
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSurveyModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isPending}
                    className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
                  >
                    {isPending ? "Menyimpan..." : "Simpan survei"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

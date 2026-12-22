"use client";

import { useMemo, useState } from "react";
import { BRAND_HEX } from "@/lib/brand";
import { formatDate } from "@/lib/format";
import {
  SURVEY_LOCATION_STATUSES,
  SURVEY_LOCATION_STATUS_COLORS,
  buildGoogleMapsLink,
  type FieldSurveyLocation,
  type FieldSurveyRecord,
  type SurveyLocationStatus,
} from "@/lib/field-survey";
import {
  INDONESIA_ISLANDS,
  ISLAND_REGIONS,
  MAP_HEIGHT,
  MAP_WIDTH,
  polygonPointsToSvg,
  resolveSurveyPins,
  type IslandRegion,
} from "@/lib/indonesia-map";

type Props = {
  locations: FieldSurveyLocation[];
  surveysByLocation: Map<string, FieldSurveyRecord[]>;
  selectedLocId: string | null;
  onSelectLocation: (locId: string) => void;
  activeRegion: IslandRegion | "";
  onChangeRegion: (region: IslandRegion | "") => void;
};

const PIN_FILL: Record<SurveyLocationStatus, string> = {
  converted: "#059669", // emerald-600
  potential: BRAND_HEX, // warna utama Crustea
  follow_up: "#d97706", // amber-600
  new_survey: "#475569", // slate-600
  inactive: "#94a3b8", // slate-400
};

export default function IndonesiaSurveyMap({
  locations,
  surveysByLocation,
  selectedLocId,
  onSelectLocation,
  activeRegion,
  onChangeRegion,
}: Props) {
  const [collapsed, setCollapsed] = useState(false);

  const pins = useMemo(() => resolveSurveyPins(locations), [locations]);

  const regionCounts = useMemo(() => {
    const counts: Record<IslandRegion, number> = {
      sumatera: 0,
      jawa: 0,
      bali_nusra: 0,
      kalimantan: 0,
      sulawesi: 0,
      maluku_papua: 0,
    };
    for (const p of pins) counts[p.region] += 1;
    return counts;
  }, [pins]);

  const visiblePins = useMemo(
    () => (activeRegion ? pins.filter((p) => p.region === activeRegion) : pins),
    [pins, activeRegion],
  );

  const activePin = useMemo(
    () => visiblePins.find((p) => p.location.id === selectedLocId) ?? null,
    [visiblePins, selectedLocId],
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Peta Sebaran Lokasi Survei</h2>
          <p className="text-xs text-slate-500">
            Klik titik di peta untuk melihat ringkasan baseline, atau pilih pulau untuk menyaring daftar di bawah.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {collapsed ? "Tampilkan peta" : "Sembunyikan peta"}
        </button>
      </div>

      {!collapsed && (
        <div className="p-3 sm:p-4">
          {/* Filter cepat per pulau */}
          <div className="mb-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onChangeRegion("")}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                activeRegion === ""
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Semua Pulau ({pins.length})
            </button>
            {(Object.entries(ISLAND_REGIONS) as [IslandRegion, string][]).map(([reg, lbl]) => (
              <button
                key={reg}
                type="button"
                onClick={() => onChangeRegion(activeRegion === reg ? "" : reg)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeRegion === reg
                    ? "border-brand-700 bg-brand-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {lbl} ({regionCounts[reg]})
              </button>
            ))}
          </div>

          {/* Kanvas Peta Indonesia SVG */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/80">
            <svg
              viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
              className="h-auto min-w-[640px] w-full select-none"
              role="img"
              aria-label="Peta sebaran lokasi survei tambak di Indonesia"
            >
              {/* Garis bantu ekuator halus */}
              <line
                x1={0}
                y1={((6.5 - 0) / (6.5 - -11.5)) * MAP_HEIGHT}
                x2={MAP_WIDTH}
                y2={((6.5 - 0) / (6.5 - -11.5)) * MAP_HEIGHT}
                stroke="#cbd5e1"
                strokeDasharray="4 6"
                strokeWidth={0.8}
              />

              {/* Siluet pulau-pulau Indonesia */}
              {INDONESIA_ISLANDS.map((island) => {
                const dimmed = activeRegion !== "" && island.region !== activeRegion;
                return (
                  <polygon
                    key={island.id}
                    points={polygonPointsToSvg(island.coords)}
                    onClick={() => onChangeRegion(activeRegion === island.region ? "" : island.region)}
                    className="cursor-pointer transition-colors"
                    fill={dimmed ? "#e2e8f0" : "#d1fae5"}
                    stroke={dimmed ? "#cbd5e1" : "#6ee7b7"}
                    strokeWidth={1.2}
                  >
                    <title>{island.label}</title>
                  </polygon>
                );
              })}

              {/* Titik pin lokasi survei */}
              {visiblePins.map((pin) => {
                const isSelected = pin.location.id === selectedLocId;
                const fill = PIN_FILL[pin.location.status];
                const visitCount = surveysByLocation.get(pin.location.id)?.length ?? 0;
                return (
                  <g
                    key={pin.location.id}
                    transform={`translate(${pin.x}, ${pin.y})`}
                    onClick={() => onSelectLocation(pin.location.id)}
                    className="cursor-pointer"
                  >
                    {isSelected && (
                      <circle r={13} fill={fill} fillOpacity={0.22} stroke={fill} strokeWidth={1.5} />
                    )}
                    <circle
                      r={isSelected ? 7.5 : 5.5}
                      fill={fill}
                      stroke="#ffffff"
                      strokeWidth={2}
                    />
                    <title>
                      {`${pin.location.name} — ${[pin.location.regency, pin.location.province].filter(Boolean).join(", ")} (${visitCount} kunjungan)`}
                    </title>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legenda status */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-3">
              {(Object.entries(SURVEY_LOCATION_STATUSES) as [SurveyLocationStatus, string][]).map(([k, lbl]) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: PIN_FILL[k] }}
                  />
                  {lbl}
                </span>
              ))}
            </div>
            <span className="text-slate-400">
              {visiblePins.length === 0
                ? "Belum ada titik di wilayah ini"
                : `${visiblePins.length} lokasi ditampilkan`}
            </span>
          </div>

          {/* Ringkasan singkat titik yang sedang dipilih */}
          {activePin && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/50 px-3.5 py-2.5 text-xs">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900">{activePin.location.name}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${SURVEY_LOCATION_STATUS_COLORS[activePin.location.status]}`}
                  >
                    {SURVEY_LOCATION_STATUSES[activePin.location.status]}
                  </span>
                  {!activePin.exactCoords && (
                    <span className="text-[11px] text-slate-500">(posisi perkiraan provinsi)</span>
                  )}
                </div>
                <p className="mt-0.5 text-slate-600">
                  {[activePin.location.regency, activePin.location.province].filter(Boolean).join(", ")}
                  {activePin.location.primary_commodity ? ` · ${activePin.location.primary_commodity}` : ""}
                  {(() => {
                    const visits = surveysByLocation.get(activePin.location.id) ?? [];
                    return visits.length > 0
                      ? ` · ${visits.length} kunjungan (terakhir ${formatDate(visits[0].survey_date)})`
                      : " · Belum ada catatan kunjungan";
                  })()}
                </p>
              </div>
              {buildGoogleMapsLink(activePin.location) && (
                <a
                  href={buildGoogleMapsLink(activePin.location)!}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-50"
                >
                  Buka Google Maps
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

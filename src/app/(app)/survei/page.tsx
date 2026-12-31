import type { Metadata } from "next";
import { getCurrentEmployee } from "@/lib/auth";
import { PRODUCT_COLUMNS, isValidOn, toProduct } from "@/lib/commission";
import { todayJakarta } from "@/lib/format";
import {
  normalizeAquaBaseline,
  normalizeTechBaseline,
  type FieldSurveyLocation,
  type FieldSurveyRecord,
} from "@/lib/field-survey";
import type { CatalogProductLite } from "@/lib/field-calculator";
import { groupAttachmentsByRecord, MODULE_ATTACHMENT_COLUMNS } from "@/lib/module-attachments-server";
import type { ModuleAttachmentRow } from "@/lib/module-attachments";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import SurveyBoard from "./SurveyBoard";

export const metadata: Metadata = { title: "Survei & Lapangan - Crustea Portal" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const LOCATION_COLUMNS =
  "id, name, owner_name, owner_phone, province, regency, district_village, address, latitude, longitude, maps_url, status, primary_commodity, customer_id, project_id, notes, created_by, updated_by, created_at, updated_at";

const SURVEY_COLUMNS =
  "id, location_id, survey_date, surveyor_id, surveyor_names, purpose, summary, aqua_baseline, tech_baseline, calc_result, follow_up_action, created_by, updated_by, created_at, updated_at, surveyor:employees!field_surveys_surveyor_id_fkey(full_name)";

export default async function SurveiPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");

  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();

  const [locsRes, surveysRes, empsRes, attRes, prodRes, custRes, projRes] = await Promise.all([
    fetchAll<Record<string, unknown>>(() =>
      supabase
        .from("field_survey_locations")
        .select(LOCATION_COLUMNS)
        .order("updated_at", { ascending: false }),
    ),
    fetchAll<Record<string, unknown>>(() =>
      supabase
        .from("field_surveys")
        .select(SURVEY_COLUMNS)
        .order("survey_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ),
    supabase.from("employees").select("id, full_name, dept_code").eq("is_active", true).order("full_name"),
    fetchAll<ModuleAttachmentRow>(() =>
      supabase
        .from("module_attachments")
        .select(MODULE_ATTACHMENT_COLUMNS)
        .eq("module", "field_survey")
        .order("created_at"),
    ),
    supabase.from("products").select(PRODUCT_COLUMNS).order("name").order("valid_from", { ascending: false }),
    fetchAll<{ id: string; name: string }>(() =>
      supabase.from("customers").select("id, name").order("name"),
    ),
    fetchAll<{ id: string; number: string | null; name: string }>(() =>
      supabase.from("aqua_projects").select("id, number, name").order("created_at", { ascending: false }),
    ),
  ]);

  const migrationMissing = Boolean(
    locsRes.error &&
      (locsRes.error.message.includes("field_survey_locations") ||
        locsRes.error.message.includes("does not exist") ||
        locsRes.error.message.includes("schema cache")),
  );

  const locations: FieldSurveyLocation[] = migrationMissing
    ? []
    : locsRes.data.map((raw) => ({
        ...(raw as unknown as FieldSurveyLocation),
        latitude: raw.latitude != null ? Number(raw.latitude) : null,
        longitude: raw.longitude != null ? Number(raw.longitude) : null,
      }));

  const surveys: FieldSurveyRecord[] = migrationMissing
    ? []
    : surveysRes.data.map((raw) => {
        const survRaw = Array.isArray(raw.surveyor) ? raw.surveyor[0] : raw.surveyor;
        return {
          ...(raw as unknown as FieldSurveyRecord),
          aqua_baseline: normalizeAquaBaseline(raw.aqua_baseline),
          tech_baseline: normalizeTechBaseline(raw.tech_baseline),
          calc_result:
            raw.calc_result && typeof raw.calc_result === "object" && !Array.isArray(raw.calc_result)
              ? (raw.calc_result as Record<string, unknown>)
              : {},
          surveyor: survRaw && typeof survRaw === "object" ? (survRaw as { full_name: string }) : null,
        };
      });

  const employees = ((empsRes.data ?? []) as { id: string; full_name: string; dept_code: string | null }[]).sort(
    (a, b) => {
      const rank = (d: string | null) => (d === "AQ" ? 0 : d === "TO" ? 1 : 2);
      const diff = rank(a.dept_code) - rank(b.dept_code);
      return diff !== 0 ? diff : a.full_name.localeCompare(b.full_name);
    },
  );

  const catalog: CatalogProductLite[] = (prodRes.data ?? [])
    .map((r) => toProduct(r as Record<string, unknown>))
    .filter((p) => isValidOn(p, today))
    .map((p) => ({ id: p.id, code: p.code, name: p.name, price: p.price }));

  const attachmentsBySurvey = groupAttachmentsByRecord(attRes.data);
  const canDeleteAny = me.app_role === "admin" || me.app_role === "ceo" || me.app_role === "head";

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 px-4 py-6 pb-16">
      {migrationMissing && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Modul Survei &amp; Lapangan belum aktif di database</p>
          <p className="mt-1 text-xs text-amber-900">
            Jalankan file migrasi{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">migrations/117_survei_lapangan.sql</code>{" "}
            di Supabase SQL Editor terlebih dahulu sebelum mencatat data survei.
          </p>
        </div>
      )}

      <SurveyBoard
        locations={locations}
        surveys={surveys}
        attachmentsBySurvey={attachmentsBySurvey}
        employees={employees}
        catalog={catalog}
        customers={custRes.data}
        projects={projRes.data}
        employeeId={me.id}
        canDeleteAny={canDeleteAny}
        today={today}
        initial={{
          q: str("q"),
          locationId: str("lokasi"),
          openNew: str("aksi") === "baru",
          tab: str("tab") === "kalkulator" ? "kalkulator" : "survei",
        }}
      />
    </main>
  );
}

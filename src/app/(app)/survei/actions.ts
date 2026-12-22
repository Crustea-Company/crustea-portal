"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import {
  precheckModuleAttachments,
  syncModuleAttachments,
  trashModuleAttachmentsForRecord,
} from "@/lib/module-attachments-server";
import { createClient } from "@/lib/supabase/server";
import {
  extractCoordsFromMapsUrl,
  isSurveyLocationStatus,
  isSurveyPurpose,
  isValidIndonesiaCoords,
  normalizeAquaBaseline,
  normalizeTechBaseline,
  type FieldSurveyInput,
  type SurveyLocationInput,
} from "@/lib/field-survey";

type SimpleResult = { ok: true } | { ok: false; message: string };
type SaveResult = { ok: true; id: string } | { ok: false; message: string };

function revalidateSurvei(surveyId?: string) {
  revalidatePath("/survei");
  if (surveyId) revalidatePath(`/survei/${surveyId}/lampiran`);
}

function friendlySurveyError(msg: string): string {
  if (
    (msg.includes("field_survey_locations") || msg.includes("field_surveys")) &&
    (msg.includes("does not exist") || msg.includes("schema cache") || msg.includes("42P01"))
  ) {
    return "Modul Survei & Lapangan belum aktif di database. Jalankan migrasi 117 di Supabase terlebih dahulu.";
  }
  if (msg.includes("module_attachments_module_check") || msg.includes("drive_uploads_module_check")) {
    return "Fitur unggah foto survei memerlukan migrasi 117. Jalankan migrasi 117 di Supabase terlebih dahulu.";
  }
  if (msg.includes("row-level")) {
    return "Anda tidak memiliki izin untuk melakukan aksi ini (hanya pembuat data, Head, CEO, atau Admin yang bisa menghapus).";
  }
  return msg;
}

function parseOptionalCoord(raw: string): number | null {
  const clean = raw.trim().replace(",", ".");
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? Number(n.toFixed(6)) : NaN;
}

// ---------- 1. Profil Lokasi / Tambak ----------

export async function saveSurveyLocation(
  input: SurveyLocationInput,
  id: string | null,
): Promise<SaveResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const name = input.name.trim();
  if (!name) return { ok: false, message: "Nama tambak atau lokasi wajib diisi." };
  if (name.length > 200) return { ok: false, message: "Nama lokasi maksimal 200 karakter." };

  const province = input.province.trim();
  if (!province) return { ok: false, message: "Provinsi wajib dipilih." };

  if (!isSurveyLocationStatus(input.status)) {
    return { ok: false, message: "Status lokasi tidak valid." };
  }

  const mapsUrl = input.maps_url.trim() || null;
  if (mapsUrl && !/^https?:\/\/\S+$/i.test(mapsUrl)) {
    return { ok: false, message: "Link Google Maps harus diawali http:// atau https://" };
  }

  let lat = parseOptionalCoord(input.latitude);
  let lng = parseOptionalCoord(input.longitude);
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return { ok: false, message: "Koordinat lintang/bujur harus berupa angka valid." };
  }

  // Jika koordinat belum diisi manual tetapi ada link Google Maps, coba ekstrak otomatis.
  if (lat === null && lng === null && mapsUrl) {
    const extracted = extractCoordsFromMapsUrl(mapsUrl);
    if (extracted) {
      lat = extracted.lat;
      lng = extracted.lng;
    }
  }

  if ((lat !== null) !== (lng !== null)) {
    return { ok: false, message: "Isi kedua koordinat (lintang dan bujur) atau kosongkan keduanya." };
  }
  if (lat !== null && lng !== null && !isValidIndonesiaCoords(lat, lng)) {
    return {
      ok: false,
      message: "Koordinat di luar wilayah Indonesia (lintang -11,5 s.d. 6,5; bujur 94,5 s.d. 141,5).",
    };
  }

  const payload = {
    name,
    owner_name: input.owner_name.trim().slice(0, 160) || null,
    owner_phone: input.owner_phone.trim().slice(0, 40) || null,
    province,
    regency: input.regency.trim().slice(0, 120) || null,
    district_village: input.district_village.trim().slice(0, 160) || null,
    address: input.address.trim().slice(0, 500) || null,
    latitude: lat,
    longitude: lng,
    maps_url: mapsUrl,
    status: input.status,
    primary_commodity: input.primary_commodity.trim().slice(0, 80) || null,
    customer_id: input.customer_id?.trim() || null,
    project_id: input.project_id?.trim() || null,
    notes: input.notes.trim().slice(0, 3000) || null,
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("field_survey_locations").update(payload).eq("id", id).select("id")
    : await supabase.from("field_survey_locations").insert({ ...payload, created_by: me.id }).select("id");

  if (error) return { ok: false, message: friendlySurveyError(error.message) };
  const savedId = (data?.[0]?.id as string | undefined) ?? id;
  if (!savedId) return { ok: false, message: "Data lokasi gagal disimpan." };

  revalidateSurvei();
  return { ok: true, id: savedId };
}

export async function deleteSurveyLocation(id: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { data: visits } = await supabase
    .from("field_surveys")
    .select("id")
    .eq("location_id", id);

  const { error } = await supabase.from("field_survey_locations").delete().eq("id", id);
  if (error) return { ok: false, message: friendlySurveyError(error.message) };

  for (const v of visits ?? []) {
    await trashModuleAttachmentsForRecord("field_survey", v.id as string);
  }

  revalidateSurvei();
  return { ok: true };
}

// ---------- 2. Riwayat Kunjungan & Catatan Baseline ----------

export async function saveFieldSurvey(
  input: FieldSurveyInput,
  id: string | null,
  attachments: ModuleAttachmentInput[] = [],
  newLocation?: SurveyLocationInput | null,
): Promise<SaveResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const surveyDate = input.survey_date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(surveyDate)) {
    return { ok: false, message: "Tanggal survei wajib diisi dengan format yang benar." };
  }
  if (!isSurveyPurpose(input.purpose)) {
    return { ok: false, message: "Tujuan kunjungan tidak valid." };
  }

  if (attachments.length > 0) {
    const pre = await precheckModuleAttachments(attachments, me.id);
    if (!pre.ok) return pre;
  }

  let locationId = input.location_id.trim();
  if (!locationId && newLocation) {
    const locRes = await saveSurveyLocation(newLocation, null);
    if (!locRes.ok) return locRes;
    locationId = locRes.id;
  }
  if (!locationId) {
    return { ok: false, message: "Pilih lokasi yang sudah ada atau isi data lokasi baru terlebih dahulu." };
  }

  const aqua = normalizeAquaBaseline(input.aqua_baseline);
  const tech = normalizeTechBaseline(input.tech_baseline);

  const payload = {
    location_id: locationId,
    survey_date: surveyDate,
    surveyor_id: input.surveyor_id.trim() || me.id,
    surveyor_names: input.surveyor_names.trim().slice(0, 200) || null,
    purpose: input.purpose,
    summary: input.summary.trim().slice(0, 2000) || null,
    follow_up_action: input.follow_up_action.trim().slice(0, 1000) || null,
    aqua_baseline: aqua,
    tech_baseline: tech,
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from("field_surveys").update(payload).eq("id", id).select("id")
    : await supabase.from("field_surveys").insert({ ...payload, created_by: me.id }).select("id");

  if (error) return { ok: false, message: friendlySurveyError(error.message) };
  const savedId = (data?.[0]?.id as string | undefined) ?? id;
  if (!savedId) return { ok: false, message: "Catatan survei gagal disimpan." };

  if (id || attachments.length > 0) {
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "field_survey",
      recordId: savedId,
      purpose: "photo",
      list: attachments,
      replace: true,
      folderTitle: `Survei ${surveyDate}`,
    });
    if (!syncRes.ok) {
      revalidateSurvei(savedId);
      return {
        ok: false,
        message: `Catatan survei tersimpan, namun lampiran gagal disimpan: ${friendlySurveyError(syncRes.message)}`,
      };
    }
  }

  // Perbarui timestamp lokasi induk (dan isi komoditas utama jika sebelumnya kosong).
  const locUpdate: Record<string, unknown> = {
    updated_by: me.id,
    updated_at: new Date().toISOString(),
  };
  if (aqua.commodity) {
    const { data: locRow } = await supabase
      .from("field_survey_locations")
      .select("primary_commodity")
      .eq("id", locationId)
      .maybeSingle();
    if (locRow && !locRow.primary_commodity) {
      locUpdate.primary_commodity = aqua.commodity;
    }
  }
  await supabase.from("field_survey_locations").update(locUpdate).eq("id", locationId);

  revalidateSurvei(savedId);
  return { ok: true, id: savedId };
}

export async function deleteFieldSurvey(id: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { error } = await supabase.from("field_surveys").delete().eq("id", id);
  if (error) return { ok: false, message: friendlySurveyError(error.message) };

  await trashModuleAttachmentsForRecord("field_survey", id);
  revalidateSurvei(id);
  return { ok: true };
}

// ---------- 3. Simpan Hasil Kalkulator Budidaya & PLTS ke Kunjungan ----------

export async function saveSurveyCalcResult(
  surveyId: string,
  calcResult: Record<string, unknown>,
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!surveyId.trim()) return { ok: false, message: "Kunjungan survei belum dipilih." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("field_surveys")
    .update({
      calc_result: calcResult,
      updated_by: me.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", surveyId);

  if (error) return { ok: false, message: friendlySurveyError(error.message) };
  revalidateSurvei(surveyId);
  return { ok: true };
}

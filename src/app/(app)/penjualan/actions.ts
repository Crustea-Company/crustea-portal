"use server";

import { revalidatePath } from "next/cache";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayJakarta } from "@/lib/format";
import { quarterOf } from "@/lib/kpi";
import { canReviewRequests } from "@/lib/requests";
import { trashDriveUploadsByIds } from "@/lib/drive-attachments";
import type { ModuleAttachmentInput } from "@/lib/module-attachments";
import { precheckModuleAttachments, syncModuleAttachments } from "@/lib/module-attachments-server";
import { LEAD_COLUMNS, LEAD_SOURCES, MAX_LEAD_ITEMS, isLeadLocked, toLead, type Lead, type LeadInput, type LeadStage } from "@/lib/sales";
import {
  buildLeadDriveSublabel,
  canDeleteSalesDoc,
  canUploadSalesDoc,
  isSalesDocGroupKey,
  salesDocGroupForStage,
  type SalesDocGroupKey,
} from "@/lib/sales-docs";
import {
  hasPondSpecs,
  isDataConsentStatus,
  isOrderChannel,
  normalizeOnboardingChecks,
  normalizePondSpecs,
  type BenefitStatus,
  type OnboardingChecks,
  type OnboardingKey,
} from "@/lib/sales-order";
import {
  canRecordSalesPayment,
  canSettleLead,
  formatLeadPaymentDescription,
} from "@/lib/sales-payments";
import { rowValues, sameValue, type ApplyResult, type RowValues } from "@/lib/bulk-sheet";
import { LH, leadInputFromValues, leadSheetDef, type LeadSheetCtx, type LeadSheetOp } from "@/lib/bulk-leads";
import { isIsoDate } from "@/lib/travel";

type Result = { ok: true; id: string } | { ok: false; message: string };
type SimpleResult = { ok: true } | { ok: false; message: string };

function revalidateLead(id?: string) {
  revalidatePath("/penjualan");
  revalidatePath("/stok");
  revalidatePath("/kpi/target");
  revalidatePath("/kpi");
  revalidatePath("/");
  if (id) {
    revalidatePath(`/penjualan/${id}`);
    revalidatePath(`/penjualan/${id}/lampiran`);
  }
}

function friendlySalesDocError(msg: string): string {
  if (msg.includes("module_attachments_module_check") || msg.includes("drive_uploads_module_check")) {
    return "Fitur dokumen pipeline penjualan memerlukan migrasi database 113. Jalankan migrasi 113 di Supabase terlebih dahulu.";
  }
  return msg;
}

// Simpan lead baru (id = null) atau ubah data lead. Tahap tidak diubah di sini.
export async function saveLead(input: LeadInput, id: string | null): Promise<Result> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const baseRow = {
    lead_date: input.lead_date,
    source: input.source,
    referral_code: input.referral_code.trim().toUpperCase() || null,
    customer: input.customer.trim(),
    contact: input.contact.trim() || null,
    location: input.location.trim() || null,
    // Database menghitung ringkasan (produk pertama, total unit, total nilai) dari baris produk.
    items: input.items.map((it) => ({ product_code: it.product_code || null, units: it.units, value: it.value })),
    sales_id: input.sales_id || me.id,
    notes: input.notes.trim() || null,
  };
  if (!(baseRow.source in LEAD_SOURCES)) return { ok: false, message: "Pilih sumber lead." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseRow.lead_date)) return { ok: false, message: "Tanggal lead masuk belum diisi." };
  if (baseRow.lead_date > todayJakarta()) return { ok: false, message: "Tanggal lead masuk tidak boleh di masa depan." };
  if (!baseRow.customer) return { ok: false, message: "Nama customer belum diisi." };
  if (baseRow.source === "referral" && !baseRow.referral_code) return { ok: false, message: "Lead dari referral wajib diisi kode referralnya." };
  if (baseRow.items.length === 0) return { ok: false, message: "Isi minimal satu produk." };
  if (baseRow.items.length > MAX_LEAD_ITEMS) return { ok: false, message: `Maksimal ${MAX_LEAD_ITEMS} produk per lead.` };
  for (const [i, it] of baseRow.items.entries()) {
    if (!Number.isSafeInteger(it.units) || it.units < 1) return { ok: false, message: `Produk ${i + 1}: jumlah unit minimal 1.` };
    if (!Number.isSafeInteger(it.value) || it.value < 0) return { ok: false, message: `Produk ${i + 1}: nilai tidak valid.` };
  }

  // Field tambahan Paket A (migrasi 110). Hanya disertakan bila dikirim form (impor Excel lama tidak mengirimnya).
  const hasExtraPayload =
    input.order_channel !== undefined ||
    input.project_id !== undefined ||
    input.pond_specs !== undefined ||
    input.data_consent_status !== undefined;

  const extraRow: Record<string, unknown> = {};
  if (hasExtraPayload) {
    const channel = isOrderChannel(input.order_channel) ? input.order_channel : "direct";
    const consentStatus = isDataConsentStatus(input.data_consent_status) ? input.data_consent_status : "pending";
    const consentAt = input.data_consent_at?.trim() || null;
    if (consentAt && !/^\d{4}-\d{2}-\d{2}$/.test(consentAt)) {
      return { ok: false, message: "Tanggal persetujuan data tidak valid." };
    }
    extraRow.order_channel = channel;
    extraRow.project_id = input.project_id?.trim() || null;
    extraRow.pond_specs = normalizePondSpecs(input.pond_specs);
    extraRow.data_consent_status = consentStatus;
    extraRow.data_consent_at = consentStatus === "pending" ? null : consentAt;
    extraRow.data_consent_note = input.data_consent_note?.trim() || null;
  }

  const row = { ...baseRow, ...extraRow };
  const supabase = await createClient();

  const runWrite = async (payload: Record<string, unknown>) =>
    id
      ? await supabase.from("sales_leads").update(payload).eq("id", id).select("id")
      : await supabase.from("sales_leads").insert(payload).select("id");

  let { data, error } = await runWrite(row);

  // Bila migrasi 110 belum dijalankan dan pengguna tidak mengisi data baru apa pun, fallback simpan kolom dasar saja.
  if (error && error.code === "42703" && hasExtraPayload) {
    const usedNewData =
      extraRow.order_channel !== "direct" ||
      extraRow.project_id !== null ||
      hasPondSpecs(extraRow.pond_specs as Record<string, string>) ||
      extraRow.data_consent_status !== "pending";
    if (usedNewData) {
      return {
        ok: false,
        message: "Kolom Jalur Order / Data Teknis / UU PDP belum tersedia di database. Jalankan migrasi 110 di Supabase terlebih dahulu.",
      };
    }
    const retry = await runWrite(baseRow);
    data = retry.data;
    error = retry.error;
  }

  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };
  if (!data?.length) return { ok: false, message: id ? "Anda tidak boleh mengubah lead ini." : "Gagal menyimpan lead." };
  const savedId = (id ?? data[0].id) as string;
  revalidateLead(savedId);
  return { ok: true, id: savedId };
}

// Catat / batalkan progres cek Onboarding H+1, H+7, H+30, atau Akhir Siklus (RPC update_lead_onboarding, migrasi 110).
export async function saveLeadOnboarding(
  leadId: string,
  key: OnboardingKey,
  done: boolean,
  note: string,
  benefitStatus: BenefitStatus | "" = "",
): Promise<{ ok: true; checks: OnboardingChecks } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_lead_onboarding", {
    p_id: leadId,
    p_key: key,
    p_done: done,
    p_note: note.trim() || null,
    p_benefit_status: benefitStatus || null,
  });
  if (error) {
    if (error.code === "42883") {
      return {
        ok: false,
        message: "Fitur cek Onboarding belum aktif di database. Jalankan migrasi 110 di Supabase terlebih dahulu.",
      };
    }
    return { ok: false, message: error.message };
  }
  revalidateLead(leadId);
  return { ok: true, checks: normalizeOnboardingChecks(data) };
}

export async function changeLeadStage(
  id: string,
  to: LeadStage,
  note: string,
  data: Record<string, unknown> | null,
  attachments: ModuleAttachmentInput[] = [],
  docGroup?: SalesDocGroupKey,
): Promise<{ ok: true; docWarning?: string } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const supabase = await createClient();

  let leadMeta: { number: string | null; customer: string; sales_id: string } | null = null;
  if (attachments.length > 0) {
    const [pre, leadRes] = await Promise.all([
      precheckModuleAttachments(attachments, me.id),
      supabase.from("sales_leads").select("number, customer, sales_id").eq("id", id).maybeSingle(),
    ]);
    if (!pre.ok) return pre;
    if (!leadRes.data) return { ok: false, message: "Lead tidak ditemukan." };
    leadMeta = leadRes.data as { number: string | null; customer: string; sales_id: string };
    if (!canUploadSalesDoc(me, leadMeta)) {
      return { ok: false, message: "Anda tidak berhak menambahkan dokumen pada penjualan ini." };
    }
  }

  const { error } = await supabase.rpc("change_lead_stage", {
    p_id: id,
    p_to: to,
    p_note: note.trim() || null,
    p_data: data,
  });
  if (error) return { ok: false, message: error.message };

  let docWarning: string | undefined;
  if (attachments.length > 0 && leadMeta) {
    const targetGroup: SalesDocGroupKey = docGroup && isSalesDocGroupKey(docGroup) ? docGroup : salesDocGroupForStage(to);
    const sublabel = buildLeadDriveSublabel(leadMeta.number, leadMeta.customer);
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "sales_lead",
      recordId: id,
      purpose: targetGroup,
      list: attachments,
      replace: false,
      sublabel,
      folderTitle: sublabel,
    });
    if (!syncRes.ok) {
      docWarning = `Tahap berhasil diperbarui, namun lampiran gagal disimpan: ${friendlySalesDocError(syncRes.message)}`;
    }
  }

  revalidateLead(id);
  return docWarning ? { ok: true, docWarning } : { ok: true };
}

// Tambah dokumen/link ke salah satu tahap pipeline penjualan (bisa kapan saja, termasuk menyusul).
export async function addSalesLeadDocuments(
  leadId: string,
  group: SalesDocGroupKey,
  items: ModuleAttachmentInput[],
): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!isSalesDocGroupKey(group)) return { ok: false, message: "Kelompok dokumen tahap tidak valid." };
  if (items.length === 0) return { ok: false, message: "Unggah file atau tambahkan minimal satu link terlebih dahulu." };

  const supabase = await createClient();
  const [pre, leadRes] = await Promise.all([
    precheckModuleAttachments(items, me.id),
    supabase.from("sales_leads").select("id, number, customer, sales_id").eq("id", leadId).maybeSingle(),
  ]);
  if (!pre.ok) return pre;
  if (leadRes.error || !leadRes.data) return { ok: false, message: "Lead penjualan tidak ditemukan." };

  const lead = leadRes.data as { id: string; number: string | null; customer: string; sales_id: string };
  if (!canUploadSalesDoc(me, lead)) {
    return {
      ok: false,
      message:
        "Hanya Order Owner, tim BDS/CMO, Finance, TechOps, Corporate Affairs, Admin, atau CEO yang boleh menambahkan dokumen penjualan ini.",
    };
  }

  const sublabel = buildLeadDriveSublabel(lead.number, lead.customer);
  const res = await syncModuleAttachments(supabase, {
    employeeId: me.id,
    module: "sales_lead",
    recordId: leadId,
    purpose: group,
    list: items,
    replace: false,
    sublabel,
    folderTitle: sublabel,
  });
  if (!res.ok) return { ok: false, message: friendlySalesDocError(res.message) };

  revalidateLead(leadId);
  return { ok: true };
}

// Hapus satu dokumen/link pada pipeline penjualan (pengunggah sendiri, CMO / Head BDS, Admin, atau CEO).
export async function deleteSalesLeadDocument(leadId: string, attachmentId: string): Promise<SimpleResult> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };

  const supabase = await createClient();
  const { data: row, error: readErr } = await supabase
    .from("module_attachments")
    .select("id, kind, drive_upload_id, uploaded_by")
    .eq("id", attachmentId)
    .eq("module", "sales_lead")
    .eq("record_id", leadId)
    .maybeSingle();

  if (readErr) return { ok: false, message: readErr.message };
  if (!row) return { ok: false, message: "Dokumen tidak ditemukan atau sudah dihapus." };

  if (!canDeleteSalesDoc(me, row.uploaded_by as string | null)) {
    return {
      ok: false,
      message: "Hanya pengunggah dokumen ini, CMO (Head BDS), CEO, atau Admin yang berhak menghapusnya.",
    };
  }

  const { error: delErr } = await supabase
    .from("module_attachments")
    .delete()
    .eq("id", attachmentId)
    .eq("module", "sales_lead")
    .eq("record_id", leadId);

  if (delErr) {
    return {
      ok: false,
      message: delErr.message.includes("row-level")
        ? "Anda tidak berhak menghapus dokumen ini."
        : delErr.message,
    };
  }

  if (row.kind === "gdrive" && row.drive_upload_id) {
    await trashDriveUploadsByIds([row.drive_upload_id as string]);
  }

  revalidateLead(leadId);
  return { ok: true };
}

export async function addLeadNote(id: string, note: string, complaint: boolean): Promise<SimpleResult> {
  if (!note.trim()) return { ok: false, message: "Catatan kosong." };
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_lead_note", { p_id: id, p_note: note.trim(), p_complaint: complaint });
  if (error) return { ok: false, message: error.message };

  if (note.includes("@")) {
    const [{ loadActiveMentionPeople, dispatchCommentMentions }, leadRes] = await Promise.all([
      import("@/lib/mentions-server"),
      supabase.from("sales_leads").select("number, customer").eq("id", id).maybeSingle(),
    ]);
    const people = await loadActiveMentionPeople(supabase);
    const ld = leadRes.data as { number: string | null; customer: string } | null;
    await dispatchCommentMentions(supabase, {
      text: note.trim(),
      allowedPeople: people,
      actorId: me.id,
      module: "penjualan",
      recordTitle: ld ? `${ld.number ? `${ld.number} · ` : ""}${ld.customer}` : "Lead penjualan",
      link: `/penjualan/${id}`,
      isPrivate: false,
    });
  }

  revalidateLead(id);
  return { ok: true };
}

// ---------- Progres pembayaran (DP / termin / pelunasan) -> otomatis masuk KPI Target Kuartal ----------

export type LeadPaymentDraft = {
  id: string | null; // null = termin baru; string = ubah baris revenues milik lead ini
  label: string;
  amount: number;
  status: "paid" | "unpaid";
  revenue_date: string;
};

type SalesTargetSourceRow = {
  alloc_label: string;
  quarter_targets: { year: number; quarter: number } | { year: number; quarter: number }[] | null;
};

async function loadSalesAllocationResolver(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase
    .from("target_sources")
    .select("alloc_label, quarter_targets!inner(year, quarter)")
    .eq("from_sales", true);
  const rows = ((data ?? []) as unknown as SalesTargetSourceRow[])
    .map((r) => {
      const qt = Array.isArray(r.quarter_targets) ? r.quarter_targets[0] : r.quarter_targets;
      return qt ? { year: qt.year, quarter: qt.quarter, alloc_label: r.alloc_label } : null;
    })
    .filter((x): x is { year: number; quarter: number; alloc_label: string } => x !== null)
    .sort((a, b) => b.year - a.year || b.quarter - a.quarter);

  const byKey = new Map(rows.map((r) => [`${r.year}-Q${r.quarter}`, r.alloc_label]));
  const latest = rows[0]?.alloc_label ?? "Penjualan Teknologi";

  return (isoDate: string): string => {
    const q = quarterOf(isoDate);
    return byKey.get(`${q.year}-Q${q.quarter}`) ?? latest;
  };
}

const deniedMsg = (msg: string) => (msg.includes("row-level") ? "Anda tidak berhak mencatat pembayaran/pendapatan." : msg);

// Simpan daftar pembayaran DP/termin lead ke tabel `revenues` + `revenue_leads` (langsung sinkron KPI).
// Jika `markPaidOn` diisi (oleh F&A/Admin pada tahap Closing), sekaligus menandai lead Lunas dan otomatis
// mencatat sisa pelunasan ke KPI bila sebelumnya sudah ada DP agar realisasi KPI tidak kurang.
export async function saveLeadPayments(
  leadId: string,
  items: LeadPaymentDraft[],
  markPaidOn: string | null = null,
): Promise<{ ok: true; autoSettledAmount: number } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canRecordSalesPayment(me)) {
    return { ok: false, message: "Hanya tim F&A, Admin, atau CEO yang boleh mencatat DP/pembayaran penjualan." };
  }
  if (items.length > 30) {
    return { ok: false, message: "Maksimal 30 baris termin pembayaran per penjualan." };
  }
  const today = todayJakarta();
  if (markPaidOn !== null) {
    if (!canReviewRequests(me)) {
      return { ok: false, message: "Hanya tim F&A atau Admin yang boleh menandai tahap penjualan menjadi Lunas." };
    }
    if (!isIsoDate(markPaidOn) || markPaidOn > today) {
      return { ok: false, message: "Tanggal pelunasan tidak valid atau di masa depan." };
    }
  }

  for (const [i, it] of items.entries()) {
    const label = it.label.trim();
    if (!label) return { ok: false, message: `Termin #${i + 1}: keterangan tidak boleh kosong.` };
    if (label.length > 200) return { ok: false, message: `Termin #${i + 1}: keterangan maksimal 200 karakter.` };
    if (!Number.isSafeInteger(it.amount) || it.amount <= 0) {
      return { ok: false, message: `Termin #${i + 1}: nominal harus lebih dari Rp0.` };
    }
    if (it.status !== "paid" && it.status !== "unpaid") {
      return { ok: false, message: `Termin #${i + 1}: status pembayaran tidak valid.` };
    }
    if (!isIsoDate(it.revenue_date)) {
      return { ok: false, message: `Termin #${i + 1}: tanggal belum diisi.` };
    }
    if (it.status === "paid" && it.revenue_date > today) {
      return { ok: false, message: `Termin #${i + 1}: tanggal uang masuk tidak boleh di masa depan.` };
    }
  }

  const supabase = await createClient();
  const [leadRes, linksRes, resolveAlloc] = await Promise.all([
    supabase.from("sales_leads").select("id, number, customer, stage, value, paid_on").eq("id", leadId).maybeSingle(),
    supabase
      .from("revenue_leads")
      .select("revenue_id, revenue:revenues(id, amount, status, project_tx_id)")
      .eq("lead_id", leadId),
    loadSalesAllocationResolver(supabase),
  ]);

  if (leadRes.error || !leadRes.data) {
    return { ok: false, message: leadRes.error?.message ?? "Lead tidak ditemukan." };
  }
  const lead = leadRes.data as {
    id: string;
    number: string;
    customer: string;
    stage: LeadStage;
    value: number;
    paid_on: string | null;
  };
  if (lead.stage === "lost") {
    return { ok: false, message: "Lead berstatus Gagal tidak bisa dicatat pembayarannya." };
  }

  type ExistingLink = {
    revenue_id: string;
    revenue: { id: string; amount: number; status: "paid" | "unpaid"; project_tx_id: string | null } | null;
  };
  const existingLinks = (linksRes.data ?? []) as unknown as ExistingLink[];
  const existingRevIds = existingLinks.map((x) => x.revenue_id);

  // Deteksi pembayaran gabungan (1 baris revenues tertaut ke >1 lead) agar tidak terubah/terhapus dari sini.
  const sharedIds = new Set<string>();
  if (existingRevIds.length > 0) {
    const { data: multi } = await supabase.from("revenue_leads").select("revenue_id").in("revenue_id", existingRevIds);
    const counts = new Map<string, number>();
    for (const r of (multi ?? []) as { revenue_id: string }[]) {
      counts.set(r.revenue_id, (counts.get(r.revenue_id) ?? 0) + 1);
    }
    for (const [revId, c] of counts) if (c > 1) sharedIds.add(revId);
  }

  const lockedIds = new Set<string>();
  let lockedPaidAmount = 0;
  let hasLockedPaid = false;
  for (const row of existingLinks) {
    if (!row.revenue) continue;
    const isLocked = sharedIds.has(row.revenue_id) || Boolean(row.revenue.project_tx_id);
    if (isLocked) {
      lockedIds.add(row.revenue_id);
      if (row.revenue.status === "paid") {
        hasLockedPaid = true;
        lockedPaidAmount += Number(row.revenue.amount) || 0;
      }
    }
  }

  const editableExistingIds = new Set(existingRevIds.filter((id) => !lockedIds.has(id)));
  const incomingIds = new Set(items.flatMap((it) => (it.id ? [it.id] : [])));

  // 1. Hapus baris yang dihapus pengguna (hanya yang milik lead ini & tidak terkunci).
  const toDelete = [...editableExistingIds].filter((id) => !incomingIds.has(id));
  if (toDelete.length > 0) {
    const { error } = await supabase.from("revenues").delete().in("id", toDelete);
    if (error) return { ok: false, message: `Gagal menghapus termin lama: ${deniedMsg(error.message)}` };
  }

  // 2. Perbarui baris lama & tambah baris baru.
  let editablePaidAmount = 0;
  let hasEditablePaid = false;

  for (const it of items) {
    const desc = formatLeadPaymentDescription(lead.customer, lead.number, it.label);
    const alloc = resolveAlloc(it.revenue_date);
    if (it.id && editableExistingIds.has(it.id)) {
      const { error } = await supabase
        .from("revenues")
        .update({
          revenue_date: it.revenue_date,
          amount: it.amount,
          status: it.status,
          allocation: alloc,
          description: desc,
        })
        .eq("id", it.id);
      if (error) return { ok: false, message: `Gagal memperbarui termin: ${deniedMsg(error.message)}` };
    } else if (!it.id) {
      const { data: inserted, error: insErr } = await supabase
        .from("revenues")
        .insert({
          revenue_date: it.revenue_date,
          amount: it.amount,
          status: it.status,
          allocation: alloc,
          description: desc,
        })
        .select("id")
        .single();
      if (insErr || !inserted) {
        return { ok: false, message: `Gagal menyimpan pembayaran: ${deniedMsg(insErr?.message ?? "tidak diketahui")}` };
      }
      const { error: linkErr } = await supabase
        .from("revenue_leads")
        .insert({ revenue_id: inserted.id as string, lead_id: leadId });
      if (linkErr) {
        // Bersihkan baris pendapatan yatim bila tautan gagal.
        await supabase.from("revenues").delete().eq("id", inserted.id as string);
        return { ok: false, message: `Gagal menautkan pembayaran ke penjualan: ${deniedMsg(linkErr.message)}` };
      }
    }
    if (it.status === "paid") {
      hasEditablePaid = true;
      editablePaidAmount += it.amount;
    }
  }

  // 3. Jika diminta sekaligus menandai Lunas: pastikan sisa pelunasan juga tercatat di KPI jika sebelumnya sudah ada DP!
  let autoSettledAmount = 0;
  if (markPaidOn) {
    const hasAnyPaid = hasLockedPaid || hasEditablePaid;
    const totalPaidSoFar = lockedPaidAmount + editablePaidAmount;
    const remaining = Math.max(0, Number(lead.value) - totalPaidSoFar);

    if (hasAnyPaid && remaining > 0) {
      const { data: inserted, error: insErr } = await supabase
        .from("revenues")
        .insert({
          revenue_date: markPaidOn,
          amount: remaining,
          status: "paid",
          allocation: resolveAlloc(markPaidOn),
          description: formatLeadPaymentDescription(lead.customer, lead.number, "Pelunasan"),
        })
        .select("id")
        .single();
      if (insErr || !inserted) {
        return { ok: false, message: `Gagal mencatat sisa pelunasan: ${deniedMsg(insErr?.message ?? "tidak diketahui")}` };
      }
      const { error: linkErr } = await supabase
        .from("revenue_leads")
        .insert({ revenue_id: inserted.id as string, lead_id: leadId });
      if (linkErr) {
        await supabase.from("revenues").delete().eq("id", inserted.id as string);
        return { ok: false, message: `Gagal menautkan sisa pelunasan: ${deniedMsg(linkErr.message)}` };
      }
      autoSettledAmount = remaining;
    }

    if (canSettleLead(lead)) {
      const note = autoSettledAmount > 0 ? "Pelunasan sisa otomatis dicatat ke pendapatan KPI." : null;
      const { error: stageErr } = await supabase.rpc("change_lead_stage", {
        p_id: leadId,
        p_to: "paid",
        p_note: note,
        p_data: { paid_on: markPaidOn },
      });
      if (stageErr) return { ok: false, message: stageErr.message };
    }
  }

  revalidateLead(leadId);
  return { ok: true, autoSettledAmount };
}

// Tandai lead tahap Closing menjadi Lunas dengan aman: bila sebelumnya sudah ada DP di `revenues`,
// sisa nilai deal otomatis dicatat sebagai baris Pelunasan agar total yang masuk KPI tetap 100%.
export async function markLeadPaidWithSync(
  leadId: string,
  paidOn: string,
  note = "",
  attachments: ModuleAttachmentInput[] = [],
  docGroup: SalesDocGroupKey = "paid",
): Promise<{ ok: true; autoSettledAmount: number; docWarning?: string } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (!canReviewRequests(me)) {
    return { ok: false, message: "Hanya tim F&A atau Admin yang boleh menandai penjualan Lunas." };
  }
  const today = todayJakarta();
  if (!isIsoDate(paidOn) || paidOn > today) {
    return { ok: false, message: "Tanggal pelunasan tidak valid atau di masa depan." };
  }

  if (attachments.length > 0) {
    const pre = await precheckModuleAttachments(attachments, me.id);
    if (!pre.ok) return pre;
  }

  const supabase = await createClient();
  const [leadRes, linksRes, resolveAlloc] = await Promise.all([
    supabase.from("sales_leads").select("id, number, customer, stage, value, paid_on").eq("id", leadId).maybeSingle(),
    supabase.from("revenue_leads").select("revenue:revenues(amount, status)").eq("lead_id", leadId),
    loadSalesAllocationResolver(supabase),
  ]);
  if (leadRes.error || !leadRes.data) {
    return { ok: false, message: leadRes.error?.message ?? "Lead tidak ditemukan." };
  }
  const lead = leadRes.data as {
    id: string;
    number: string;
    customer: string;
    stage: LeadStage;
    value: number;
    paid_on: string | null;
  };
  if (!canSettleLead(lead)) {
    return { ok: false, message: "Penjualan ini sudah lunas atau belum masuk tahap Closing (Sales Order)." };
  }

  const paidRows = ((linksRes.data ?? []) as unknown as { revenue: { amount: number; status: string } | null }[])
    .map((x) => x.revenue)
    .filter((r): r is { amount: number; status: string } => Boolean(r && r.status === "paid"));

  let autoSettledAmount = 0;
  if (paidRows.length > 0) {
    const alreadyPaid = paidRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const remaining = Math.max(0, Number(lead.value) - alreadyPaid);
    if (remaining > 0) {
      const { data: inserted, error: insErr } = await supabase
        .from("revenues")
        .insert({
          revenue_date: paidOn,
          amount: remaining,
          status: "paid",
          allocation: resolveAlloc(paidOn),
          description: formatLeadPaymentDescription(lead.customer, lead.number, "Pelunasan"),
        })
        .select("id")
        .single();
      if (insErr || !inserted) {
        return { ok: false, message: `Gagal mencatat sisa pelunasan ke KPI: ${deniedMsg(insErr?.message ?? "error")}` };
      }
      const { error: linkErr } = await supabase
        .from("revenue_leads")
        .insert({ revenue_id: inserted.id as string, lead_id: leadId });
      if (linkErr) {
        await supabase.from("revenues").delete().eq("id", inserted.id as string);
        return { ok: false, message: `Gagal menautkan pelunasan: ${deniedMsg(linkErr.message)}` };
      }
      autoSettledAmount = remaining;
    }
  }

  const { error: stageErr } = await supabase.rpc("change_lead_stage", {
    p_id: leadId,
    p_to: "paid",
    p_note: note.trim() || (autoSettledAmount > 0 ? "Pelunasan sisa otomatis dicatat ke pendapatan KPI." : null),
    p_data: { paid_on: paidOn },
  });
  if (stageErr) return { ok: false, message: stageErr.message };

  let docWarning: string | undefined;
  if (attachments.length > 0) {
    const sublabel = buildLeadDriveSublabel(lead.number, lead.customer);
    const targetGroup: SalesDocGroupKey = isSalesDocGroupKey(docGroup) ? docGroup : "paid";
    const syncRes = await syncModuleAttachments(supabase, {
      employeeId: me.id,
      module: "sales_lead",
      recordId: leadId,
      purpose: targetGroup,
      list: attachments,
      replace: false,
      sublabel,
      folderTitle: sublabel,
    });
    if (!syncRes.ok) {
      docWarning = `Status Lunas berhasil disimpan, namun lampiran gagal disimpan: ${friendlySalesDocError(syncRes.message)}`;
    }
  }

  revalidateLead(leadId);
  return docWarning ? { ok: true, autoSettledAmount, docWarning } : { ok: true, autoSettledAmount };
}

// ---------- Impor Excel: lead penjualan (ekspor-ubah-impor massal) ----------
// Memakai saveLead yang sama dengan form (validasi lengkap; hak ubah dijaga database). Tahap & hapus tidak bisa lewat file.

export async function fetchLeadsForSheet(ids: string[]): Promise<{ ok: true; leads: Lead[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  const list = [...new Set(ids.filter(Boolean))];
  const supabase = await createClient();
  const leads: Lead[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const { data, error } = await supabase.from("sales_leads").select(LEAD_COLUMNS).in("id", list.slice(i, i + 100));
    if (error) return { ok: false, message: `Gagal memuat lead: ${error.message}` };
    leads.push(...(data as unknown as Record<string, unknown>[]).map(toLead));
  }
  return { ok: true, leads };
}

export async function applyLeadSheet(ops: LeadSheetOp[]): Promise<{ ok: true; results: ApplyResult[] } | { ok: false; message: string }> {
  const me = await getCurrentEmployee();
  if (!me) return { ok: false, message: "Sesi login berakhir. Silakan masuk lagi." };
  if (ops.length > 25) return { ok: false, message: "Terlalu banyak sekaligus (maks. 25 per kiriman)." };
  const supabase = await createClient();
  const [prods, emps] = await Promise.all([
    supabase.from("products").select("code, name, valid_from").order("valid_from"),
    supabase.from("employees").select("id, full_name").eq("is_active", true),
  ]);
  if (prods.error || emps.error) return { ok: false, message: `Gagal memuat data pendukung: ${(prods.error ?? emps.error)!.message}` };
  // Nama produk per kode = versi terbaru (sama dengan halaman Penjualan).
  const latest = new Map<string, string>();
  for (const p of (prods.data ?? []) as { code: string; name: string }[]) latest.set(p.code, p.name);
  const ctx: LeadSheetCtx = { products: [...latest].map(([code, name]) => ({ code, name })), employees: emps.data ?? [] };
  const def = leadSheetDef(ctx);
  const cur = await fetchLeadsForSheet(ops.filter((o) => o.id).map((o) => o.id));
  if (!cur.ok) return cur;
  const byId = new Map(cur.leads.map((l) => [l.id, l]));
  const kindOf = (col: string) => def.columns.find((c) => c.header === col)?.kind ?? "text";

  const results = await Promise.all(
    ops.map(async (op): Promise<ApplyResult> => {
      const res = (status: ApplyResult["status"], message: string): ApplyResult => ({ id: op.id, line: op.line, label: op.label, status, message });
      try {
        let v: RowValues;
        let keepItems: Lead["items"] | null = null;
        if (op.op === "add") {
          v = {};
          for (const c of def.columns) v[c.header] = c.kind === "bool" ? "Tidak" : "";
        } else {
          const lead = byId.get(op.id);
          if (!lead) return res("skipped", "Lead sudah tidak ada atau tidak bisa Anda lihat.");
          v = rowValues(def, lead);
          for (const ch of op.changes) {
            if (!sameValue(kindOf(ch.col), v[ch.col] ?? "", ch.from)) return res("skipped", `Bentrok: kolom ${ch.col} sudah berubah di aplikasi sejak pratinjau.`);
          }
          // Lead banyak produk / sudah closing: baris produk dibiarkan seperti di database.
          if (def.lockedColumns?.(v).includes(LH.product) || isLeadLocked(lead)) keepItems = lead.items;
        }
        for (const ch of op.changes) v[ch.col] = ch.to;
        if (op.op === "update" && !(v[LH.sales] ?? "").trim()) return res("failed", "PIC sales tidak boleh dikosongkan.");
        const parsed = leadInputFromValues(v, ctx, keepItems);
        if (!("input" in parsed)) return res("failed", parsed.problems.join(" "));
        const r = await saveLead(parsed.input, op.op === "add" ? null : op.id);
        if (!r.ok) return res(r.message.includes("tidak boleh mengubah") ? "skipped" : "failed", r.message);
        return res("ok", op.op === "add" ? "Ditambahkan." : "Diubah.");
      } catch (e) {
        return res("failed", e instanceof Error ? e.message : "Kesalahan tak terduga.");
      }
    }),
  );
  return { ok: true, results };
}

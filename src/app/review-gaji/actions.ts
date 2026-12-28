"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/service";
import { ADJUSTMENT_LABEL, type AdjustmentKind } from "@/lib/payroll";
import {
  PAYROLL_REVIEW_COOKIE,
  PAYROLL_REVIEW_COOKIE_OPTIONS,
  actorTraceLabel,
  resolvePayrollReviewActor,
  verifyPayrollCode,
} from "@/lib/payroll-review-auth";

const PERIOD_RE = /^\d{4}-\d{2}-01$/;

export type EnterState = { message: string } | null;
export type ReviewActionResult = { ok: boolean; message: string };

export async function enterReviewCode(_prev: EnterState, form: FormData): Promise<EnterState> {
  const code = String(form.get("code") ?? "").trim();
  const period = String(form.get("periode") ?? "").trim();
  if (!code) return { message: "Masukkan kode akses dari HR / Admin Crustea." };
  const res = await verifyPayrollCode(code, true);
  if (!res.ok) return { message: res.message };
  (await cookies()).set(PAYROLL_REVIEW_COOKIE, code, PAYROLL_REVIEW_COOKIE_OPTIONS);
  const qs = PERIOD_RE.test(period) ? `?periode=${period}` : "";
  redirect(`/review-gaji${qs}`);
}

export async function leaveReviewPage() {
  (await cookies()).delete({ name: PAYROLL_REVIEW_COOKIE, path: "/review-gaji" });
  redirect("/review-gaji");
}

async function requireEditableContext(periodMonth: string) {
  if (!PERIOD_RE.test(periodMonth)) {
    return { ok: false as const, message: "Periode tidak valid." };
  }
  const { actor } = await resolvePayrollReviewActor(false);
  if (!actor) {
    return { ok: false as const, message: "Sesi review tidak valid atau kode akses sudah dicabut. Muat ulang halaman." };
  }
  if (actor.kind === "code" && actor.accessMode === "read_only") {
    return { ok: false as const, message: "Kode akses ini hanya untuk melihat (mode hanya-baca)." };
  }
  const sb = createServiceClient();
  if (!sb) {
    return { ok: false as const, message: "Layanan server belum siap. Hubungi admin." };
  }
  // Pengaman: perubahan di halaman review CEO hanya aktif untuk periode yang slip gajinya belum diterbitkan
  // (otomatis juga memblokir periode hasil impor Excel karena slip impor selalu berstatus terbit).
  const { data: slips, error } = await sb
    .from("payroll_slips")
    .select("employee_id")
    .eq("period_month", periodMonth)
    .limit(1);
  if (error) {
    return { ok: false as const, message: `Gagal memeriksa status slip periode ini: ${error.message}` };
  }
  if ((slips ?? []).length > 0) {
    return {
      ok: false as const,
      message: "Slip gaji periode ini sudah diterbitkan, sehingga hanya bisa dilihat (tidak dapat diubah dari halaman review).",
    };
  }
  // Pastikan baris periode ada (locked_at tetap null bila belum ditutup) agar catatan/penyesuaian pada periode berjalan tersimpan.
  const { error: periodErr } = await sb
    .from("periods")
    .upsert({ period_month: periodMonth }, { onConflict: "period_month", ignoreDuplicates: true });
  if (periodErr) {
    return { ok: false as const, message: `Gagal menyiapkan periode: ${periodErr.message}` };
  }
  return { ok: true as const, sb, actor };
}

export async function saveCeoPayrollNote(input: {
  employeeId: string;
  periodMonth: string;
  note: string;
}): Promise<ReviewActionResult> {
  const ctx = await requireEditableContext(input.periodMonth);
  if (!ctx.ok) return { ok: false, message: ctx.message };

  const ceoNote = input.note.trim().slice(0, 2000) || null;
  const { error } = await ctx.sb.from("payroll_review_notes").upsert(
    {
      period_month: input.periodMonth,
      employee_id: input.employeeId,
      ceo_note: ceoNote,
      ceo_updated_by: ctx.actor.kind === "employee" ? ctx.actor.employeeId : null,
      ceo_updated_label: actorTraceLabel(ctx.actor),
      ceo_updated_at: new Date().toISOString(),
    },
    { onConflict: "period_month,employee_id" },
  );
  if (error) return { ok: false, message: `Gagal menyimpan catatan CEO: ${error.message}` };

  revalidatePath("/review-gaji");
  revalidatePath("/admin");
  return { ok: true, message: ceoNote ? "Catatan CEO disimpan." : "Catatan CEO dikosongkan." };
}

export async function saveCeoPeriodSummary(input: {
  periodMonth: string;
  summary: string;
}): Promise<ReviewActionResult> {
  const ctx = await requireEditableContext(input.periodMonth);
  if (!ctx.ok) return { ok: false, message: ctx.message };

  const ceoSummary = input.summary.trim().slice(0, 3000) || null;
  const { error } = await ctx.sb.from("payroll_period_reviews").upsert(
    {
      period_month: input.periodMonth,
      ceo_summary: ceoSummary,
      ceo_updated_by: ctx.actor.kind === "employee" ? ctx.actor.employeeId : null,
      ceo_updated_label: actorTraceLabel(ctx.actor),
      ceo_updated_at: new Date().toISOString(),
    },
    { onConflict: "period_month" },
  );
  if (error) return { ok: false, message: `Gagal menyimpan catatan umum CEO: ${error.message}` };

  revalidatePath("/review-gaji");
  revalidatePath("/admin");
  return { ok: true, message: ceoSummary ? "Catatan umum CEO disimpan." : "Catatan umum CEO dikosongkan." };
}

export async function addCeoPayrollAdjustment(input: {
  employeeId: string;
  periodMonth: string;
  kind: AdjustmentKind;
  label: string;
  amount: number;
  note: string;
}): Promise<ReviewActionResult> {
  const ctx = await requireEditableContext(input.periodMonth);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (input.kind !== "deduction" && input.kind !== "addition") {
    return { ok: false, message: "Jenis tidak valid." };
  }
  const label = input.label.trim();
  if (!label || label.length > 80) {
    return { ok: false, message: "Nama potongan/tambahan wajib diisi (maks. 80 huruf)." };
  }
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    return { ok: false, message: "Jumlah harus lebih dari 0." };
  }
  const note = input.note.trim().slice(0, 300) || null;

  const { error } = await ctx.sb.from("payroll_adjustments").insert({
    employee_id: input.employeeId,
    period_month: input.periodMonth,
    kind: input.kind,
    label,
    amount: input.amount,
    note,
    created_by: ctx.actor.kind === "employee" ? ctx.actor.employeeId : null,
    created_by_label: actorTraceLabel(ctx.actor),
  });
  if (error) return { ok: false, message: `Gagal menyimpan: ${error.message}` };

  revalidatePath("/review-gaji");
  revalidatePath("/admin");
  return { ok: true, message: `${ADJUSTMENT_LABEL[input.kind]} disimpan.` };
}

export async function deleteCeoPayrollAdjustment(input: {
  id: number;
  periodMonth: string;
}): Promise<ReviewActionResult> {
  const ctx = await requireEditableContext(input.periodMonth);
  if (!ctx.ok) return { ok: false, message: ctx.message };

  const { error } = await ctx.sb
    .from("payroll_adjustments")
    .delete()
    .eq("id", input.id)
    .eq("period_month", input.periodMonth);
  if (error) return { ok: false, message: `Gagal menghapus: ${error.message}` };

  revalidatePath("/review-gaji");
  revalidatePath("/admin");
  return { ok: true, message: "Dihapus." };
}

export async function setCeoPeriodApproval(input: {
  periodMonth: string;
  approved: boolean;
}): Promise<ReviewActionResult> {
  const ctx = await requireEditableContext(input.periodMonth);
  if (!ctx.ok) return { ok: false, message: ctx.message };

  const now = new Date().toISOString();
  const payload: {
    period_month: string;
    ceo_approved_at: string | null;
    ceo_approved_by: string | null;
    ceo_approved_label: string | null;
  } = input.approved
    ? {
        period_month: input.periodMonth,
        ceo_approved_at: now,
        ceo_approved_by: ctx.actor.kind === "employee" ? ctx.actor.employeeId : null,
        ceo_approved_label: actorTraceLabel(ctx.actor),
      }
    : {
        period_month: input.periodMonth,
        ceo_approved_at: null,
        ceo_approved_by: null,
        ceo_approved_label: null,
      };

  const { error } = await ctx.sb
    .from("payroll_period_reviews")
    .upsert(payload, { onConflict: "period_month" });
  if (error) return { ok: false, message: `Gagal memperbarui status persetujuan: ${error.message}` };

  revalidatePath("/review-gaji");
  revalidatePath("/admin");
  return {
    ok: true,
    message: input.approved
      ? "Status diperbarui: Rekap sudah disetujui CEO (tetap dapat disesuaikan bila perlu)."
      : "Status persetujuan CEO dibatalkan.",
  };
}

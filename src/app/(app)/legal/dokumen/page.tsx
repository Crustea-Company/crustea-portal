import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { loadLegalGoogleConfig } from "@/lib/gsheets";
import { createClient } from "@/lib/supabase/server";
import LegalDocumentsClient, {
  type EmployeeOption,
  type LegalDocRow,
  type LetterOption,
} from "./LegalDocumentsClient";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function TrackerDokumenLegalPage({ searchParams }: { searchParams: SearchParams }) {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();
  const params = await searchParams;
  const fromLetterId = typeof params.dari_surat === "string" ? params.dari_surat.trim() : "";

  const [docsRes, lettersRes, employeesRes, legalCfg] = await Promise.all([
    supabase
      .from("legal_documents")
      .select(
        "id, title, category, doc_scope, parties, employee_id, letter_number_id, start_date, start_date_note, end_date, duration_months, stage, signature_status, document_url, drive_file_id, notes, sheet_row, synced_at",
      )
      .order("end_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("letter_numbers")
      .select("id, letter_number, letter_type, letter_date, subject, attachment_label, attachment_url, drive_file_id")
      .order("seq_year", { ascending: false })
      .order("seq_no", { ascending: false })
      .limit(300),
    supabase
      .from("employees")
      .select("id, full_name, emp_status")
      .eq("is_active", true)
      .order("full_name"),
    loadLegalGoogleConfig(),
  ]);

  if (docsRes.error) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Gagal memuat Tracker Dokumen Legal</p>
          <p className="mt-1">{docsRes.error.message}</p>
        </div>
      </main>
    );
  }

  const canManage =
    me.app_role === "admin" || me.app_role === "ceo" || me.app_role === "head" || me.dept_code === "CA";

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <LegalDocumentsClient
        initialRows={(docsRes.data ?? []) as LegalDocRow[]}
        letters={(lettersRes.data ?? []) as LetterOption[]}
        employees={(employeesRes.data ?? []) as EmployeeOption[]}
        todayYmd={today}
        canManage={canManage}
        sheetConfigured={Boolean(legalCfg.trackerSheetId)}
        trackerSheetUrl={
          legalCfg.trackerSheetId
            ? `https://docs.google.com/spreadsheets/d/${legalCfg.trackerSheetId}/edit`
            : null
        }
        prefillFromLetterId={fromLetterId || null}
      />
    </main>
  );
}

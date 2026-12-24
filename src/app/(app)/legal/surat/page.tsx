import { getCurrentEmployee } from "@/lib/auth";
import { todayJakarta } from "@/lib/format";
import { loadLegalGoogleConfig } from "@/lib/gsheets";
import { createClient } from "@/lib/supabase/server";
import LetterNumbersClient, { type LetterRow } from "./LetterNumbersClient";

export default async function PenomoranSuratPage() {
  const me = (await getCurrentEmployee())!;
  const supabase = await createClient();
  const today = todayJakarta();

  const [lettersRes, trackedRes, legalCfg] = await Promise.all([
    supabase
      .from("letter_numbers")
      .select(
        "id, seq_year, seq_no, letter_number, letter_type, type_code, letter_date, requester_name, subject, attachment_label, attachment_url, drive_file_id, notes, sheet_row, synced_at, created_by",
      )
      .order("seq_year", { ascending: false })
      .order("seq_no", { ascending: false })
      .limit(1000),
    supabase
      .from("legal_documents")
      .select("letter_number_id")
      .not("letter_number_id", "is", null)
      .limit(1000),
    loadLegalGoogleConfig(),
  ]);

  if (lettersRes.error) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Gagal memuat data Penomoran Surat</p>
          <p className="mt-1">{lettersRes.error.message}</p>
        </div>
      </main>
    );
  }

  const trackedLetterIds = Array.from(
    new Set(
      (trackedRes.data ?? [])
        .map((r) => r.letter_number_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const canManage =
    me.app_role === "admin" || me.app_role === "ceo" || me.app_role === "head" || me.dept_code === "CA";

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <LetterNumbersClient
        initialRows={(lettersRes.data ?? []) as LetterRow[]}
        trackedLetterIds={trackedLetterIds}
        currentUserId={me.id}
        currentUserName={me.full_name}
        todayYmd={today}
        canManage={canManage}
        sheetConfigured={Boolean(legalCfg.suratSheetId)}
        suratSheetUrl={
          legalCfg.suratSheetId
            ? `https://docs.google.com/spreadsheets/d/${legalCfg.suratSheetId}/edit`
            : null
        }
      />
    </main>
  );
}

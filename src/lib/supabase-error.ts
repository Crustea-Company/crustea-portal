// Penerjemah pesan error teknis Supabase / PostgreSQL / jaringan ke Bahasa Indonesia
// yang mudah dipahami karyawan non-teknis, tanpa menimpa pesan bisnis Bahasa Indonesia
// yang sengaja dilempar oleh fungsi RPC database.

export type SupabaseLikeError =
  | {
      message?: string | null;
      code?: string | null;
      status?: number | null;
    }
  | string
  | null
  | undefined;

const DEFAULT_FALLBACK = "Terjadi kendala saat memproses permintaan. Silakan coba lagi.";

const TECHNICAL_LEAK_RE =
  /\b(PGRST\d+|SQLSTATE|ERROR:|TypeError:|SyntaxError:|ReferenceError:|violates\s+\w+|relation\s+"[^"]+"|column\s+"[^"]+"|function\s+[\w."]+\(|syntax error at or near|invalid input syntax|null value in column|duplicate key value|permission denied|row-level security|schema cache|unexpected token|fetch failed|failed to fetch|load failed|ECONNREFUSED|ETIMEDOUT|ENOTFOUND)\b/i;

export function friendlySupabaseError(
  err: SupabaseLikeError,
  fallback: string = DEFAULT_FALLBACK,
): string {
  if (!err) return fallback;

  const rawMsg = (typeof err === "string" ? err : err.message ?? "").trim();
  const code = (typeof err === "string" ? "" : err.code ?? "").trim().toUpperCase();
  const status = typeof err === "string" ? null : (err.status ?? null);

  if (!rawMsg && !code) return fallback;

  // 1. Koneksi jaringan / timeout / gangguan server sementara
  if (
    code === "57014" ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /failed to fetch|fetch failed|network\s?error|load failed|econnrefused|etimedout|enotfound|statement timeout|canceling statement due to.*timeout/i.test(
      rawMsg,
    )
  ) {
    return "Koneksi ke server terputus atau terlalu lama. Periksa sinyal internet Anda lalu coba lagi.";
  }

  // 2. Terlalu banyak permintaan (rate limit)
  if (status === 429 || /rate limit|too many requests/i.test(rawMsg)) {
    return "Terlalu banyak permintaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.";
  }

  // 3. Sesi login / token kedaluwarsa
  if (
    code === "PGRST301" ||
    status === 401 ||
    /jwt expired|invalid jwt|not authenticated|auth session missing|session.*expired/i.test(rawMsg)
  ) {
    return "Sesi masuk Anda telah berakhir. Silakan muat ulang halaman atau masuk kembali.";
  }

  // 4. Hak akses ditolak / kebijakan RLS
  if (
    code === "42501" ||
    /row-level security|permission denied|insufficient_privilege|must be owner/i.test(rawMsg)
  ) {
    return "Anda tidak memiliki izin untuk melakukan tindakan ini.";
  }

  // 5. Data ganda (unique constraint)
  if (code === "23505" || /duplicate key value|violates unique constraint|already exists/i.test(rawMsg)) {
    return "Data yang sama sudah tercatat sebelumnya. Periksa kembali agar tidak ganda.";
  }

  // 6. Relasi data tidak ditemukan atau masih dipakai (foreign key)
  if (code === "23503" || /violates foreign key constraint/i.test(rawMsg)) {
    return "Data terkait tidak ditemukan atau masih terhubung dengan catatan lain.";
  }

  // 7. Kolom wajib kosong (not-null constraint)
  if (code === "23502" || /null value in column|violates not-null constraint/i.test(rawMsg)) {
    return "Ada kolom wajib yang belum lengkap. Periksa kembali seluruh isian Anda.";
  }

  // 8. Nilai di luar aturan (check constraint)
  if (code === "23514" || /violates check constraint/i.test(rawMsg)) {
    return "Nilai yang dimasukkan tidak sesuai aturan. Periksa kembali isian Anda.";
  }

  // 9. Format data / panjang teks tidak sesuai
  if (
    code === "22P02" ||
    code === "22001" ||
    code === "22003" ||
    code === "22007" ||
    code === "22008" ||
    /invalid input syntax|value too long for type|out of range|invalid input value for enum/i.test(rawMsg)
  ) {
    return "Format data tidak sesuai atau teks terlalu panjang. Periksa kembali isian Anda.";
  }

  // 10. Fitur / kolom / fungsi database belum diperbarui (schema cache / migrasi belum jalan)
  if (
    code === "PGRST202" ||
    code === "PGRST204" ||
    code === "42P01" ||
    code === "42703" ||
    code === "42883" ||
    /could not find the .*(column|function|table)|schema cache|relation "[^"]+" does not exist|column "[^"]+" does not exist/i.test(
      rawMsg,
    )
  ) {
    return "Fitur atau struktur database belum diperbarui sepenuhnya. Hubungi admin atau TechOps.";
  }

  // 11. Baris tidak ditemukan (.single() kosong)
  if (code === "PGRST116" || /json object requested, multiple \(or no\) rows returned/i.test(rawMsg)) {
    return "Data yang dicari tidak ditemukan atau sudah dihapus.";
  }

  // 12. Jika masih mengandung jargon/kode teknis mentah, pakai pesan fallback yang ramah.
  if (TECHNICAL_LEAK_RE.test(rawMsg)) {
    return fallback;
  }

  // 13. Pesan bisnis Bahasa Indonesia dari RPC (RAISE EXCEPTION) dipertahankan apa adanya.
  return rawMsg;
}

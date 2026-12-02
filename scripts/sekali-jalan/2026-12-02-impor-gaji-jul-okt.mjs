// Impor sekali jalan: gaji Jul-Okt 2026 dari Excel "Remunerasi 2026" menjadi slip TERBIT (payroll_slips,
// data.source = 'import'). Keputusan Athar 2 Des 2026: arsip + slip karyawan; Final Salary Rp0 dilewati;
// baris belum DONE tetap diimpor sesuai Final Salary.
//
// File Excel TIDAK disimpan di repo (folder impor-gaji/ ada di .gitignore). Skrip ini tidak berisi data gaji.
// Yang diimpor: Gaji Pokok, % ATS (maks. 100%), BPJS/Potongan, Final Salary (= Take Home Pay, dibulatkan).
// Yang TIDAK diimpor: nomor rekening, catatan HR/CEO, link kontrak.
// Selisih Final Salary vs (gaji sesuai ATS - BPJS/Potongan) dicatat sebagai baris "Penyesuaian".
// Rumus tanpa nilai tersimpan (ekspor Google Sheets tidak menyimpan angka 0) dibaca sebagai 0;
// % ATS dari IMPORTRANGE diambil dari nilai cadangan di dalam rumus IFERROR.
//
// Pratinjau (tidak menulis):
//   node --env-file=.env.local scripts/sekali-jalan/2026-12-02-impor-gaji-jul-okt.mjs "impor-gaji/[updated] Remunerasi 2026.xlsx"
// Tulis ke database (slip yang sudah ada untuk karyawan+periode yang sama dilewati, tidak ditimpa):
//   ... sama, ditambah --jalankan
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";

const file = process.argv[2];
const write = process.argv.includes("--jalankan");
if (!file) throw new Error("Sebutkan path file Excel.");

const SHEETS = [
  { sheet: "juli", period: "2026-07-01", hdr: 3, name: 4, base: 9, ach: 10, final: 16, ded: [] },
  { sheet: "agustus", period: "2026-08-01", hdr: 3, name: 4, base: 9, ach: 10, final: 16, ded: [] },
  { sheet: "september", period: "2026-09-01", hdr: 3, name: 5, base: 12, ach: 13, final: 22, ded: [[17, "BPJS"]] },
  { sheet: "oktober", period: "2026-10-01", hdr: 4, name: 5, base: 13, ach: 14, final: 23, ded: [[18, "Potongan"]] },
];
// Nama di Excel yang ejaannya berbeda dengan aplikasi.
const ALIASES = { "bagas muhtar effendy": "bagas muhtar effendi" };
const WEEKLY = { PKWTT: 40, PKWT: 20, INTERN: 10 };

const toNum = (s) => {
  const n = Number(String(s).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
function num(cell) {
  const x = cell.value;
  if (x == null || x === "") return 0;
  if (typeof x === "number") return x;
  if (typeof x === "string") return toNum(x);
  if (typeof x === "object") {
    if (typeof x.result === "number") return x.result;
    if (typeof x.result === "string") return toNum(x.result);
    if (x.result && typeof x.result === "object") return 0; // #REF! dll.
    if (typeof x.text === "number") return x.text; // angka dengan hyperlink
    if (typeof x.text === "string") return toNum(x.text);
    const m = (x.formula ?? "").match(/DUMMYFUNCTION\(.*\),\s*(-?[\d.]+)\)\s*$/);
    if (m) return Number(m[1]);
    return 0; // rumus tanpa nilai tersimpan = 0
  }
  return 0;
}
const text = (cell) => {
  const x = cell.value;
  if (x == null) return "";
  if (typeof x === "object") return x.richText ? x.richText.map((t) => t.text).join("") : String(x.result ?? x.text ?? "");
  return String(x);
};
const norm = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z' ]/g, "").replace(/\s+/g, " ").trim();
const rp = (n) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});
const [empRes, deptRes, snapRes, slipRes] = await Promise.all([
  sb.from("employees").select("id, full_name, dept_code, job_title, emp_status, ats_required"),
  sb.from("departments").select("code, name"),
  sb.from("period_snapshots").select("employee_id, period_month, total_hours").in("period_month", SHEETS.map((s) => s.period)),
  sb.from("payroll_slips").select("employee_id, period_month").in("period_month", SHEETS.map((s) => s.period)),
]);
for (const r of [empRes, deptRes, snapRes, slipRes]) if (r.error) throw new Error(r.error.message);
const empByName = new Map(empRes.data.map((e) => [norm(e.full_name), e]));
const deptName = new Map(deptRes.data.map((d) => [d.code, d.name]));
const hoursOf = new Map(snapRes.data.map((s) => [`${s.employee_id}|${s.period_month}`, s.total_hours]));
const existing = new Set(slipRes.data.map((s) => `${s.employee_id}|${s.period_month}`));

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);

const toInsert = [];
for (const S of SHEETS) {
  const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === S.sheet);
  if (!ws) throw new Error(`Sheet ${S.sheet} tidak ada.`);
  let total = 0;
  const skipped = [];
  console.log(`\n=== ${S.sheet.toUpperCase()} (periode ${S.period})`);
  for (let r = S.hdr + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rawName = text(row.getCell(S.name)).replace(/\s+/g, " ").trim();
    if (!rawName || /^total$/i.test(text(row.getCell(2)).trim())) continue;
    const net = Math.round(num(row.getCell(S.final)));
    if (net <= 0) {
      skipped.push(`${rawName} (Rp0)`);
      continue;
    }
    const e = empByName.get(ALIASES[norm(rawName)] ?? norm(rawName));
    if (!e) {
      skipped.push(`${rawName} (TIDAK ADA DI APLIKASI, ${rp(net)})`);
      continue;
    }
    const key = `${e.id}|${S.period}`;
    if (existing.has(key)) {
      skipped.push(`${rawName} (slip sudah ada)`);
      continue;
    }
    const kind = e.ats_required ? "ats" : "noats";
    const salary = Math.round(num(row.getCell(S.base)));
    const achievement = kind === "noats" ? 1 : Math.min(1, Math.max(0, num(row.getCell(S.ach))));
    const paid = kind === "noats" ? salary : Math.round(Math.min(salary, salary * achievement));
    const expected = WEEKLY[e.emp_status] * 4;
    const hours = hoursOf.get(key);
    // BPJS/Potongan hanya ditulis bila memang mengurangi Final Salary (di Excel ada yang dicatat
    // tetapi tidak jadi dipotong; tanpa aturan ini slip akan berisi "-BPJS" lalu "+Penyesuaian" yang sama).
    const adjustments = S.ded
      .map(([c, label]) => ({ kind: "deduction", label, amount: Math.round(Math.abs(num(row.getCell(c)))), note: null }))
      .filter((a) => a.amount > 0 && net - paid <= -a.amount / 2);
    const dedTotal = adjustments.reduce((t, a) => t + a.amount, 0);
    const diff = net - paid + dedTotal;
    if (diff > 0) adjustments.push({ kind: "addition", label: "Penyesuaian", amount: diff, note: null });
    if (diff < 0) adjustments.push({ kind: "deduction", label: "Penyesuaian", amount: -diff, note: null });
    const additions = adjustments.filter((a) => a.kind === "addition").reduce((t, a) => t + a.amount, 0);
    const deductions = adjustments.filter((a) => a.kind === "deduction").reduce((t, a) => t + a.amount, 0);
    if (paid + additions - deductions !== net) throw new Error(`Hitungan tidak cocok: ${rawName} ${S.sheet}`);
    const data = {
      source: "import",
      period_month: S.period,
      name: e.full_name,
      dept: e.dept_code ?? "-",
      dept_name: deptName.get(e.dept_code) ?? e.dept_code ?? "-",
      job_title: e.job_title,
      emp_status: e.emp_status,
      ats: kind,
      total_hours: hours == null ? null : Math.min(Number(hours), expected),
      expected_hours: expected,
      achievement,
      salary,
      paid,
      adjustments,
      additions,
      deductions,
      net,
    };
    toInsert.push({ employee_id: e.id, period_month: S.period, data, net });
    total += net;
    console.log(
      `  ${e.full_name.padEnd(30)} pokok ${rp(salary).padStart(12)}  ATS ${(achievement * 100).toFixed(1).padStart(5)}%  dibayar ATS ${rp(paid).padStart(12)}  ${adjustments.map((a) => `${a.kind === "addition" ? "+" : "-"}${a.label} ${rp(a.amount)}`).join(", ").padEnd(40)}  = ${rp(net)}`,
    );
  }
  console.log(`  TOTAL ${S.sheet}: ${rp(total)}`);
  if (skipped.length) console.log(`  Dilewati: ${skipped.join("; ")}`);
}

console.log(`\nSiap diimpor: ${toInsert.length} slip.`);
if (!write) {
  console.log("Pratinjau saja. Tambahkan --jalankan untuk menulis ke database.");
  process.exit(0);
}
const { error } = await sb.from("payroll_slips").insert(toInsert);
if (error) throw new Error(`Gagal menyimpan: ${error.message}`);
console.log(`Selesai: ${toInsert.length} slip impor tersimpan dan terbit (kode verifikasi dibuat database).`);

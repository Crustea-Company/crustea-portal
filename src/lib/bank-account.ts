// Rekening bank karyawan (privat: pemilik, tim F&A, dan Admin; migrasi 092).
// Dipakai di halaman Profil, form Reimburse, tabel Review Finance, dan Admin > Rekap gaji.

export type EmployeeBankAccount = {
  employee_id: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  updated_at?: string | null;
};

export type BankAccountLite = Pick<EmployeeBankAccount, "bank_name" | "account_number" | "account_holder">;

export const COMMON_BANKS = [
  "BCA",
  "Mandiri",
  "BRI",
  "BNI",
  "BSI",
  "CIMB Niaga",
  "BTN",
  "Bank Jago",
  "SeaBank",
  "Blu by BCA",
  "Jenius / BTPN",
  "Permata",
  "OCBC",
  "Danamon",
  "GoPay",
  "OVO",
  "DANA",
  "ShopeePay",
] as const;

export const BANK_NAME_MAX = 60;
export const ACCOUNT_NUMBER_MAX = 40;
export const ACCOUNT_HOLDER_MAX = 120;

export function parseBankAccountInput(input: {
  bank_name: string;
  account_number: string;
  account_holder: string;
}): { error: string } | BankAccountLite {
  const bank_name = input.bank_name.replace(/\s+/g, " ").trim();
  const account_number = input.account_number.replace(/\s+/g, " ").trim();
  const account_holder = input.account_holder.replace(/\s+/g, " ").trim();

  if (!bank_name) return { error: "Nama bank / e-wallet wajib diisi." };
  if (bank_name.length > BANK_NAME_MAX) return { error: `Nama bank maksimal ${BANK_NAME_MAX} karakter.` };
  if (!account_number) return { error: "Nomor rekening / nomor tujuan wajib diisi." };
  if (account_number.length > ACCOUNT_NUMBER_MAX) {
    return { error: `Nomor rekening maksimal ${ACCOUNT_NUMBER_MAX} karakter.` };
  }
  if (!account_holder) return { error: "Nama pemilik rekening wajib diisi." };
  if (account_holder.length > ACCOUNT_HOLDER_MAX) {
    return { error: `Nama pemilik rekening maksimal ${ACCOUNT_HOLDER_MAX} karakter.` };
  }

  return { bank_name, account_number, account_holder };
}

export function formatBankAccount(a: BankAccountLite | null | undefined): string {
  if (!a) return "";
  return `${a.bank_name} · ${a.account_number} (a.n. ${a.account_holder})`;
}

export function formatBankAccountShort(a: BankAccountLite | null | undefined): string {
  if (!a) return "";
  return `${a.bank_name} ${a.account_number}`;
}

import { describe, expect, it } from "vitest";
import { formatBankAccount, parseBankAccountInput } from "./bank-account";

describe("bank-account", () => {
  it("merapikan spasi dan memvalidasi isian rekening bank", () => {
    const ok = parseBankAccountInput({
      bank_name: "  BCA  ",
      account_number: " 1234  5678 ",
      account_holder: " Rafi  Athar ",
    });
    expect(ok).toEqual({ bank_name: "BCA", account_number: "1234 5678", account_holder: "Rafi Athar" });
    if (!("error" in ok)) {
      expect(formatBankAccount(ok)).toBe("BCA · 1234 5678 (a.n. Rafi Athar)");
    }
  });

  it("menolak kolom wajib yang kosong", () => {
    expect(parseBankAccountInput({ bank_name: "", account_number: "123", account_holder: "A" })).toHaveProperty("error");
    expect(parseBankAccountInput({ bank_name: "BCA", account_number: " ", account_holder: "A" })).toHaveProperty("error");
    expect(parseBankAccountInput({ bank_name: "BCA", account_number: "123", account_holder: "" })).toHaveProperty("error");
  });
});

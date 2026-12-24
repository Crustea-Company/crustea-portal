import { describe, expect, it } from "vitest";
import { a1Range, extractGoogleResourceId } from "./gsheets";

describe("extractGoogleResourceId", () => {
  it("mengekstrak ID dari path Google Sheets dan Google Drive folder/file", () => {
    expect(extractGoogleResourceId("/spreadsheets/d/SHEET_ID_1234567890/edit?usp=sharing#gid=0")).toBe(
      "SHEET_ID_1234567890",
    );
    expect(extractGoogleResourceId("/drive/folders/FOLDER_ID_1234567890?usp=drive_link")).toBe(
      "FOLDER_ID_1234567890",
    );
    expect(extractGoogleResourceId("/file/d/FILE_ID_1234567890/view")).toBe("FILE_ID_1234567890");
    expect(extractGoogleResourceId("/open?id=OPEN_ID_1234567890")).toBe("OPEN_ID_1234567890");
  });

  it("menerima ID mentah dan menolak teks tidak valid", () => {
    expect(extractGoogleResourceId("  RAW_GOOGLE_ID_1234567890  ")).toBe("RAW_GOOGLE_ID_1234567890");
    expect(extractGoogleResourceId("")).toBe("");
    expect(extractGoogleResourceId("bukan-link-google/apa-ini")).toBe("");
    expect(extractGoogleResourceId("pendek")).toBe("");
  });
});

describe("a1Range", () => {
  it("memformat nama tab dengan spasi dan tanda kutip tunggal secara aman", () => {
    expect(a1Range("Updated Tracker", "A7:P108")).toBe("'Updated Tracker'!A7:P108");
    expect(a1Range("Database Nomor Surat", "A:L")).toBe("'Database Nomor Surat'!A:L");
    expect(a1Range("Tim's Sheet", "A1:C10")).toBe("'Tim''s Sheet'!A1:C10");
  });
});

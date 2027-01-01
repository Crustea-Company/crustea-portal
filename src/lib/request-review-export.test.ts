import { describe, expect, it } from "vitest";
import {
  buildReviewWorkbook,
  canApproveAndPay,
  canMarkPaidRow,
  computeReviewAccess,
  extractRequestSummary,
  filterAndSortReviewRows,
  formatFilesForExcel,
  friendlyLinkLabel,
  groupRowsByRequester,
  isSafeHttpUrl,
  matchesMonth,
  matchesWorkbenchTab,
  partitionFiles,
  reviewExportFileName,
  transferBadgeInfo,
  type ReviewRequestRow,
} from "./request-review-export";

const baseRow = (overrides: Partial<ReviewRequestRow>): ReviewRequestRow => ({
  id: "11111111-1111-1111-1111-111111111111",
  kind: "reimburse",
  number: "RB-2026-0001",
  requester_id: "emp-1",
  dept_code: "CA",
  title: "Beli kertas dan materai",
  amount: 150000,
  status: "submitted",
  status_since: "2026-12-04T08:00:00Z",
  sla_due: "2026-12-08T08:00:00Z",
  submitted_at: "2026-12-04T08:00:00Z",
  paid_on: null,
  assigner_id: null,
  st_number: null,
  created_at: "2026-12-04T07:55:00Z",
  data: {},
  requester: { full_name: "Athar" },
  project_label: null,
  files: [],
  ...overrides,
});

describe("extractRequestSummary", () => {
  it("mengekstrak ringkasan reimburse beserta detail dan mission report", () => {
    const row = baseRow({
      kind: "reimburse",
      data: {
        transaction_date: "2026-12-03",
        categories: ["Biaya Fasilitas Kantor"],
        category_other: "ATK",
        details: "Kertas A4 2 rim\nMaterai 10000 x 5",
        mission: null,
        no_mission_reason: "Pembelian rutin kantor",
      },
    });
    const s = extractRequestSummary(row);
    expect(s.relevantDate).toBe("2026-12-03");
    expect(s.categoryOrInfo).toBe("Biaya Fasilitas Kantor, Lainnya: ATK");
    expect(s.brief).toBe("Kertas A4 2 rim");
    expect(s.detailLines.some((d) => d.label === "Detail transaksi" && d.value.includes("Materai"))).toBe(true);
    expect(s.detailLines.some((d) => d.label === "Alasan tanpa mission report")).toBe(true);
  });

  it("mengekstrak penerima, rekening, metode, dan prioritas permintaan pembayaran", () => {
    const row = baseRow({
      kind: "payment",
      number: "PP-2026-0010",
      amount: 6500000,
      data: {
        priority: "urgent",
        payment_date: "2026-12-06",
        method: "Bank Transfer",
        vendor: "PT Sumber Listrik Semarang",
        account: "BCA 1234567890 a.n. PT Sumber Listrik",
        purpose: "DP panel surya 20 kWp",
        contract: ["contract"],
      },
    });
    const s = extractRequestSummary(row);
    expect(s.priority).toBe("Segera");
    expect(s.counterparty).toBe("PT Sumber Listrik Semarang");
    expect(s.account).toBe("BCA 1234567890 a.n. PT Sumber Listrik");
    expect(s.method).toBe("Bank Transfer");
    expect(s.relevantDate).toBe("2026-12-06");
  });

  it("mengekstrak vendor terpilih & PO untuk pengadaan", () => {
    const row = baseRow({
      kind: "procurement",
      number: "PR-2026-0005",
      amount: 4200000,
      data: {
        quantity: 2,
        unit: "unit",
        estimate: 4500000,
        budgeted: true,
        needed_date: "2026-12-20",
        specification: "Motor aerator 1 HP",
        method: "Pemilihan vendor (perbandingan harga)",
        po_number: "PO-2026-014",
        recommended: 0,
        selected: 1,
        vendors: [
          { name: "CV A", avl: true, price: 4500000, spec: "", lead_time: "5 hari", warranty: "1 th", pros: "", cons: "" },
          { name: "CV B", avl: false, price: 4200000, spec: "", lead_time: "3 hari", warranty: "1 th", pros: "", cons: "" },
        ],
      },
    });
    const s = extractRequestSummary(row);
    expect(s.counterparty).toBe("CV B");
    expect(s.referenceNo).toBe("PO-2026-014");
    expect(s.categoryOrInfo).toContain("2 unit");
    expect(s.categoryOrInfo).toContain("Dianggarkan");
  });

  it("mengekstrak tujuan, surat tugas, dan uang muka untuk dinas", () => {
    const row = baseRow({
      kind: "travel",
      number: "PD-2026-0003",
      st_number: "ST-2026-009",
      data: {
        destination: "Serang, Banten",
        depart_date: "2026-12-10",
        return_date: "2026-12-12",
        target: "Monitoring kolam nila",
        advance: true,
        assigner_name: "Nafi'ah",
        grade_label: "Manager",
        calc: {
          days: 3,
          notice_days: 5,
          meets_notice: true,
          zone: "outside",
          factor: 1,
          daily_total: 450000,
          nights: 2,
          hotel: 1000000,
          local_transport: 300000,
          private_vehicle: 0,
          ticket: 800000,
          representation: 0,
          total: 2550000,
          report_due: "2026-12-17",
        },
      },
    });
    const s = extractRequestSummary(row);
    expect(s.counterparty).toBe("Serang, Banten");
    expect(s.referenceNo).toBe("ST-2026-009");
    expect(s.method).toBe("Minta uang muka");
    expect(s.relevantDate).toBe("2026-12-10");
  });

  it("mengekstrak pelanggan dan status lunas untuk klaim komisi", () => {
    const row = baseRow({
      kind: "commission",
      number: "KK-2026-0002",
      amount: 500000,
      data: {
        sales_paid: true,
        lines: [
          {
            customer: "Tambak Makmur",
            invoice: "INV-01",
            closing_date: "2026-11-28",
            product_name: "EBII System",
            units: 2,
            sales_total: 25000000,
            hpp_unit: 7500000,
            hpp_total: 15000000,
            profit: 10000000,
            commission_pct: 0.05,
            commission: 500000,
            justification: "https://drive.google.com/file/d/abc",
          },
        ],
      },
    });
    const s = extractRequestSummary(row);
    expect(s.counterparty).toBe("Tambak Makmur");
    expect(s.method).toBe("Slip gaji");
    expect(s.categoryOrInfo).toContain("Penjualan lunas dikonfirmasi");
    expect(s.referenceNo).toBe("INV-01");
  });
});

describe("lampiran & pencarian/urutkan", () => {
  it("memisahkan bukti vs bukti transfer dan memvalidasi URL aman", () => {
    expect(isSafeHttpUrl("https://drive.google.com/test")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);

    const { proofAndDocs, transfer } = partitionFiles([
      { id: "1", kind: "link", purpose: "proof", url: "https://drive.google.com/nota", name: "Nota pembelian" },
      { id: "2", kind: "file", purpose: "proof", url: null, name: "kwitansi.pdf" },
      { id: "3", kind: "link", purpose: "transfer", url: "https://drive.google.com/tf", name: "Bukti TF" },
    ]);
    expect(proofAndDocs).toHaveLength(2);
    expect(transfer).toHaveLength(1);
    expect(formatFilesForExcel(proofAndDocs)).toBe("Nota pembelian: https://drive.google.com/nota\n[File di portal] kwitansi.pdf");
  });

  it("menyaring lintas kolom (termasuk rekening & proyek) dan mengurutkan nominal", () => {
    const a = baseRow({
      id: "a",
      number: "PP-2026-0001",
      kind: "payment",
      amount: 1000000,
      requester: { full_name: "Reza" },
      project_label: "AQ-2026-001 · Aquagrowth Serang",
      data: { vendor: "Toko Pakan", account: "Mandiri 998877", method: "Bank Transfer", purpose: "Pakan nila", priority: "normal", payment_date: "2026-12-05", contract: [] },
    });
    const b = baseRow({
      id: "b",
      number: "RB-2026-0002",
      kind: "reimburse",
      amount: 250000,
      requester: { full_name: "Dian" },
      data: { transaction_date: "2026-12-04", categories: ["Biaya Konsumsi"], category_other: "", mission: null, no_mission_reason: "Rapat" },
    });

    expect(filterAndSortReviewRows([a, b], "998877", "default", "asc").map((r) => r.id)).toEqual(["a"]);
    expect(filterAndSortReviewRows([a, b], "Serang", "default", "asc").map((r) => r.id)).toEqual(["a"]);
    expect(filterAndSortReviewRows([a, b], "", "amount", "asc").map((r) => r.id)).toEqual(["b", "a"]);
    expect(filterAndSortReviewRows([a, b], "", "amount", "desc").map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("membuat label link yang ringkas untuk URL panjang agar tidak meluber", () => {
    expect(
      friendlyLinkLabel(
        "https://drive.google.com/drive/folders/1fYRS3e4v_a_rCRjFtudYCrqdd772Br-?usp=drive_link",
        "https://drive.google.com/drive/folders/1fYRS3e4v_a_rCRjFtudYCrqdd772Br-?usp=drive_link",
      ),
    ).toBe("Folder Google Drive");
    expect(friendlyLinkLabel("", "https://drive.google.com/file/d/abc123/view")).toBe("File Google Drive");
    expect(friendlyLinkLabel("", "https://docs.google.com/spreadsheets/d/xyz/edit")).toBe("Google Sheets");
    expect(friendlyLinkLabel("Nota pembelian", "https://drive.google.com/file/d/abc123/view")).toBe("Nota pembelian");
    expect(friendlyLinkLabel("", "https://www.dropbox.com/s/test/nota.pdf")).toBe("dropbox.com");
  });

  it("mengurutkan berdasarkan jenis pengajuan", () => {
    const a = baseRow({ id: "a", kind: "reimburse", number: "RB-1" });
    const b = baseRow({ id: "b", kind: "commission", number: "KK-1" });
    expect(filterAndSortReviewRows([a, b], "", "kind", "asc").map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("menghitung hak akses panel tindakan sesuai peran", () => {
    const faStaff = { id: "fa-1", dept_code: "FA", app_role: "staff" };
    const faHead = { id: "fa-head", dept_code: "FA", app_role: "head" };
    const admin = { id: "emp-1", dept_code: "CA", app_role: "admin" };
    const ceo = { id: "ceo-1", dept_code: "MGT", app_role: "ceo" };

    // F&A meninjau pengajuan orang lain -> mode "fa"
    expect(computeReviewAccess(faStaff, baseRow({ requester_id: "emp-1", status: "submitted" })).mode).toBe("fa");
    // F&A tidak bisa meninjau pengajuannya sendiri (bukan admin)
    expect(computeReviewAccess(faStaff, baseRow({ requester_id: "fa-1", status: "submitted" })).mode).toBeNull();
    // Admin boleh meninjau pengajuannya sendiri (aturan bisnis)
    expect(computeReviewAccess(admin, baseRow({ requester_id: "emp-1", status: "submitted" })).mode).toBe("fa");
    // CEO hanya bisa memutuskan saat status ceo_review
    expect(computeReviewAccess(ceo, baseRow({ status: "ceo_review" })).mode).toBe("ceo");
    expect(computeReviewAccess(ceo, baseRow({ status: "submitted" })).mode).toBeNull();
    // Head F&A pada pengadaan fa_verified -> mode fahead & perlu pilih vendor di detail
    const procAccess = computeReviewAccess(
      faHead,
      baseRow({ kind: "procurement", status: "fa_verified", requester_id: "emp-1" }),
    );
    expect(procAccess.mode).toBe("fahead");
    expect(procAccess.needsVendorChoiceOnDetail).toBe(true);
  });

  it("membuat nama file ekspor yang bersih", () => {
    expect(reviewExportFileName("submitted", "", "2026-12-06")).toBe("review-pengajuan_belum-di-review_2026-12-06.xlsx");
    expect(reviewExportFileName("approved", "payment", "2026-12-06")).toBe("review-pengajuan_diterima_permintaan-pembayaran_2026-12-06.xlsx");
  });
});

describe("buildReviewWorkbook", () => {
  it("membuat sheet Daftar pengajuan dengan rumus TOTAL, hyperlink portal, dan sheet Rincian komisi bila ada komisi", async () => {
    const rows: ReviewRequestRow[] = [
      baseRow({
        id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        number: "PP-2026-0001",
        kind: "payment",
        amount: 2000000,
        data: {
          priority: "urgent",
          payment_date: "2026-12-06",
          method: "Bank Transfer",
          vendor: "CV Mitra",
          account: "BCA 112233",
          purpose: "Sewa alat",
          contract: ["one_time"],
        },
        files: [{ id: "f1", kind: "link", purpose: "proof", url: "https://drive.google.com/inv1", name: "Invoice" }],
      }),
      baseRow({
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        number: "KK-2026-0001",
        kind: "commission",
        amount: 300000,
        data: {
          sales_paid: false,
          lines: [
            {
              customer: "PT Tambak Jaya",
              invoice: "INV-99",
              closing_date: "2026-12-01",
              product_name: "Mini Aerator",
              units: 3,
              sales_total: 15000000,
              hpp_unit: 3000000,
              hpp_total: 9000000,
              profit: 6000000,
              commission_pct: 0.05,
              commission: 300000,
              justification: "https://drive.google.com/j1",
            },
          ],
        },
      }),
    ];

    const wb = await buildReviewWorkbook(rows, {
      statusLabel: "Belum di-review",
      kindLabel: "Semua jenis",
      query: "",
      exportedAt: "6 Des 2026 16.55",
      siteOrigin: "https://internal.crustea.id",
    });

    const listSheet = wb.getWorksheet("Daftar pengajuan");
    expect(listSheet).toBeDefined();
    expect(listSheet!.getRow(2).getCell("number").value).toBe("PP-2026-0001");
    expect(listSheet!.getRow(2).getCell("counterparty").value).toBe("CV Mitra");
    expect(listSheet!.getRow(2).getCell("account").value).toBe("BCA 112233");
    expect(listSheet!.getRow(2).getCell("proof_links").value).toBe("Invoice: https://drive.google.com/inv1");
    expect(listSheet!.getRow(2).getCell("portal_link").value).toEqual({
      text: "Buka PP-2026-0001",
      hyperlink: "https://internal.crustea.id/pengajuan/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    });
    // Baris total di baris 4 (header = 1, 2 data = 2..3, total = 4)
    expect(listSheet!.getRow(4).getCell("amount").value).toEqual({ formula: "SUM(K2:K3)" });

    const commSheet = wb.getWorksheet("Rincian komisi");
    expect(commSheet).toBeDefined();
    expect(commSheet!.getRow(2).getCell("customer").value).toBe("PT Tambak Jaya");
    expect(commSheet!.getRow(2).getCell("commission").value).toBe(300000);

    const infoSheet = wb.getWorksheet("Keterangan");
    expect(infoSheet).toBeDefined();
    expect(infoSheet!.getCell("B4").value).toBe(2);
    expect(infoSheet!.getCell("B5").value).toBe(2300000);
  });

  it("tidak membuat sheet Rincian komisi jika daftar tidak berisi klaim komisi", async () => {
    const wb = await buildReviewWorkbook([baseRow({})], {
      statusLabel: "Belum di-review",
      kindLabel: "Reimburse",
      query: "",
      exportedAt: "6 Des 2026 16.55",
      siteOrigin: "https://internal.crustea.id",
    });
    expect(wb.getWorksheet("Daftar pengajuan")).toBeDefined();
    expect(wb.getWorksheet("Rincian komisi")).toBeUndefined();
    expect(wb.getWorksheet("Keterangan")).toBeDefined();
  });

  it("menyertakan kolom status transfer, sudah TF, sisa belum TF, progres poin, dan catatan progres F&A di Excel", async () => {
    const row = baseRow({
      kind: "reimburse",
      amount: 387000,
      status: "approved",
      paid_on: null,
      payment_items: [
        { id: "p-1", label: "Stop Kontak Rol 15m", amount: 65000, paid: false, paid_on: null, note: "" },
        { id: "p-2", label: "Tali rafia", amount: 22000, paid: false, paid_on: null, note: "" },
        { id: "p-3", label: "Lalamove Bram", amount: 300000, paid: true, paid_on: "2026-12-11", note: "TF BCA" },
      ],
      fa_note: "Poin 3 sudah TF, sisa tunggu nota",
      requester_bank: { bank_name: "BCA", account_number: "1234567890", account_holder: "Athar" },
    });
    const wb = await buildReviewWorkbook([row], {
      statusLabel: "Siap / Sebagian TF",
      kindLabel: "Reimburse",
      query: "",
      exportedAt: "11 Des 2026",
      siteOrigin: "https://internal.crustea.id",
    });
    const ws = wb.getWorksheet("Daftar pengajuan")!;
    expect(ws.getRow(2).getCell("account").value).toBe("BCA · 1234567890");
    expect(ws.getRow(2).getCell("transfer_status").value).toBe("SEBAGIAN TF");
    expect(ws.getRow(2).getCell("paid_amount").value).toBe(300000);
    expect(ws.getRow(2).getCell("remaining_amount").value).toBe(87000);
    expect(String(ws.getRow(2).getCell("items_progress").value)).toContain("Sudah TF 2026-12-11");
    expect(ws.getRow(2).getCell("fa_note").value).toBe("Poin 3 sudah TF, sisa tunggu nota");
  });
});

describe("Meja Kerja Finance (migrasi 092)", () => {
  const fa = { id: "fa-1", dept_code: "FA", app_role: "staff" };
  const admin = { id: "emp-1", dept_code: "CA", app_role: "admin" };

  it("mengelompokkan baris ke tab kerja yang tepat (Belum Dicek, Siap/Sebagian TF, Lunas, Revisi)", () => {
    const sub = baseRow({ status: "submitted" });
    const siap = baseRow({ status: "approved" });
    const partial = baseRow({
      status: "in_review",
      amount: 387000,
      payment_items: [{ id: "p-1", label: "Lalamove", amount: 300000, paid: true, paid_on: "2026-12-11", note: "" }],
    });
    const lunas = baseRow({ status: "paid", paid_on: "2026-12-10" });
    const commApproved = baseRow({ kind: "commission", status: "approved" });
    const rev = baseRow({ status: "needs_revision" });

    expect(matchesWorkbenchTab(sub, "perlu_cek")).toBe(true);
    expect(matchesWorkbenchTab(siap, "proses_tf")).toBe(true);
    expect(matchesWorkbenchTab(partial, "proses_tf")).toBe(true);
    expect(matchesWorkbenchTab(partial, "perlu_cek")).toBe(false);
    expect(matchesWorkbenchTab(commApproved, "proses_tf")).toBe(false); // komisi via slip gaji
    expect(matchesWorkbenchTab(commApproved, "lunas")).toBe(true);
    expect(matchesWorkbenchTab(lunas, "lunas")).toBe(true);
    expect(matchesWorkbenchTab(rev, "revisi_ditolak")).toBe(true);
    expect(matchesWorkbenchTab(lunas, "semua")).toBe(true);
  });

  it("memetakan setiap kombinasi (kind, status) non-draft ke tepat 1 tab utama agar rekonsiliasi 100% dengan Semua", () => {
    const kinds = ["reimburse", "payment", "procurement", "travel", "commission", "aqua_plan"] as const;
    const statuses = [
      "draft",
      "submitted",
      "in_review",
      "ceo_review",
      "assigner_approved",
      "st_issued",
      "head_approved",
      "vendor_compared",
      "fa_verified",
      "fa_approved",
      "ceo_approved",
      "po_issued",
      "received",
      "returned",
      "payment_approved",
      "approved",
      "paid",
      "completed",
      "needs_revision",
      "rejected",
    ] as const;
    const primaryTabs = ["perlu_cek", "proses_tf", "lunas", "revisi_ditolak"] as const;

    for (const kind of kinds) {
      for (const status of statuses) {
        const row = baseRow({
          kind,
          status,
          paid_on: status === "paid" ? "2026-12-10" : null,
          data: kind === "travel" ? { advance: true } : {},
        });
        const matched = primaryTabs.filter((t) => matchesWorkbenchTab(row, t));
        if (status === "draft") {
          expect(matchesWorkbenchTab(row, "semua")).toBe(false);
          expect(matched).toHaveLength(0);
        } else {
          expect(matchesWorkbenchTab(row, "semua")).toBe(true);
          expect(matched).toHaveLength(1);
          if (status === "rejected" || status === "needs_revision") {
            expect(matched).toEqual(["revisi_ditolak"]);
          }
        }
      }
    }
  });

  it("aturan 1-klik Setujui & Langsung TF menolak pembayaran >= Rp5 juta dan pengajuan sendiri (non-admin)", () => {
    expect(canApproveAndPay(fa, baseRow({ kind: "reimburse", amount: 8_000_000, status: "submitted" }))).toBe(true);
    expect(canApproveAndPay(fa, baseRow({ kind: "payment", amount: 4_999_999, status: "submitted" }))).toBe(true);
    expect(canApproveAndPay(fa, baseRow({ kind: "payment", amount: 5_000_000, status: "submitted" }))).toBe(false);
    expect(canApproveAndPay(fa, baseRow({ requester_id: "fa-1", status: "submitted" }))).toBe(false);
    expect(canApproveAndPay(admin, baseRow({ requester_id: "emp-1", status: "submitted" }))).toBe(true);
    expect(canMarkPaidRow(fa, baseRow({ kind: "reimburse", status: "approved" }))).toBe(true);
    expect(canMarkPaidRow(fa, baseRow({ kind: "commission", status: "approved" }))).toBe(false);
  });

  it("menampilkan badge transfer (termasuk SEBAGIAN TF), filter bulan, dan pengelompokan sisa per pemohon", () => {
    expect(transferBadgeInfo(baseRow({ status: "submitted" })).label).toBe("BELUM TF");
    expect(transferBadgeInfo(baseRow({ status: "approved" })).label).toBe("SIAP TF");
    expect(
      transferBadgeInfo(
        baseRow({
          status: "approved",
          amount: 387000,
          payment_items: [{ id: "p-3", label: "Lalamove", amount: 300000, paid: true, paid_on: "2026-12-11", note: "" }],
        }),
      ).label,
    ).toBe("SEBAGIAN TF");
    expect(transferBadgeInfo(baseRow({ status: "paid", paid_on: "2026-12-10" })).label).toBe("LUNAS (TF)");

    const r1 = baseRow({
      id: "1",
      requester_id: "u1",
      requester: { full_name: "Budi" },
      amount: 387000,
      payment_items: [{ id: "p-3", label: "Lalamove", amount: 300000, paid: true, paid_on: "2026-12-11", note: "" }],
      submitted_at: "2026-11-30T08:00:00Z",
      paid_on: "2026-12-02",
      requester_bank: { bank_name: "BRI", account_number: "9988", account_holder: "Budi S" },
    });
    const r2 = baseRow({ id: "2", requester_id: "u1", requester: { full_name: "Budi" }, amount: 250_000 });
    expect(matchesMonth(r1, "2026-11")).toBe(true);
    expect(matchesMonth(r1, "2026-12")).toBe(true);
    expect(matchesMonth(r1, "2026-10")).toBe(false);

    const groups = groupRowsByRequester([r1, r2]);
    expect(groups).toHaveLength(1);
    expect(groups[0].totalAmount).toBe(337_000); // r1 sisa 87rb (387rb - 300rb) + r2 250rb
    expect(groups[0].copyableAccount).toBe("9988");
  });
});

import { describe, expect, it } from "vitest";
import { briefSlotForNow, buildDeptWaBrief, type WaBriefInputs } from "./wa-brief";

const TODAY = "2026-12-17"; // Kamis
const NOW_MORNING = new Date("2026-12-17T01:05:00.000Z"); // 08.05 WIB
const NOW_AFTERNOON = new Date("2026-12-17T09:05:00.000Z"); // 16.05 WIB

function emptyInputs(): WaBriefInputs {
  return {
    flashRows: {
      tasks: [],
      milestones: [],
      programs: [],
      requests: [],
      shipments: [],
      employees: [{ id: "emp-1", full_name: "Athar", dept_code: "CA" }],
    },
    shipments: [],
    assets: [],
    feedback: [],
    leads: [],
    projects: [],
    events: [],
  };
}

describe("briefSlotForNow", () => {
  it("mengenali jendela 08.00–08.45 WIB sebagai morning dan 16.00–16.45 WIB sebagai afternoon", () => {
    expect(briefSlotForNow(new Date("2026-12-17T01:00:00.000Z"))).toEqual({ today: "2026-12-17", slot: "morning" });
    expect(briefSlotForNow(new Date("2026-12-17T01:44:00.000Z"))).toEqual({ today: "2026-12-17", slot: "morning" });
    expect(briefSlotForNow(new Date("2026-12-17T01:45:00.000Z"))).toBeNull();

    expect(briefSlotForNow(new Date("2026-12-17T09:00:00.000Z"))).toEqual({ today: "2026-12-17", slot: "afternoon" });
    expect(briefSlotForNow(new Date("2026-12-17T09:44:00.000Z"))).toEqual({ today: "2026-12-17", slot: "afternoon" });
    expect(briefSlotForNow(new Date("2026-12-17T09:45:00.000Z"))).toBeNull();
    expect(briefSlotForNow(new Date("2026-12-17T05:00:00.000Z"))).toBeNull(); // 12.00 WIB
  });
});

describe("buildDeptWaBrief", () => {
  it("mengembalikan null saat divisi tidak punya tanggungan atau acara apa pun (anti-spam)", () => {
    const res = buildDeptWaBrief({
      deptCode: "CA",
      deptName: "Corporate Affairs",
      slot: "morning",
      today: TODAY,
      now: NOW_MORNING,
      inputs: emptyInputs(),
    });
    expect(res).toBeNull();
  });

  it("Morning Brief memuat lengkap (butuh tindakan, terlambat, hari ini, besok, 2-3 hari, acara), sedangkan Afternoon fokus hari ini & tertunda", () => {
    const inputs = emptyInputs();
    inputs.flashRows.tasks = [
      {
        id: "t-late",
        dept_code: "CA",
        title: "Review draf PKS Aquagrowth Serang yang sangat panjang sekali (18 Desember 2026)",
        deadline: "2026-12-15",
        task_people: [{ employee_id: "emp-1", role: "pic" }],
      },
      {
        id: "t-today",
        dept_code: "CA",
        title: "Kirim surat undangan MoU",
        deadline: "2026-12-17",
        task_people: [{ employee_id: "emp-1", role: "pic" }],
      },
      {
        id: "t-tomorrow",
        dept_code: "CA",
        title: "Persiapan rapat besok",
        deadline: "2026-12-18",
        task_people: [{ employee_id: "emp-1", role: "pic" }],
      },
      {
        id: "t-soon",
        dept_code: "CA",
        title: "Audit dokumen 3 hari lagi",
        deadline: "2026-12-20",
        task_people: [{ employee_id: "emp-1", role: "pic" }],
      },
    ];
    inputs.feedback = [
      { id: "fb-1", number: "MS-2026-011", category: "saran", status_since: "2026-12-17T00:00:00.000Z" },
    ];
    inputs.events = [
      {
        id: "ev-1",
        title: "Townhall Bulanan Crustea",
        starts_at: "2026-12-17T03:00:00.000Z", // 10.00 WIB
        ends_at: null,
        all_day: false,
        location: "Google Meet",
        visibility: "company",
        dept_code: null,
        created_by: "emp-1",
        people: [],
      },
    ];

    const morning = buildDeptWaBrief({
      deptCode: "CA",
      deptName: "Corporate Affairs",
      slot: "morning",
      today: TODAY,
      now: NOW_MORNING,
      inputs,
    });
    expect(morning).not.toBeNull();
    expect(morning!.text).toContain("☀️ *Morning Brief · Corporate Affairs*");
    expect(morning!.text).toContain("⚡ *Butuh Tindakan (1)*");
    expect(morning!.text).toContain("MS-2026-011");
    expect(morning!.text).toContain("🔴 *Terlambat (1)*");
    expect(morning!.text).toContain("(18-12-2026)");
    expect(morning!.text).toContain("🟠 *Hari Ini (1)*");
    expect(morning!.text).toContain("🟡 *Besok (1)*");
    expect(morning!.text).toContain("🟢 *2–3 Hari Lagi (1)*");
    expect(morning!.text).toContain("📅 *Acara Hari Ini (1)*");
    expect(morning!.text).toContain("10.00 — Townhall Bulanan Crustea");

    const afternoon = buildDeptWaBrief({
      deptCode: "CA",
      deptName: "Corporate Affairs",
      slot: "afternoon",
      today: TODAY,
      now: NOW_AFTERNOON,
      inputs,
    });
    expect(afternoon).not.toBeNull();
    expect(afternoon!.text).toContain("🌇 *Afternoon Brief · Corporate Affairs*");
    expect(afternoon!.text).toContain("⚡ *Masih Menunggu Tindakan (1)*");
    expect(afternoon!.text).toContain("🔴 *Terlambat (1)*");
    expect(afternoon!.text).toContain("🟠 *Jatuh Tempo Hari Ini (1)*");
    expect(afternoon!.text).not.toContain("Besok");
    expect(afternoon!.text).not.toContain("2–3 Hari Lagi");
    expect(afternoon!.text).not.toContain("Acara Hari Ini");
  });

  it("Finance Brief menampilkan antrean Quotation SLA 3 jam & approval ongkir tanpa bocor nominal", () => {
    const inputs = emptyInputs();
    inputs.leads = [
      {
        id: "ld-1",
        number: "LD-2026-020",
        customer: "Tambak Udang Rembang",
        stage: "quotation",
        stage_since: "2026-12-16T20:00:00.000Z", // lewat 3 jam
      },
    ];
    inputs.shipments = [
      {
        id: "sh-1",
        number: "K-099",
        purpose: "Kirim EBII",
        stage_since: "2026-12-17T00:00:00.000Z",
        receiver_name: "Pak Nurjai",
        paid_by: "finance",
      },
    ];

    const brief = buildDeptWaBrief({
      deptCode: "FA",
      deptName: "Finance & Accounting",
      slot: "morning",
      today: TODAY,
      now: NOW_MORNING,
      inputs,
    });
    expect(brief).not.toBeNull();
    expect(brief!.text).toContain("LD-2026-020");
    expect(brief!.text).toContain("K-099");
    expect(brief!.text).not.toContain("Rp");
  });

  it("tidak pernah menampilkan item pengajuan pada Brief WA divisi selain Finance (FA)", () => {
    const inputs = emptyInputs();
    inputs.flashRows.requests = [
      {
        id: "req-1",
        number: "RB-2026-0029",
        kind: "reimburse",
        title: "Penginapan Banjarnegara",
        status: "submitted",
        dept_code: "TO",
        requester_id: "emp-to",
        amount: 450_000,
        sla_due: "2026-12-17",
        status_since: "2026-12-16T08:00:00.000Z",
        submitted_at: "2026-12-16T08:00:00.000Z",
        paid_on: null,
        assigner_id: null,
        st_number: null,
        created_at: "2026-12-16T08:00:00.000Z",
        data: {},
      },
      {
        id: "req-2",
        number: "PR-2026-0010",
        kind: "procurement",
        title: "Pengadaan sensor kualitas air",
        status: "head_approved",
        dept_code: "TO",
        requester_id: "emp-to",
        amount: 2_000_000,
        sla_due: "2026-12-17",
        status_since: "2026-12-16T08:00:00.000Z",
        submitted_at: "2026-12-16T08:00:00.000Z",
        paid_on: null,
        assigner_id: null,
        st_number: null,
        created_at: "2026-12-16T08:00:00.000Z",
        data: {},
      },
    ];

    const toBrief = buildDeptWaBrief({
      deptCode: "TO",
      deptName: "TechOps",
      slot: "morning",
      today: TODAY,
      now: NOW_MORNING,
      inputs,
    });
    expect(toBrief).toBeNull();

    const faBrief = buildDeptWaBrief({
      deptCode: "FA",
      deptName: "Finance & Accounting",
      slot: "morning",
      today: TODAY,
      now: NOW_MORNING,
      inputs,
    });
    expect(faBrief).not.toBeNull();
    expect(faBrief!.text).toContain("RB-2026-0029");
  });
});

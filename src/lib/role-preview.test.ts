import { describe, expect, it } from "vitest";
import type { Employee } from "@/lib/auth";
import { applyPreviewRole, parsePreviewRole, PREVIEW_ROLES } from "@/lib/role-preview";

const ADMIN_USER: Employee = {
  id: "emp-admin",
  email: "admin@crustea.id",
  full_name: "Athar",
  dept_code: "CA",
  job_title: "Head of Corporate Affairs",
  emp_status: "PKWTT",
  app_role: "admin",
  ats_required: false,
};

describe("role-preview", () => {
  it("mengenali seluruh preset peran yang diminta (TechOps, BDS, AQ, Finance, MGT)", () => {
    const keys = PREVIEW_ROLES.map((r) => r.key);
    expect(keys).toEqual([
      "to_staff",
      "to_head",
      "bds_staff",
      "bds_head",
      "aq_staff",
      "aq_head",
      "fa_staff",
      "fa_head",
      "mgt_ceo",
    ]);
    expect(parsePreviewRole("to_staff")?.dept_code).toBe("TO");
    expect(parsePreviewRole("bds_head")?.app_role).toBe("head");
    expect(parsePreviewRole("aq_staff")?.dept_code).toBe("AQ");
    expect(parsePreviewRole("fa_head")?.dept_code).toBe("FA");
    expect(parsePreviewRole("mgt_ceo")?.app_role).toBe("ceo");
    expect(parsePreviewRole("tidak_valid")).toBeNull();
    expect(parsePreviewRole("")).toBeNull();
    expect(parsePreviewRole(null)).toBeNull();
  });

  it("mengubah dept_code dan app_role untuk admin sambil mempertahankan identitas akun", () => {
    const asTo = applyPreviewRole(ADMIN_USER, "to_staff");
    expect(asTo.dept_code).toBe("TO");
    expect(asTo.app_role).toBe("staff");
    expect(asTo.id).toBe(ADMIN_USER.id);
    expect(asTo.email).toBe(ADMIN_USER.email);
    expect(asTo.full_name).toBe(ADMIN_USER.full_name);

    const asMgt = applyPreviewRole(ADMIN_USER, "mgt_ceo");
    expect(asMgt.dept_code).toBe("MGT");
    expect(asMgt.app_role).toBe("ceo");
  });

  it("mengembalikan admin asli bila cookie kosong atau tidak valid", () => {
    expect(applyPreviewRole(ADMIN_USER, null)).toEqual(ADMIN_USER);
    expect(applyPreviewRole(ADMIN_USER, "admin")).toEqual(ADMIN_USER);
    expect(applyPreviewRole(ADMIN_USER, "bogus")).toEqual(ADMIN_USER);
  });

  it("menolak pratinjau untuk pengguna non-admin (staff, head, ceo)", () => {
    const staff: Employee = { ...ADMIN_USER, app_role: "staff", dept_code: "TO" };
    const head: Employee = { ...ADMIN_USER, app_role: "head", dept_code: "BDS" };
    const ceo: Employee = { ...ADMIN_USER, app_role: "ceo", dept_code: "MGT" };

    expect(applyPreviewRole(staff, "mgt_ceo")).toEqual(staff);
    expect(applyPreviewRole(head, "fa_head")).toEqual(head);
    expect(applyPreviewRole(ceo, "aq_staff")).toEqual(ceo);
  });
});

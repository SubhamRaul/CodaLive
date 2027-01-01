import assert from "node:assert/strict";
import test from "node:test";
import { canCreateInterview, hasCompanyRole } from "../server/services/permissions";

const company = { _id: "company-a", status: "active" } as const;
const admin = {
  companyId: company._id,
  userId: "alice",
  role: "company_admin",
  status: "approved",
} as const;

test("an approved role applies only to its user and company", () => {
  const otherCompany = { ...company, _id: "company-b" };
  assert.equal(hasCompanyRole("alice", "company_admin", company, admin), true);
  assert.equal(hasCompanyRole("alice", "company_admin", otherCompany, admin), false);
  assert.equal(hasCompanyRole("bob", "company_admin", company, admin), false);
});

test("both roles can create interviews while keeping their distinct roles", () => {
  const interviewer = { ...admin, role: "interviewer" } as const;
  assert.equal(canCreateInterview("alice", company, admin), true);
  assert.equal(canCreateInterview("alice", company, interviewer), true);
  assert.equal(hasCompanyRole("alice", "interviewer", company, interviewer), true);
  assert.equal(hasCompanyRole("alice", "company_admin", company, interviewer), false);
  assert.equal(hasCompanyRole("alice", "interviewer", company, admin), false);
});

test("interview creation requires approval for this user and active company", () => {
  assert.equal(canCreateInterview("alice", company, null), false);
  assert.equal(canCreateInterview("bob", company, admin), false);
  const other = { ...company, _id: "company-b" };
  assert.equal(canCreateInterview("alice", other, admin), false);
  const pending = { ...company, status: "pending" } as const;
  assert.equal(canCreateInterview("alice", pending, admin), false);
  for (const status of ["pending", "rejected", "revoked"] as const) {
    assert.equal(canCreateInterview("alice", company, { ...admin, status }), false);
  }
});

test("a missing or inactive company blocks an approved member", () => {
  assert.equal(hasCompanyRole("alice", "company_admin", null, admin), false);
  for (const status of ["pending", "rejected"] as const) {
    const inactive = { ...company, status };
    assert.equal(hasCompanyRole("alice", "company_admin", inactive, admin), false);
  }
});

test("a missing, pending, rejected or revoked membership grants no access", () => {
  assert.equal(hasCompanyRole("alice", "company_admin", company, null), false);
  for (const status of ["pending", "rejected", "revoked"] as const) {
    const membership = { ...admin, status };
    assert.equal(hasCompanyRole("alice", "company_admin", company, membership), false);
  }
});

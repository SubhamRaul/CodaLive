import type { CompanyRecord, MembershipRecord } from "../db/mongo";

type Company = Pick<CompanyRecord, "_id" | "status"> | null;
type Membership = Pick<
  MembershipRecord,
  "companyId" | "userId" | "role" | "status"
> | null;

// Use the signed-in user's ID and the role required by the server action.
export function hasCompanyRole(
  userId: string,
  requiredRole: MembershipRecord["role"],
  company: Company,
  membership: Membership,
): boolean {
  return (
    company?.status === "active" &&
    membership?.status === "approved" &&
    membership.companyId === company._id &&
    membership.userId === userId &&
    membership.role === requiredRole
  );
}

export function canCreateInterview(
  userId: string,
  company: Company,
  membership: Membership,
): boolean {
  return (
    hasCompanyRole(userId, "company_admin", company, membership) ||
    hasCompanyRole(userId, "interviewer", company, membership)
  );
}

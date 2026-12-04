import { Role, SystemRole } from "@prisma/client";
import type { AuthUser } from "@/lib/auth/session";
import { z } from "zod";
import { isItDepartmentName, isSuperAdminUser } from "@/lib/auth/role-utils";

/**
 * Checks whether a user can permanently delete employee records.
 * Strictly limited to SUPER_ADMIN, HR_ADMIN, and HR HOD.
 */
export function canDeleteEmployeeRecord(user: AuthUser | null): boolean {
  if (!user || !user.id) return false;
  if (isSuperAdminUser(user)) {
    return true;
  }
  if (user.systemRole === SystemRole.HR_ADMIN) {
    return true;
  }
  const dept = (user.department || "").trim().toLowerCase();
  if (user.systemRole === SystemRole.HOD && (dept === "hr" || dept.includes("human resource") || dept.startsWith("hr"))) {
    return true;
  }
  return false;
}

/**
 * Checks whether a user can edit HR-controlled employee fields
 * (department, role, designation, branch, compensation, manager hierarchy, workEmail, employeeId, etc.).
 */
export function canManageHrEmployeeFields(user: AuthUser | null): boolean {
  if (!user || !user.id) return false;
  if (
    isSuperAdminUser(user) ||
    (user.systemRole === SystemRole.ADMIN && !isItDepartmentName(user.department)) ||
    user.systemRole === SystemRole.HR_ADMIN
  ) {
    return true;
  }
  const dept = (user.department || "").trim().toLowerCase();
  if (user.systemRole === SystemRole.HOD && (dept === "hr" || dept.includes("human resource") || dept.startsWith("hr"))) {
    return true;
  }
  return false;
}

export const HR_CONTROLLED_FIELD_NAMES = [
  "firstName",
  "middleName",
  "lastName",
  "employeeId",
  "department",
  "systemRole",
  "role",
  "designation",
  "jobTitle",
  "branch",
  "workEmail",
  "dateOfJoining",
  "dateOfBirth",
  "gender",
  "nationality",
  "maritalStatus",
  "status",
  "employmentType",
  "teamLeaderId",
  "reportingManagerId",
  "branchManagerId",
  "monthlyTarget",
  "fixedSalary",
  "variableSalary",
  "salaryEntity",
  "pfApplicable",
  "pfNumber",
  "esicNumber",
  "uanNumber",
  "medicalInsuranceNumber",
  "bankAccountNumber",
  "bankName",
  "ifscCode",
  "panNumber",
  "aadhaarNumber",
  "passportNumber",
  "drivingLicenseNumber",
  "leaveBalances",
  "isPasswordSet",
  "passwordHash",
  "visiblePassword",
] as const;

export const selfProfilePatchSchema = z
  .object({
    phone: z.string().max(40).optional().nullable(),
    personalPhone: z.string().max(40).optional().nullable(),
    contactNumber: z.string().max(40).optional().nullable(),
    personalEmail: z
      .string()
      .trim()
      .email("Invalid personal email address")
      .or(z.literal(""))
      .optional()
      .nullable(),
    currentAddress: z.string().max(500).optional().nullable(),
    permanentAddress: z.string().max(500).optional().nullable(),
    emergencyFirstName: z.string().max(80).optional().nullable(),
    emergencyLastName: z.string().max(80).optional().nullable(),
    emergencyNumber: z.string().max(40).optional().nullable(),
    emergencyRelationship: z.string().max(80).optional().nullable(),
    avatarUrl: z.string().max(1000).optional().nullable(),
    passportPhotoUrl: z.string().max(1000).optional().nullable(),
  })
  .strict();

export function findDisallowedSelfEditFields(
  rawBody: Record<string, unknown>,
  existingRecord?: Record<string, unknown>
): string[] {
  const disallowed: string[] = [];

  for (const key of Object.keys(rawBody)) {
    if ((HR_CONTROLLED_FIELD_NAMES as readonly string[]).includes(key)) {
      if (!existingRecord) {
        disallowed.push(key);
        continue;
      }
      const incoming = rawBody[key];
      const existingVal = existingRecord[key];

      const normIncoming =
        incoming instanceof Date
          ? incoming.toISOString().split("T")[0]
          : incoming === undefined || incoming === null
            ? ""
            : String(incoming).trim();
      const normExisting =
        existingVal instanceof Date
          ? existingVal.toISOString().split("T")[0]
          : existingVal === undefined || existingVal === null
            ? ""
            : String(existingVal).trim();

      // Compare dates if ISO timestamp vs YYYY-MM-DD
      const isSameDate =
        (key === "dateOfJoining" || key === "dateOfBirth") &&
        normIncoming.split("T")[0] === normExisting.split("T")[0];

      if (!isSameDate && normIncoming !== normExisting) {
        disallowed.push(key);
      }
    }
  }

  return disallowed;
}

export function extractSafeSelfProfileUpdateData(
  parsed: z.infer<typeof selfProfilePatchSchema>
): Record<string, unknown> {
  const data: Record<string, unknown> = {};

  const resolvedPhone =
    parsed.personalPhone !== undefined
      ? parsed.personalPhone
      : parsed.contactNumber !== undefined
        ? parsed.contactNumber
        : parsed.phone;

  if (resolvedPhone !== undefined) {
    const trimmed = (resolvedPhone || "").trim();
    data.contactNumber = trimmed;
    data.phone = trimmed || null;
  }

  if (parsed.personalEmail !== undefined) {
    data.personalEmail = (parsed.personalEmail || "").trim().toLowerCase();
  }
  if (parsed.currentAddress !== undefined) {
    data.currentAddress = (parsed.currentAddress || "").trim();
  }
  if (parsed.permanentAddress !== undefined) {
    data.permanentAddress = (parsed.permanentAddress || "").trim();
  }
  if (parsed.emergencyFirstName !== undefined) {
    data.emergencyFirstName = (parsed.emergencyFirstName || "").trim();
  }
  if (parsed.emergencyLastName !== undefined) {
    data.emergencyLastName = (parsed.emergencyLastName || "").trim();
  }
  if (parsed.emergencyNumber !== undefined) {
    data.emergencyNumber = (parsed.emergencyNumber || "").trim();
  }
  if (parsed.emergencyRelationship !== undefined) {
    data.emergencyRelationship = (parsed.emergencyRelationship || "").trim();
  }
  if (parsed.avatarUrl !== undefined) {
    data.avatarUrl = parsed.avatarUrl ? parsed.avatarUrl.trim() : null;
  }
  if (parsed.passportPhotoUrl !== undefined) {
    data.passportPhotoUrl = parsed.passportPhotoUrl ? parsed.passportPhotoUrl.trim() : null;
  }

  return data;
}

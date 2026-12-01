import { LifecycleType } from "@prisma/client";
import { db } from "@/lib/db";

export const ONBOARDING_CHECKLIST_TASKS = [
  { title: "Complete Identity & Aadhaar Verification", category: "KYC" },
  { title: "Collect & File Signed Offer Letter & NDA", category: "KYC" },
  { title: "Provision Enterprise Work Email & Portal Access", category: "IT_SETUP" },
  { title: "Issue Workstation Laptop & Security Pass", category: "IT_SETUP" },
  { title: "HRMS Profile & Bank Account Verification", category: "HR_DOCS" },
  { title: "Department HOD & Team Welcome Introduction", category: "ORIENTATION" },
  { title: "Company Policies Review & Acknowledgment", category: "POLICY" },
];

export const EXIT_CHECKLIST_TASKS = [
  { title: "Notice Period Tracking & Last Working Day Confirmation", category: "NOTICE_PERIOD" },
  { title: "Conduct Official HR Exit Interview", category: "HR_EXIT" },
  { title: "Knowledge Transfer (KT) & Client/Project Handover Sign-off", category: "KT_HANDOVER" },
  { title: "Surrender Company Laptop, ID Card & Access Fobs (IT Asset Return)", category: "ASSET_RETURN" },
  { title: "Revoke Enterprise Email, CRM & HRMS Account Access", category: "ACCOUNT_DEACTIVATION" },
  { title: "Accounts Full & Final (F&F) Settlement Clearance", category: "FULL_AND_FINAL" },
  { title: "Issue Formal Relieving & Experience Letter", category: "HR_EXIT" },
];

/**
 * Idempotently initializes an Onboarding Checklist for a newly created/imported employee.
 */
export async function ensureOnboardingChecklist(employeeId: string, employeeFullName: string) {
  const existing = await db.employeeChecklist.findFirst({
    where: {
      employeeId,
      type: LifecycleType.ONBOARDING,
    },
    select: { id: true },
  });

  if (existing) return existing.id;

  const created = await db.employeeChecklist.create({
    data: {
      employeeId,
      type: LifecycleType.ONBOARDING,
      title: `Onboarding — ${employeeFullName}`,
      progressPercent: 0,
      isCompleted: false,
      tasks: {
        create: ONBOARDING_CHECKLIST_TASKS.map((t) => ({
          title: t.title,
          category: t.category,
          isCompleted: false,
        })),
      },
    },
  });

  return created.id;
}

/**
 * Idempotently initializes an Exit Process Checklist when a Resignation is approved.
 */
export async function ensureExitChecklist(
  employeeId: string,
  employeeFullName: string,
  actualLastWorkingDay?: Date | null
) {
  const existing = await db.employeeChecklist.findFirst({
    where: {
      employeeId,
      type: LifecycleType.EXIT,
    },
    select: { id: true },
  });

  if (existing) return existing.id;

  const created = await db.employeeChecklist.create({
    data: {
      employeeId,
      type: LifecycleType.EXIT,
      title: `Exit Offboarding — ${employeeFullName}`,
      progressPercent: 0,
      isCompleted: false,
      tasks: {
        create: EXIT_CHECKLIST_TASKS.map((t) => ({
          title: t.title,
          category: t.category,
          dueDate: actualLastWorkingDay || null,
          isCompleted: false,
        })),
      },
    },
  });

  return created.id;
}

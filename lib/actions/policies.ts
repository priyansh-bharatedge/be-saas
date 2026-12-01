"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { isHrAdminRole } from "@/lib/auth/rbac";
import { PolicyStatus, Role, NotificationType } from "@prisma/client";
import { createNotification, notifyAllUsers } from "@/lib/actions/notifications";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface SerializedPolicy {
  id: string;
  title: string;
  category: string;
  targetDepartment: string;
  content: string;
  documentUrl: string | null;
  effectiveDate: string; // YYYY-MM-DD
  status: PolicyStatus;
  createdBy: string | null;
  updatedAt: string;
  isAcknowledgedByMe: boolean;
  acknowledgedAtByMe: string | null;
  acknowledgedCount: number;
  targetedCount: number;
}

export interface PolicyAcknowledgmentReportData {
  policyId: string;
  policyTitle: string;
  targetDepartment: string;
  totalTargeted: number;
  acknowledgedCount: number;
  pendingCount: number;
  percentage: number;
  acknowledgedList: {
    employeeDbId: string;
    employeeId: string;
    name: string;
    department: string;
    designation: string;
    workEmail: string;
    acknowledgedAt: string;
  }[];
  pendingList: {
    employeeDbId: string;
    employeeId: string;
    name: string;
    department: string;
    designation: string;
    workEmail: string;
  }[];
}

const KNOWN_DEPARTMENTS = [
  "Sales",
  "Account",
  "Legal",
  "Operation",
  "Quality",
  "IT",
  "HR",
  "Executive Management",
];

function doesPolicyTargetDepartment(
  targetDepartment: string | null | undefined,
  employeeDepartment: string | null | undefined
): boolean {
  const target = (targetDepartment || "ALL").trim();
  if (!target || target.toUpperCase() === "ALL") return true;

  const empDept = (employeeDepartment || "").trim().toLowerCase();
  if (!empDept) return false;

  const targetLower = target.toLowerCase();
  if (targetLower === "other") {
    return (
      empDept === "other" ||
      !KNOWN_DEPARTMENTS.some((d) => empDept.includes(d.toLowerCase()))
    );
  }

  return empDept === targetLower || empDept.includes(targetLower);
}

/**
 * Retrieves company policies scoped by targetDepartment (All or specific department)
 * along with per-user acknowledgment status and HR organization acknowledgment metrics.
 */
export async function getCompanyPoliciesAction(
  params: {
    category?: string;
    search?: string;
    targetDepartment?: string;
  } = {}
): Promise<
  ActionResult<{
    policies: SerializedPolicy[];
    categories: string[];
    isHRAdmin: boolean;
    employeeDepartment: string;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const isHRAdmin = isHrAdminRole(user);
    const { category = "ALL", search = "", targetDepartment = "ALL" } = params;

    const currentEmployee = await db.employee.findFirst({
      where: {
        OR: [{ id: user.id }, { workEmail: user.email || "" }],
      },
      select: { id: true, department: true },
    });

    const employeeDept = currentEmployee?.department || user.department || "";

    const where: Record<string, unknown> = {};
    if (!isHRAdmin) {
      where.status = PolicyStatus.PUBLISHED;
    }
    if (category && category !== "ALL") {
      where.category = category;
    }
    if (targetDepartment && targetDepartment !== "ALL") {
      where.targetDepartment = targetDepartment;
    }
    if (search.trim()) {
      const q = search.trim();
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { content: { contains: q, mode: "insensitive" } },
        { category: { contains: q, mode: "insensitive" } },
      ];
    }

    const [rawPolicies, allDistinctCategories, activeEmployees] = await Promise.all([
      db.companyPolicy.findMany({
        where,
        orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }],
        include: {
          acknowledgments: {
            select: {
              employeeId: true,
              acknowledgedAt: true,
            },
          },
        },
      }),
      db.companyPolicy.findMany({
        select: { category: true },
        distinct: ["category"],
      }),
      db.employee.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, department: true },
      }),
    ]);

    // Filter policies visible to the logged-in user
    const visiblePolicies = isHRAdmin
      ? rawPolicies
      : rawPolicies.filter((p) => doesPolicyTargetDepartment(p.targetDepartment, employeeDept));

    const policies: SerializedPolicy[] = visiblePolicies.map((p) => {
      const targetedEmps = activeEmployees.filter((e) =>
        doesPolicyTargetDepartment(p.targetDepartment, e.department)
      );
      const targetedSet = new Set(targetedEmps.map((e) => e.id));
      const validAcks = (p.acknowledgments || []).filter((a) => targetedSet.has(a.employeeId));
      const myAck = currentEmployee
        ? (p.acknowledgments || []).find((a) => a.employeeId === currentEmployee.id)
        : undefined;

      return {
        id: p.id,
        title: p.title,
        category: p.category,
        targetDepartment: p.targetDepartment || "ALL",
        content: p.content,
        documentUrl: p.documentUrl,
        effectiveDate: p.effectiveDate.toISOString().split("T")[0],
        status: p.status,
        createdBy: p.createdBy,
        updatedAt: p.updatedAt.toISOString().split("T")[0],
        isAcknowledgedByMe: Boolean(myAck),
        acknowledgedAtByMe: myAck ? myAck.acknowledgedAt.toISOString() : null,
        acknowledgedCount: validAcks.length,
        targetedCount: targetedEmps.length,
      };
    });

    const categories = allDistinctCategories.map((c) => c.category);

    return {
      success: true,
      data: {
        policies,
        categories,
        isHRAdmin,
        employeeDepartment: employeeDept,
      },
    };
  } catch (error) {
    console.error("Error fetching company policies:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load company policies.",
    };
  }
}

/**
 * HR Admin creates a new department-targeted or organization-wide policy
 */
export async function createPolicyAction(input: {
  title: string;
  category: string;
  targetDepartment?: string;
  content: string;
  documentUrl?: string;
  effectiveDate: string; // YYYY-MM-DD
}): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user || !isHrAdminRole(user)) {
      return { success: false, error: "Access Denied: Only HR Admins can create company policies." };
    }

    if (!input.title.trim() || !input.content.trim()) {
      return { success: false, error: "Policy title and content are required." };
    }

    const date = new Date(input.effectiveDate);
    date.setUTCHours(0, 0, 0, 0);
    const targetDepartment = (input.targetDepartment || "ALL").trim() || "ALL";

    const policy = await db.companyPolicy.create({
      data: {
        title: input.title.trim(),
        category: input.category.trim() || "General",
        targetDepartment,
        content: input.content.trim(),
        documentUrl: input.documentUrl?.trim() || null,
        effectiveDate: date,
        status: PolicyStatus.PUBLISHED,
        createdBy: user.name || "HR Admin",
      },
    });

    // Notify targeted staff only
    if (targetDepartment.toUpperCase() === "ALL") {
      await notifyAllUsers({
        title: "New Company Policy Published",
        message: `"${policy.title}" has been published under "${policy.category}". Please review and acknowledge compliance.`,
        type: NotificationType.ACTION_REQUIRED,
        actionUrl: "/hrms/policies",
      });
    } else {
      const allActive = await db.employee.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, workEmail: true, department: true },
      });
      const targeted = allActive.filter((e) =>
        doesPolicyTargetDepartment(targetDepartment, e.department)
      );
      await Promise.all(
        targeted.map((emp) =>
          createNotification({
            recipientUserId: emp.id,
            recipientEmail: emp.workEmail,
            title: `New ${targetDepartment} Department Policy`,
            message: `"${policy.title}" has been published for the ${targetDepartment} department. Please review and acknowledge it.`,
            type: NotificationType.ACTION_REQUIRED,
            actionUrl: "/hrms/policies",
          })
        )
      );
    }

    revalidatePath("/hrms/policies");
    return { success: true, data: { id: policy.id } };
  } catch (error) {
    console.error("Error creating company policy:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to publish policy.",
    };
  }
}

/**
 * HR Admin updates an existing company policy
 */
export async function updatePolicyAction(input: {
  id: string;
  title: string;
  category: string;
  targetDepartment?: string;
  content: string;
  documentUrl?: string;
  effectiveDate: string;
  status: PolicyStatus;
}): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user || !isHrAdminRole(user)) {
      return { success: false, error: "Access Denied." };
    }

    const date = new Date(input.effectiveDate);
    date.setUTCHours(0, 0, 0, 0);

    await db.companyPolicy.update({
      where: { id: input.id },
      data: {
        title: input.title.trim(),
        category: input.category.trim(),
        ...(input.targetDepartment
          ? { targetDepartment: input.targetDepartment.trim() }
          : {}),
        content: input.content.trim(),
        documentUrl: input.documentUrl?.trim() || null,
        effectiveDate: date,
        status: input.status,
      },
    });

    revalidatePath("/hrms/policies");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error updating policy:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update policy.",
    };
  }
}

/**
 * Employee acknowledges a targeted company policy
 */
export async function acknowledgePolicyAction(
  policyId: string
): Promise<ActionResult<{ acknowledgedAt: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const employee = await db.employee.findFirst({
      where: { OR: [{ id: user.id }, { workEmail: user.email || "" }] },
      select: { id: true, department: true },
    });
    if (!employee) return { success: false, error: "Employee record not found." };

    const policy = await db.companyPolicy.findUnique({
      where: { id: policyId },
      select: { id: true, targetDepartment: true, status: true },
    });
    if (!policy) return { success: false, error: "Policy not found." };

    const isHRAdmin = isHrAdminRole(user);
    if (!isHRAdmin && !doesPolicyTargetDepartment(policy.targetDepartment, employee.department)) {
      return { success: false, error: "This policy does not belong to your department." };
    }

    const ack = await db.policyAcknowledgment.upsert({
      where: {
        policyId_employeeId: {
          policyId,
          employeeId: employee.id,
        },
      },
      update: {},
      create: {
        policyId,
        employeeId: employee.id,
      },
    });

    revalidatePath("/hrms/policies");
    return {
      success: true,
      data: { acknowledgedAt: ack.acknowledgedAt.toISOString() },
    };
  } catch (error) {
    console.error("Error acknowledging policy:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to acknowledge policy.",
    };
  }
}

/**
 * Retrieves detailed Acknowledgment Report for HR Admin / Super Admin per policy
 */
export async function getPolicyAcknowledgmentReportAction(
  policyId: string
): Promise<ActionResult<PolicyAcknowledgmentReportData>> {
  try {
    const user = await getCurrentUser();
    if (!user || !isHrAdminRole(user)) {
      return { success: false, error: "Access Denied: Only HR Admins can view acknowledgment reports." };
    }

    const policy = await db.companyPolicy.findUnique({
      where: { id: policyId },
      include: {
        acknowledgments: {
          orderBy: { acknowledgedAt: "desc" },
        },
      },
    });
    if (!policy) return { success: false, error: "Policy not found." };

    const activeEmployees = await db.employee.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        department: true,
        designation: true,
        workEmail: true,
      },
      orderBy: [{ department: "asc" }, { firstName: "asc" }],
    });

    const targeted = activeEmployees.filter((e) =>
      doesPolicyTargetDepartment(policy.targetDepartment, e.department)
    );

    const ackMap = new Map(
      policy.acknowledgments.map((a) => [a.employeeId, a.acknowledgedAt])
    );

    const acknowledgedList: PolicyAcknowledgmentReportData["acknowledgedList"] = [];
    const pendingList: PolicyAcknowledgmentReportData["pendingList"] = [];

    for (const emp of targeted) {
      const ackDate = ackMap.get(emp.id);
      if (ackDate) {
        acknowledgedList.push({
          employeeDbId: emp.id,
          employeeId: emp.employeeId,
          name: `${emp.firstName} ${emp.lastName}`,
          department: emp.department,
          designation: emp.designation,
          workEmail: emp.workEmail,
          acknowledgedAt: ackDate.toISOString(),
        });
      } else {
        pendingList.push({
          employeeDbId: emp.id,
          employeeId: emp.employeeId,
          name: `${emp.firstName} ${emp.lastName}`,
          department: emp.department,
          designation: emp.designation,
          workEmail: emp.workEmail,
        });
      }
    }

    const totalTargeted = targeted.length;
    const acknowledgedCount = acknowledgedList.length;
    const pendingCount = pendingList.length;
    const percentage =
      totalTargeted > 0 ? Math.round((acknowledgedCount / totalTargeted) * 100) : 0;

    return {
      success: true,
      data: {
        policyId: policy.id,
        policyTitle: policy.title,
        targetDepartment: policy.targetDepartment,
        totalTargeted,
        acknowledgedCount,
        pendingCount,
        percentage,
        acknowledgedList,
        pendingList,
      },
    };
  } catch (error) {
    console.error("Error generating acknowledgment report:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load acknowledgment report.",
    };
  }
}

/**
 * HR Admin archives a company policy
 */
export async function archivePolicyAction(id: string): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user || !isHrAdminRole(user)) {
      return { success: false, error: "Access Denied." };
    }

    await db.companyPolicy.update({
      where: { id },
      data: { status: PolicyStatus.ARCHIVED },
    });

    revalidatePath("/hrms/policies");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error archiving policy:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to archive policy.",
    };
  }
}

/**
 * HR Admin permanently deletes a company policy
 */
export async function deletePolicyAction(id: string): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user || !isHrAdminRole(user)) {
      return { success: false, error: "Access Denied: Only HR Admins can delete policies." };
    }

    await db.companyPolicy.delete({
      where: { id },
    });

    revalidatePath("/hrms/policies");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error deleting policy:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to delete policy.",
    };
  }
}

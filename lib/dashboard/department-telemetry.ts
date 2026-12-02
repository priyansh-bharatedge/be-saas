import { normalizeDepartmentLabel } from "@/lib/dashboard/org-hierarchy";

export interface EmployeeDepartmentTelemetry {
  category: "SALES" | "OPERATION" | "LEGAL" | "ACCOUNT" | "QUALITY" | "HR" | "GENERAL";
  sales?: {
    targetAmount: number;
    achievedRevenue: number;
    shortfallAmount: number;
    dealsCount: number;
    topService: string | null;
  };
  operation?: {
    totalFiles: number;
    docCollection: number;
    dprPending: number;
    financeReview: number;
    appSubmission: number;
    sentToQuality: number;
  };
  legal?: {
    totalReviewed: number;
    approved: number;
    pending: number;
  };
  account?: {
    totalPayments: number;
    verifiedCount: number;
    unverifiedCount: number;
    verifiedAmount: number;
    pendingAmount: number;
  };
  quality?: {
    totalAudits: number;
    passed: number;
    rejected: number;
    avgScore: number | null;
  };
  hr?: {
    activeStaffCount: number;
    presentTodayCount: number;
    pendingLeaves: number;
    approvedLeaves: number;
  };
}

export interface TelemetryOperationInput {
  id: string;
  stage: string;
  internalStage: string;
  status: string;
  qualityScore: number | null;
  assignedTlId: string | null;
  assignedTmId: string | null;
  caCs1Id: string | null;
  caCs2Id: string | null;
  assignedEmployeeIds: string[];
}

export interface TelemetryDealInput {
  id: string;
  internalLegalStatus?: string | null;
  isQualityPassed?: boolean;
  accountsStatus?: string | null;
  assignedEmployeeId?: string | null;
  partnerBdmId?: string | null;
  services?: Array<{ serviceName: string; totalPrice: unknown }>;
}

export interface TelemetryPaymentInput {
  id: string;
  amount: unknown;
  status: string;
  verifiedById?: string | null;
}

export interface TelemetryLeaveInput {
  id: string;
  finalStatus: string;
}

export function resolveTelemetryCategory(
  department?: string | null,
  designation?: string | null
): EmployeeDepartmentTelemetry["category"] {
  const dept = normalizeDepartmentLabel(department).toLowerCase();
  const desig = (designation || "").toLowerCase();

  if (dept === "sales") return "SALES";
  if (dept === "operation") return "OPERATION";
  if (dept === "legal") return "LEGAL";
  if (dept === "account") return "ACCOUNT";
  if (dept === "quality") return "QUALITY";
  if (dept === "hr") return "HR";

  if (desig.includes("legal")) return "LEGAL";
  if (desig.includes("account") || desig.includes("finance")) return "ACCOUNT";
  if (desig.includes("quality") || desig.includes("qa")) return "QUALITY";
  if (desig.includes("hr")) return "HR";
  if (desig.includes("operat") || desig.includes("ops")) return "OPERATION";
  if (desig.includes("sales") || desig.includes("bdm")) return "SALES";
  return "GENERAL";
}

/**
 * Computes department-specific telemetry for an employee or subordinate scope set.
 */
export function buildEmployeeDepartmentTelemetry(params: {
  employeeIds: Set<string>;
  department?: string | null;
  designation?: string | null;
  salesTarget?: number;
  salesAchieved?: number;
  salesDealsCount?: number;
  topService?: string | null;
  operations: TelemetryOperationInput[];
  deals: TelemetryDealInput[];
  payments: TelemetryPaymentInput[];
  leaves: TelemetryLeaveInput[];
  totalActiveStaff: number;
  totalPresentToday: number;
}): EmployeeDepartmentTelemetry {
  const {
    employeeIds,
    department,
    designation,
    salesTarget = 0,
    salesAchieved = 0,
    salesDealsCount = 0,
    topService = null,
    operations,
    deals,
    payments,
    leaves,
    totalActiveStaff,
    totalPresentToday,
  } = params;

  const category = resolveTelemetryCategory(department, designation);

  if (category === "SALES") {
    return {
      category,
      sales: {
        targetAmount: Math.round(salesTarget),
        achievedRevenue: Math.round(salesAchieved),
        shortfallAmount: Math.max(0, Math.round(salesTarget - salesAchieved)),
        dealsCount: Math.round(salesDealsCount * 10) / 10,
        topService,
      },
    };
  }

  if (category === "OPERATION") {
    const matchedOps = operations.filter(
      (op) =>
        (op.assignedTmId && employeeIds.has(op.assignedTmId)) ||
        (op.assignedTlId && employeeIds.has(op.assignedTlId)) ||
        (op.caCs1Id && employeeIds.has(op.caCs1Id)) ||
        (op.caCs2Id && employeeIds.has(op.caCs2Id)) ||
        op.assignedEmployeeIds.some((id) => employeeIds.has(id))
    );
    // For HOD/unassigned scopes with zero explicit ops assigned directly to the HOD id, count dept-wide ops if matched is 0
    const scopedOps = matchedOps.length > 0 ? matchedOps : operations;

    let docCollection = 0;
    let dprPending = 0;
    let financeReview = 0;
    let appSubmission = 0;
    let sentToQuality = 0;

    for (const op of scopedOps) {
      const stageLower = (op.internalStage || "").toLowerCase();
      if (op.stage === "QUALITY" || stageLower.includes("quality")) {
        sentToQuality += 1;
      } else if (stageLower.includes("doc")) {
        docCollection += 1;
      } else if (stageLower.includes("dpr")) {
        dprPending += 1;
      } else if (stageLower.includes("finance") || stageLower.includes("ca") || stageLower.includes("compliance")) {
        financeReview += 1;
      } else if (stageLower.includes("app") || stageLower.includes("submit")) {
        appSubmission += 1;
      }
    }

    return {
      category,
      operation: {
        totalFiles: scopedOps.length,
        docCollection,
        dprPending,
        financeReview,
        appSubmission,
        sentToQuality,
      },
    };
  }

  if (category === "LEGAL") {
    const approved = deals.filter((d) =>
      ["RECEIVED", "EXECUTED"].includes((d.internalLegalStatus || "").toUpperCase())
    ).length;
    const pending = deals.filter((d) =>
      ["PENDING", "UNDER_REVIEW", "IN_PROGRESS", "DRAFTED", "SENT"].includes(
        (d.internalLegalStatus || "PENDING").toUpperCase()
      )
    ).length;

    return {
      category,
      legal: {
        totalReviewed: deals.length,
        approved,
        pending,
      },
    };
  }

  if (category === "ACCOUNT") {
    const scopedPayments = payments.filter((p) =>
      p.verifiedById ? employeeIds.has(p.verifiedById) : false
    );
    const effective = scopedPayments.length > 0 ? scopedPayments : payments;
    let verifiedCount = 0;
    let unverifiedCount = 0;
    let verifiedAmount = 0;
    let pendingAmount = 0;
    for (const p of effective) {
      const amt = Number(p.amount || 0);
      if (p.status === "VERIFIED") {
        verifiedCount += 1;
        verifiedAmount += amt;
      } else if (p.status === "UNVERIFIED") {
        unverifiedCount += 1;
        pendingAmount += amt;
      }
    }
    return {
      category,
      account: {
        totalPayments: effective.length,
        verifiedCount,
        unverifiedCount,
        verifiedAmount: Math.round(verifiedAmount),
        pendingAmount: Math.round(pendingAmount),
      },
    };
  }

  if (category === "QUALITY") {
    const qaOps = operations.filter((op) => op.stage === "QUALITY" || op.qualityScore !== null);
    const passed = deals.filter((d) => d.isQualityPassed).length;
    const rejected = qaOps.filter((op) => (op.status || "").toUpperCase() === "REJECTED").length;
    const scores = qaOps
      .map((op) => op.qualityScore)
      .filter((s): s is number => typeof s === "number" && s > 0);
    const avgScore =
      scores.length > 0
        ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
        : null;
    return {
      category,
      quality: {
        totalAudits: Math.max(qaOps.length, passed),
        passed,
        rejected,
        avgScore,
      },
    };
  }

  if (category === "HR") {
    const pendingLeaves = leaves.filter((l) =>
      (l.finalStatus || "").toUpperCase().includes("PENDING")
    ).length;
    const approvedLeaves = leaves.filter(
      (l) => (l.finalStatus || "").toUpperCase() === "APPROVED"
    ).length;
    return {
      category,
      hr: {
        activeStaffCount: totalActiveStaff,
        presentTodayCount: totalPresentToday,
        pendingLeaves,
        approvedLeaves,
      },
    };
  }

  return {
    category: "GENERAL",
    hr: {
      activeStaffCount: totalActiveStaff,
      presentTodayCount: totalPresentToday,
      pendingLeaves: 0,
      approvedLeaves: 0,
    },
  };
}

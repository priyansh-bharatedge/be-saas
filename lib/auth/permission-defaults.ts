import { PermissionDataScope, Role, SystemRole } from "@prisma/client";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { getDashboardDefinition, SYSTEM_DASHBOARDS } from "@/lib/auth/dashboard-registry";

export type PermissionProduct = "CRM" | "HRMS" | "SUPPORT" | "CHAT" | "DASHBOARDS";
export type PermissionAction =
  | "canView"
  | "canCreate"
  | "canEdit"
  | "canDelete"
  | "canApprove"
  | "canImport"
  | "canExport";

export interface ModulePermissionState {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canApprove: boolean;
  canImport: boolean;
  canExport: boolean;
  dataScope: PermissionDataScope;
}

export interface PermissionCatalogModule {
  product: PermissionProduct;
  moduleKey: string;
  label: string;
  description: string;
  href?: string;
  routeBadge?: string;
}

export const PERMISSION_CATALOG: PermissionCatalogModule[] = [
  // CRM Modules
  { product: "CRM", moduleKey: "dashboard", label: "CRM Overview / Telemetry", description: "Sales telemetry, pipeline metrics, and target attainment.", href: "/admin" },
  { product: "CRM", moduleKey: "leads", label: "Leads", description: "Inbound & outbound lead queue, assignment, and conversion.", href: "/crm/leads" },
  { product: "CRM", moduleKey: "prospects", label: "Master Prospects", description: "Prospects spreadsheet tabs, BDM rows, and follow-ups.", href: "/crm/prospects" },
  { product: "CRM", moduleKey: "sales_funnel", label: "Sales Funnel Sheets", description: "Auto-routed daily funnel imports and missed follow-up sheets.", href: "/crm/sales-funnel" },
  { product: "CRM", moduleKey: "sales_reports", label: "Sales Call Reports", description: "Daily call count & talk-time telemetry snapshots.", href: "/crm/sales-reports" },
  { product: "CRM", moduleKey: "quotations", label: "Quotations", description: "Commercial proposals, pricing drafts, and approvals.", href: "/crm/quotations" },
  { product: "CRM", moduleKey: "payment_records", label: "Payment Records", description: "Payment receipts, UTR logs, and accounts verification.", href: "/crm/payment-records" },
  { product: "CRM", moduleKey: "deals", label: "Booked Deals", description: "Closed-won commercial deals and partner split billing.", href: "/crm/deals" },
  { product: "CRM", moduleKey: "clients", label: "Clients", description: "Verified client accounts and contact records.", href: "/crm/clients" },
  { product: "CRM", moduleKey: "companies", label: "Companies", description: "Corporate entities, GSTIN profiles, and company groups.", href: "/crm/companies" },
  { product: "CRM", moduleKey: "services", label: "Services Catalog", description: "Service offerings, SAC codes, and pricing catalog.", href: "/crm/services" },
  { product: "CRM", moduleKey: "operations", label: "Internal Operations", description: "Post-sale execution, Legal handover, and Quality audit workflow.", href: "/crm/operations" },
  { product: "CRM", moduleKey: "tasks", label: "Tasks", description: "Team task delegation, start/end execution tracking, and duration analytics.", href: "/crm/tasks" },
  { product: "CRM", moduleKey: "todo", label: "To-Do", description: "Private personal daily planner and to-do list.", href: "/crm/todo" },
  { product: "CRM", moduleKey: "data_export", label: "Data Export Center", description: "Dynamic multi-module custom export builder, saved templates, and export audit logs.", href: "/export" },

  // HRMS Modules
  { product: "HRMS", moduleKey: "dashboard", label: "HRMS Overview", description: "Workforce summary or personal employee hub.", href: "/hrms" },
  { product: "HRMS", moduleKey: "employees", label: "Employee Directory", description: "Workforce profiles, onboarding, and directory export.", href: "/hrms/directory" },
  { product: "HRMS", moduleKey: "attendance", label: "Attendance & Shifts", description: "Clock-in/out geofence logs and attendance reports.", href: "/hrms/attendance" },
  { product: "HRMS", moduleKey: "shifts", label: "Shifts & Rosters", description: "Office shift schedules, IST clock-in rules, and employee shift assignments.", href: "/hrms/shifts" },
  {
    product: "HRMS",
    moduleKey: "geo_location_exempt",
    label: "Geo-Location Clock-In / Clock-Out Bypass",
    description: "Allow employee to clock in/out without branch GPS or office IP verification.",
    href: "/hrms/attendance",
  },
  { product: "HRMS", moduleKey: "leaves", label: "Leave & Time Off", description: "Leave applications, balances, and TL/HR approvals.", href: "/hrms/leave" },
  { product: "HRMS", moduleKey: "regularization", label: "Attendance Regularization", description: "Missed punch requests and manager review queue.", href: "/hrms/attendance" },
  { product: "HRMS", moduleKey: "payroll", label: "Payroll & Payslips", description: "Salary runs, statutory compliance, and payslips.", href: "/hrms/payroll" },
  { product: "HRMS", moduleKey: "policies", label: "Company Policies", description: "HR policy documents and acknowledgments.", href: "/hrms/policies" },
  { product: "HRMS", moduleKey: "calendar", label: "Holiday Calendar", description: "Branch holiday schedules and company events.", href: "/hrms/calendar" },
  { product: "HRMS", moduleKey: "reimbursements", label: "Reimbursements", description: "Expense claims and finance/HR reimbursement approvals.", href: "/hrms/reimbursements" },
  { product: "HRMS", moduleKey: "resignations", label: "Resignations & Exit", description: "Exit workflows, notice periods, and handover review.", href: "/hrms/resignations" },
  { product: "HRMS", moduleKey: "performance", label: "Performance & Appraisals", description: "KPI evaluations, appraisals, and review cycles.", href: "/hrms/performance" },
  { product: "HRMS", moduleKey: "helpdesk", label: "HR & IT Helpdesk", description: "Internal HR, IT, and admin helpdesk requests.", href: "/hrms/helpdesk" },
  { product: "HRMS", moduleKey: "surveys", label: "Pulse Surveys", description: "Employee engagement surveys and feedback results.", href: "/hrms/surveys" },
  { product: "HRMS", moduleKey: "social_wall", label: "Social Wall & Wishes", description: "Company announcements, birthdays, and celebrations.", href: "/hrms/social" },
  { product: "HRMS", moduleKey: "workflows", label: "Approval Workflows", description: "Multi-stage HRMS workflow automation rules.", href: "/hrms/workflows" },
  { product: "HRMS", moduleKey: "inbox", label: "HR Approvals Inbox", description: "Unified HR pending action inbox.", href: "/hrms/inbox" },

  // Support Desk
  { product: "SUPPORT", moduleKey: "tickets", label: "Support Desk Tickets", description: "Client support tickets, escalations, and QA resolution.", href: "/support" },

  // Team Chat
  { product: "CHAT", moduleKey: "messaging", label: "Team Chat Messaging", description: "Direct messages, channels, and file sharing.", href: "/chat" },

  // System-Wide Dashboards Registry (Auto-populated from SYSTEM_DASHBOARDS)
  ...SYSTEM_DASHBOARDS.map((dash) => ({
    product: "DASHBOARDS" as const,
    moduleKey: dash.moduleKey,
    label: dash.label,
    description: dash.description,
    href: dash.href,
    routeBadge: dash.routeBadge,
  })),
];

/**
 * HARD SECURITY FLOOR (IMMUTABLE):
 * These capabilities are ALWAYS restricted to SUPER_ADMIN regardless of any dynamic role or user override.
 */
export const SUPER_ADMIN_ONLY_CAPABILITIES = [
  "SETTINGS:permissions_manager",
  "ADMIN:ai_agent",
  "CHAT:org_chat_audit",
  "HRMS:employee_passwords",
] as const;

export function isSuperAdminOnlyCapability(product: string, moduleKey: string): boolean {
  const key = `${product.toUpperCase()}:${moduleKey}`;
  return (SUPER_ADMIN_ONLY_CAPABILITIES as readonly string[]).includes(key);
}

const FULL_ALL: ModulePermissionState = {
  canView: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  canApprove: true,
  canImport: true,
  canExport: true,
  dataScope: PermissionDataScope.ALL,
};

const ALL_NO_DELETE: ModulePermissionState = {
  canView: true,
  canCreate: true,
  canEdit: true,
  canDelete: false,
  canApprove: true,
  canImport: true,
  canExport: true,
  dataScope: PermissionDataScope.ALL,
};

const VIEW_ONLY_ALL: ModulePermissionState = {
  canView: true,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  canApprove: false,
  canImport: false,
  canExport: true,
  dataScope: PermissionDataScope.ALL,
};

const VIEW_ONLY_OWN: ModulePermissionState = {
  canView: true,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  canApprove: false,
  canImport: false,
  canExport: false,
  dataScope: PermissionDataScope.OWN,
};

const SELF_SERVICE_WRITE: ModulePermissionState = {
  canView: true,
  canCreate: true,
  canEdit: true,
  canDelete: false,
  canApprove: false,
  canImport: false,
  canExport: false,
  dataScope: PermissionDataScope.OWN,
};

/**
 * Computes the canonical baseline default permission for any (systemRole, department, product, moduleKey).
 * Dynamic RolePermissionOverride and UserPermissionOverride rows layer on top of this default.
 */
export function getDefaultModulePermission(
  systemRole: SystemRole,
  department: string | null | undefined,
  product: PermissionProduct,
  moduleKey: string,
  legacyRole?: Role
): ModulePermissionState {
  const isCanonicalSuperAdmin = isSuperAdminUser({
    role: legacyRole,
    systemRole,
    department,
  });

  // Immutable security floor
  if (isSuperAdminOnlyCapability(product, moduleKey)) {
    return isCanonicalSuperAdmin
      ? { ...FULL_ALL }
      : {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
  }

  // SUPER_ADMIN: Full unrestricted access everywhere
  if (isCanonicalSuperAdmin) {
    return { ...FULL_ALL };
  }

  // Data Export Center defaults to OFF for standard roles; enabled for ADMIN/HOD/HR_ADMIN unless overridden
  if (moduleKey === "data_export") {
    const allowedByDefault =
      systemRole === SystemRole.ADMIN ||
      systemRole === SystemRole.HOD ||
      systemRole === SystemRole.HR_ADMIN;
    return {
      canView: allowedByDefault,
      canCreate: allowedByDefault,
      canEdit: allowedByDefault,
      canDelete: false,
      canApprove: false,
      canImport: false,
      canExport: allowedByDefault,
      dataScope:
        systemRole === SystemRole.ADMIN
          ? PermissionDataScope.ALL
          : systemRole === SystemRole.HOD || systemRole === SystemRole.HR_ADMIN
          ? PermissionDataScope.DEPARTMENT
          : PermissionDataScope.OWN,
    };
  }
  if (product === "HRMS" && moduleKey === "geo_location_exempt") {
    return {
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
      canApprove: false,
      canImport: false,
      canExport: false,
      dataScope: PermissionDataScope.OWN,
    };
  }

  const dept = (department || "").trim().toLowerCase();
  const isHrDept = dept === "hr" || dept.includes("human resource") || dept.startsWith("hr");
  const isSalesDept = dept.includes("sales") || dept.includes("marketing") || dept.includes("lead");
  const isAccountDept = dept.includes("account");
  const isOpsOrLegalDept = dept.includes("operation") || dept.includes("legal");
  const isQualityDept = dept.includes("quality");
  const isItDept = dept.split(/[^a-z0-9]+/).filter(Boolean).includes("it");
  const isQualityOrItDept = isQualityDept || isItDept;

  // System-Wide Dashboards defaults
  if (product === "DASHBOARDS") {
    const dashDef = getDashboardDefinition(moduleKey);
    if (!dashDef || dashDef.superAdminDefaultOnly) {
      return {
        canView: false,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope:
          dashDef?.moduleKey === "super_admin_command"
            ? PermissionDataScope.ALL
            : PermissionDataScope.OWN,
      };
    }
    if (
      dashDef.moduleKey === "operations_handover" &&
      isSalesDept &&
      systemRole !== SystemRole.ADMIN
    ) {
      return {
        canView: false,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope: PermissionDataScope.OWN,
      };
    }
    if (dashDef.moduleKey === "central_hub") {
      return { ...VIEW_ONLY_OWN };
    }
    if (dashDef.linkedModule) {
      const inherited = getDefaultModulePermission(
        systemRole,
        department,
        dashDef.linkedModule.product,
        dashDef.linkedModule.moduleKey,
        legacyRole
      );
      return {
        ...inherited,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: false,
      };
    }
    return { ...VIEW_ONLY_OWN };
  }

  // ADMIN (org-wide management, excluding employee delete which stays HR/Super Admin only)
  if (systemRole === SystemRole.ADMIN) {
    if (product === "HRMS" && moduleKey === "employees") {
      return { ...ALL_NO_DELETE };
    }
    return { ...ALL_NO_DELETE, canDelete: product === "CRM" };
  }

  // HR_ADMIN or HR HOD
  if (systemRole === SystemRole.HR_ADMIN || (systemRole === SystemRole.HOD && isHrDept)) {
    if (product === "HRMS") {
      return { ...FULL_ALL };
    }
    if (product === "CRM") {
      if (moduleKey === "sales_reports") {
        return { ...ALL_NO_DELETE, canDelete: false };
      }
      return {
        canView: true,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: true,
        dataScope: PermissionDataScope.ALL,
      };
    }
    if (product === "SUPPORT") {
      return { ...SELF_SERVICE_WRITE };
    }
    return { ...SELF_SERVICE_WRITE };
  }

  // Department HOD (Sales, Accounts, Operations, Legal, Quality, IT, etc.)
  if (systemRole === SystemRole.HOD) {
    if (product === "CRM") {
      const canManageSalesModules =
        isSalesDept &&
        ["dashboard", "leads", "prospects", "sales_funnel", "sales_reports", "quotations", "deals", "clients", "companies", "services", "tasks", "todo"].includes(moduleKey);
      const canManageAccountModules =
        isAccountDept &&
        ["dashboard", "payment_records", "deals", "clients", "companies", "quotations", "operations", "tasks", "todo"].includes(moduleKey);
      const canManageOpsModules =
        isOpsOrLegalDept &&
        ["dashboard", "operations", "deals", "clients", "companies", "services", "tasks", "todo"].includes(moduleKey);
      const canManageQaModules =
        isQualityOrItDept &&
        ["dashboard", "operations", "clients", "companies", "tasks", "todo"].includes(moduleKey);

      if (canManageSalesModules || canManageAccountModules || canManageOpsModules || canManageQaModules) {
        return {
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: false,
          canApprove: true,
          canImport: true,
          canExport: true,
          dataScope: PermissionDataScope.DEPARTMENT,
        };
      }
      return {
        canView: true,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: true,
        canExport: true,
        dataScope: PermissionDataScope.DEPARTMENT,
      };
    }

    if (product === "HRMS") {
      // Non-HR HODs are strictly scoped to their OWN department in HRMS
      if (["employees"].includes(moduleKey)) {
        // HOD can edit ONLY own personal profile (enforced via profile-policy); cannot create/delete staff
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: true,
          dataScope: PermissionDataScope.DEPARTMENT,
        };
      }
      if (["leaves", "regularization", "performance", "reimbursements", "resignations"].includes(moduleKey)) {
        return {
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: false,
          canApprove: true,
          canImport: false,
          canExport: true,
          dataScope: PermissionDataScope.DEPARTMENT,
        };
      }
      if (moduleKey === "attendance") {
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
          canApprove: true,
          canImport: false,
          canExport: true,
          dataScope: PermissionDataScope.DEPARTMENT,
        };
      }
      if (["workflows", "inbox"].includes(moduleKey)) {
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
      }
      if (["payroll", "policies", "calendar", "shifts"].includes(moduleKey)) {
        return { ...VIEW_ONLY_OWN };
      }
      return { ...SELF_SERVICE_WRITE };
    }

    if (product === "SUPPORT") {
      return {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: false,
        canApprove: isQualityOrItDept,
        canImport: false,
        canExport: true,
        dataScope: isQualityOrItDept ? PermissionDataScope.ALL : PermissionDataScope.DEPARTMENT,
      };
    }

    return { ...SELF_SERVICE_WRITE };
  }

  // BRANCH_MANAGER (sits between HOD and TEAM_LEADER — branch/cluster manager across TLs & TMs)
  if (systemRole === SystemRole.BRANCH_MANAGER) {
    if (isItDept) {
      if (product === "CRM") {
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
      }
      if (product === "HRMS") {
        if (["workflows", "inbox"].includes(moduleKey)) {
          return {
            canView: false,
            canCreate: false,
            canEdit: false,
            canDelete: false,
            canApprove: false,
            canImport: false,
            canExport: false,
            dataScope: PermissionDataScope.OWN,
          };
        }
        if (moduleKey === "employees" || ["payroll", "policies", "calendar", "shifts", "performance", "social_wall", "surveys"].includes(moduleKey)) {
          return {
            ...VIEW_ONLY_OWN,
            canCreate: moduleKey === "social_wall" || moduleKey === "surveys",
            canEdit: moduleKey === "surveys",
          };
        }
        return { ...SELF_SERVICE_WRITE };
      }
      if (product === "SUPPORT") {
        return {
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.DEPARTMENT,
        };
      }
      return { ...SELF_SERVICE_WRITE };
    }

    if (product === "CRM") {
      const canManageSales =
        ["leads", "prospects", "sales_funnel", "sales_reports", "quotations", "deals", "clients", "companies", "operations", "payment_records", "tasks", "todo"].includes(moduleKey);
      return {
        canView: true,
        canCreate: canManageSales,
        canEdit: canManageSales,
        canDelete: false,
        canApprove: true,
        canImport: false,
        canExport: true,
        dataScope: PermissionDataScope.TEAM,
      };
    }
    if (product === "HRMS") {
      if (["employees"].includes(moduleKey)) {
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.TEAM,
        };
      }
      if (["leaves", "regularization", "performance"].includes(moduleKey)) {
        return {
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: false,
          canApprove: true,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.TEAM,
        };
      }
      if (moduleKey === "attendance") {
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
          canApprove: true,
          canImport: false,
          canExport: true,
          dataScope: PermissionDataScope.TEAM,
        };
      }
      if (["workflows", "inbox"].includes(moduleKey)) {
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
      }
      if (["payroll", "policies", "calendar", "shifts"].includes(moduleKey)) {
        return { ...VIEW_ONLY_OWN };
      }
      return { ...SELF_SERVICE_WRITE };
    }
    if (product === "SUPPORT") {
      return {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope: isQualityOrItDept ? PermissionDataScope.DEPARTMENT : PermissionDataScope.TEAM,
      };
    }
    return { ...SELF_SERVICE_WRITE };
  }

  // TEAM_LEADER
  if (systemRole === SystemRole.TEAM_LEADER) {
    if (isItDept) {
      if (product === "CRM") {
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
      }
      if (product === "HRMS") {
        if (["workflows", "inbox"].includes(moduleKey)) {
          return {
            canView: false,
            canCreate: false,
            canEdit: false,
            canDelete: false,
            canApprove: false,
            canImport: false,
            canExport: false,
            dataScope: PermissionDataScope.OWN,
          };
        }
        if (moduleKey === "employees" || ["payroll", "policies", "calendar", "shifts", "performance", "social_wall", "surveys"].includes(moduleKey)) {
          return {
            ...VIEW_ONLY_OWN,
            canCreate: moduleKey === "social_wall" || moduleKey === "surveys",
            canEdit: moduleKey === "surveys",
          };
        }
        return { ...SELF_SERVICE_WRITE };
      }
      if (product === "SUPPORT") {
        return {
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.DEPARTMENT,
        };
      }
      return { ...SELF_SERVICE_WRITE };
    }

    if (product === "CRM") {
      const canLeadWork =
        ["leads", "prospects", "sales_funnel", "sales_reports", "quotations", "deals", "clients", "companies", "operations", "payment_records", "tasks", "todo"].includes(moduleKey);
      return {
        canView: true,
        canCreate: canLeadWork,
        canEdit: canLeadWork,
        canDelete: false,
        canApprove: moduleKey === "operations" && isOpsOrLegalDept,
        canImport: false,
        canExport: true,
        dataScope: PermissionDataScope.TEAM,
      };
    }
    if (product === "HRMS") {
      if (["employees"].includes(moduleKey)) {
        return {
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.TEAM,
        };
      }
      if (["leaves", "regularization", "performance"].includes(moduleKey)) {
        return {
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: false,
          canApprove: true,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.TEAM,
        };
      }
      if (moduleKey === "attendance") {
        return {
          canView: true,
          canCreate: true,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: true,
          dataScope: PermissionDataScope.TEAM,
        };
      }
      if (["workflows", "inbox"].includes(moduleKey)) {
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
      }
      if (["payroll", "policies", "calendar", "shifts"].includes(moduleKey)) {
        return { ...VIEW_ONLY_OWN };
      }
      return { ...SELF_SERVICE_WRITE };
    }
    if (product === "SUPPORT") {
      return {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope: isQualityOrItDept ? PermissionDataScope.DEPARTMENT : PermissionDataScope.TEAM,
      };
    }
    return { ...SELF_SERVICE_WRITE };
  }

  // TEAM_MEMBER (Default Individual Contributor)
  if (isItDept) {
    if (product === "CRM") {
      return {
        canView: false,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope: PermissionDataScope.OWN,
      };
    }
    if (product === "HRMS") {
      if (["workflows", "inbox"].includes(moduleKey)) {
        return {
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
        };
      }
      if (moduleKey === "employees" || ["payroll", "policies", "calendar", "shifts", "performance", "social_wall", "surveys"].includes(moduleKey)) {
        return {
          ...VIEW_ONLY_OWN,
          canCreate: moduleKey === "social_wall" || moduleKey === "surveys",
          canEdit: moduleKey === "surveys",
        };
      }
      return { ...SELF_SERVICE_WRITE };
    }
    if (product === "SUPPORT") {
      return {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope: PermissionDataScope.DEPARTMENT,
      };
    }
    return { ...SELF_SERVICE_WRITE };
  }

  if (product === "CRM") {
    const canWriteCrm =
      ["leads", "prospects", "sales_funnel", "quotations", "payment_records", "deals", "clients", "companies", "todo"].includes(moduleKey);
    const canViewCrm =
      canWriteCrm || ["dashboard", "sales_reports", "services", "operations", "tasks"].includes(moduleKey);
    return {
      canView: canViewCrm,
      canCreate: canWriteCrm,
      canEdit: canWriteCrm || moduleKey === "tasks" || (moduleKey === "operations" && isOpsOrLegalDept),
      canDelete: false,
      canApprove: false,
      canImport: false,
      canExport: false,
      dataScope: PermissionDataScope.OWN,
    };
  }

  if (product === "HRMS") {
    if (["workflows", "inbox"].includes(moduleKey)) {
      return {
        canView: false,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canImport: false,
        canExport: false,
        dataScope: PermissionDataScope.OWN,
      };
    }
    if (moduleKey === "employees") {
      // Can view own card & update own personal phone/address via self-service
      return { ...VIEW_ONLY_OWN };
    }
    if (["payroll", "policies", "calendar", "shifts", "performance", "social_wall", "surveys"].includes(moduleKey)) {
      return {
        ...VIEW_ONLY_OWN,
        canCreate: moduleKey === "social_wall" || moduleKey === "surveys",
        canEdit: moduleKey === "surveys",
      };
    }
    return { ...SELF_SERVICE_WRITE };
  }

  if (product === "SUPPORT") {
    return {
      canView: true,
      canCreate: true,
      canEdit: isQualityOrItDept,
      canDelete: false,
      canApprove: false,
      canImport: false,
      canExport: false,
      dataScope: isQualityOrItDept ? PermissionDataScope.ALL : PermissionDataScope.OWN,
    };
  }

  return { ...SELF_SERVICE_WRITE };
}

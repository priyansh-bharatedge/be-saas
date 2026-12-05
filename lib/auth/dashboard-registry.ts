export type DashboardDomain = "ADMIN" | "PORTAL" | "CRM" | "HRMS" | "SUPPORT";

export type DashboardKey =
  | "super_admin_command"
  | "central_hub"
  | "crm_department"
  | "crm_sales_reports"
  | "hrms_overview"
  | "hrms_attendance"
  | "hrms_payroll"
  | "support_quality"
  | "operations_handover"
  | "accounts_payments";

export interface SystemDashboardDefinition {
  moduleKey: DashboardKey;
  label: string;
  description: string;
  href: string;
  routeBadge: string;
  domain: DashboardDomain;
  extraRoutes?: string[];
  linkedModule?: {
    product: "CRM" | "HRMS" | "SUPPORT" | "CHAT";
    moduleKey: string;
  };
  superAdminDefaultOnly?: boolean;
}

/**
 * Centralized System Dashboard Registry.
 * Any dashboard added here is automatically indexed into PERMISSION_CATALOG,
 * /settings/permissions (DASHBOARDS tab), dynamic Sidebar / Hub navigation, and route guards.
 */
export const SYSTEM_DASHBOARDS: SystemDashboardDefinition[] = [
  {
    moduleKey: "super_admin_command",
    label: "Super Admin Executive Command Center",
    description:
      "Cross-platform executive dashboard covering Sales & Funnel BDM, Financial Overview, Operation Activity, and Workforce Attendance.",
    href: "/admin",
    routeBadge: "/admin",
    domain: "ADMIN",
    superAdminDefaultOnly: true,
  },
  {
    moduleKey: "central_hub",
    label: "Central Hub / Main Portal Dashboard",
    description:
      "Unified enterprise workspace switcher across CRM, HRMS, Support Desk, Team Chat, and authorized dashboards.",
    href: "/portal",
    routeBadge: "/portal",
    domain: "PORTAL",
  },
  {
    moduleKey: "crm_department",
    label: "CRM Department Dashboard",
    description:
      "CRM departmental overview, revenue attainment, booked deals pipeline, and team leaderboard.",
    href: "/crm/dashboard",
    routeBadge: "/crm/dashboard",
    domain: "CRM",
    linkedModule: { product: "CRM", moduleKey: "dashboard" },
  },
  {
    moduleKey: "crm_sales_reports",
    label: "CRM Sales Reports & Analytics Dashboard",
    description:
      "Daily cumulative Sales Talk-Time, call count telemetry snapshots, and monthly leaderboard analytics.",
    href: "/crm/sales-reports",
    routeBadge: "/crm/sales-reports",
    domain: "CRM",
    linkedModule: { product: "CRM", moduleKey: "sales_reports" },
  },
  {
    moduleKey: "hrms_overview",
    label: "HRMS Overview & Workforce Dashboard",
    description:
      "Workforce summary, live online roster, birthday celebrations, and hero time & attendance tracker.",
    href: "/hrms",
    routeBadge: "/hrms",
    domain: "HRMS",
    linkedModule: { product: "HRMS", moduleKey: "dashboard" },
  },
  {
    moduleKey: "hrms_attendance",
    label: "HRMS Attendance & Telemetry Dashboard",
    description:
      "Shift punch logs, idle/tracker stopped minutes, break analytics, and attendance regularization queues.",
    href: "/hrms/attendance",
    routeBadge: "/hrms/attendance",
    domain: "HRMS",
    linkedModule: { product: "HRMS", moduleKey: "attendance" },
  },
  {
    moduleKey: "hrms_payroll",
    label: "HRMS Payroll & Disbursal Dashboard",
    description:
      "Monthly payroll calculation engine, salary rule configuration, and itemized employee payslips.",
    href: "/hrms/payroll",
    routeBadge: "/hrms/payroll",
    domain: "HRMS",
    linkedModule: { product: "HRMS", moduleKey: "payroll" },
  },
  {
    moduleKey: "support_quality",
    label: "Support Desk & Quality Audit Dashboard",
    description:
      "Client support ticket desk, resolution SLAs, and independent Quality compliance audit oversight.",
    href: "/support",
    routeBadge: "/support & /support/quality",
    domain: "SUPPORT",
    extraRoutes: ["/support/quality"],
    linkedModule: { product: "SUPPORT", moduleKey: "tickets" },
  },
  {
    moduleKey: "operations_handover",
    label: "Operations & Legal Handover Dashboard",
    description:
      "Post-sale fulfillment workflows, legal review queues, and quality execution handover pipeline.",
    href: "/crm/operations",
    routeBadge: "/crm/operations",
    domain: "CRM",
    linkedModule: { product: "CRM", moduleKey: "operations" },
  },
  {
    moduleKey: "accounts_payments",
    label: "Accounts & Payment Verification Dashboard",
    description:
      "Dual-entity collections (BSPL / BSAPL), R2 bank slip galleries, and Accounts payment verification queue.",
    href: "/crm/payments",
    routeBadge: "/crm/payments",
    domain: "CRM",
    linkedModule: { product: "CRM", moduleKey: "payment_records" },
  },
];

const DASHBOARD_BY_KEY = new Map<string, SystemDashboardDefinition>(
  SYSTEM_DASHBOARDS.map((d) => [d.moduleKey, d])
);

export function getDashboardDefinition(dashboardKey: string): SystemDashboardDefinition | undefined {
  return DASHBOARD_BY_KEY.get(dashboardKey);
}

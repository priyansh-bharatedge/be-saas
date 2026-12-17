"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Compass,
  Users,
  Clock,
  Calendar,
  CalendarCheck,
  CalendarClock,
  BookText,
  Briefcase,
  GitBranch,
  MessageSquare,
  ShieldCheck,
  ShieldAlert,
  LayoutGrid,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  LayoutDashboard,
  UserPlus,
  Table2,
  FileText,
  FileSpreadsheet,
  IndianRupee,
  Building2,
  Layers,
  ArrowLeftRight,
  TrendingUp,
  Filter,
  Activity,
  Workflow,
  ClipboardCheck,
  ListTodo,
  Inbox,
  Receipt,
  Award,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AuthUser } from "@/lib/auth/session";
import { logoutAction } from "@/lib/auth/actions";
import { unsubscribeDesktopPush } from "@/lib/chat/notification-client";
import MyProfileModal from "@/components/hrms/MyProfileModal";
import { usePermissions } from "@/hooks/usePermissions";
import type { PermissionProduct } from "@/lib/auth/permission-defaults";
import { SYSTEM_DASHBOARDS, type DashboardKey } from "@/lib/auth/dashboard-registry";
import { isSuperAdminUser } from "@/lib/auth/role-utils";

interface SidebarProps {
  user?: AuthUser | null;
}

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  shortcut?: string;
}

interface NavSection {
  section: string;
  items: NavItem[];
}

export function Sidebar({ user }: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null | undefined>(user?.avatarUrl);
  const [profileName, setProfileName] = useState<string | undefined>(user?.name);

  useEffect(() => {
    if (user?.avatarUrl !== undefined) {
      setAvatarUrl(user.avatarUrl);
    }
  }, [user?.avatarUrl]);

  useEffect(() => {
    if (user?.name !== undefined) {
      setProfileName(user.name);
    }
  }, [user?.name]);

  // Sync avatar & name dynamically when updated anywhere across the app
  useEffect(() => {
    const handleAvatarUpdate = (e: Event) => {
      const customEvt = e as CustomEvent<{ employeeId: string; avatarUrl: string | null }>;
      if (customEvt.detail?.employeeId === user?.id) {
        setAvatarUrl(customEvt.detail.avatarUrl);
      }
    };
    const handleProfileUpdate = (e: Event) => {
      const customEvt = e as CustomEvent<{
        employeeId: string;
        name?: string;
        avatarUrl?: string | null;
      }>;
      if (customEvt.detail?.employeeId === user?.id) {
        if (customEvt.detail.name) setProfileName(customEvt.detail.name);
        if (customEvt.detail.avatarUrl !== undefined) setAvatarUrl(customEvt.detail.avatarUrl);
      }
    };
    window.addEventListener("be_avatar_updated", handleAvatarUpdate);
    window.addEventListener("be_profile_updated", handleProfileUpdate);
    return () => {
      window.removeEventListener("be_avatar_updated", handleAvatarUpdate);
      window.removeEventListener("be_profile_updated", handleProfileUpdate);
    };
  }, [user?.id]);

  // Restore collapsed state preference from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem("be_sidebar_collapsed");
      if (saved !== null) {
        setIsCollapsed(saved === "true");
      }
    } catch {
      // Ignore if localStorage unavailable
    }
  }, []);

  const toggleSidebar = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("be_sidebar_collapsed", String(next));
      } catch {
        // Ignore if localStorage unavailable
      }
      return next;
    });
  };

  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const fetchCounts = async () => {
      try {
        const res = await fetch("/api/sidebar/pending-counts", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json && typeof json === "object") {
          setPendingCounts(json);
        }
      } catch {
        // Ignore transient network errors
      }
    };

    fetchCounts();
    const interval = setInterval(fetchCounts, 60_000);
    const onRefresh = () => fetchCounts();
    window.addEventListener("focus", onRefresh);
    window.addEventListener("sidebar-counts-refresh", onRefresh);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("sidebar-counts-refresh", onRefresh);
    };
  }, [user?.id, pathname]);

  const handleLogout = async () => {
    await unsubscribeDesktopPush();
    await logoutAction();
  };

  // Determine active product domain
  const isAdmin = pathname.startsWith("/admin");
  const isCRM = pathname.startsWith("/crm");
  const isHRMS = pathname.startsWith("/hrms");
  const isSupport = pathname.startsWith("/support");
  const isChat = pathname.startsWith("/chat");
  const { can, canViewDashboard, getModule } = usePermissions();

  // Determine user permissions and department
  const userDept = (user?.department || "").toLowerCase();
  const isItDept = userDept.split(/[^a-z0-9]+/).filter(Boolean).includes("it");
  const isSalesDepartment = userDept.includes("sales");
  const isSuperAdmin = isSuperAdminUser(user as any);
  const canViewHierarchy =
    isSuperAdmin ||
    user?.systemRole === "ADMIN" ||
    user?.systemRole === "HOD" ||
    user?.systemRole === "BRANCH_MANAGER" ||
    user?.systemRole === "HR_ADMIN" ||
    (user?.systemRole === "TEAM_LEADER" && !isItDept);
  const isHrAdmin =
    isSuperAdmin ||
    user?.systemRole === "HR_ADMIN" ||
    userDept.includes("hr") ||
    (userDept.includes("human resource") && user?.role === "HRMS");

  const canViewModule = (product: PermissionProduct, moduleKey: string) =>
    isSuperAdmin || can(product, moduleKey, "canView");

  const canSeeDashboard = (dashboardKey: DashboardKey) =>
    isSuperAdmin || canViewDashboard(dashboardKey);

  const getSettingsItems = (): NavItem[] => {
    const items: NavItem[] = [];
    if (
      isSuperAdmin ||
      can("CRM", "data_export", "canView") ||
      can("CRM", "data_export", "canExport")
    ) {
      items.push({
        title: "Export Center",
        href: "/export",
        icon: FileSpreadsheet,
      });
    }
    if (canSeeDashboard("central_hub")) {
      items.push({ title: "Central Hub", href: "/portal", icon: LayoutGrid });
    }
    if (isSuperAdmin) {
      items.push({
        title: "Permissions Manager",
        href: "/settings/permissions",
        icon: ShieldCheck,
      });
    }
    items.push({ title: "Settings", href: "/portal", icon: Settings });
    return items;
  };

  // Appends any dashboards explicitly granted via User-Wise Override outside the active domain menu
  const withGrantedDashboardsSection = (sections: NavSection[]): NavSection[] => {
    if (isSuperAdmin) return sections;
    const existingHrefs = new Set<string>();
    for (const sec of sections) {
      for (const item of sec.items) {
        existingHrefs.add(item.href.split("?")[0]);
      }
    }
    const extraGranted: NavItem[] = SYSTEM_DASHBOARDS.filter((dash) => {
      if (dash.moduleKey === "central_hub" || dash.moduleKey === "super_admin_command") return false;
      const mod = getModule("DASHBOARDS", dash.moduleKey);
      return mod?.source === "USER_OVERRIDE" && canSeeDashboard(dash.moduleKey) && !existingHrefs.has(dash.href);
    }).map((dash) => ({
      title: dash.label
        .replace("Super Admin ", "")
        .replace(" Dashboard", ""),
      href: dash.href,
      icon: LayoutDashboard,
    }));

    if (extraGranted.length === 0) return sections;

    const settingsIdx = sections.findIndex((s) => s.section === "Settings and access");
    const grantedSection: NavSection = {
      section: "Granted Dashboards",
      items: extraGranted,
    };
    if (settingsIdx >= 0) {
      return [
        ...sections.slice(0, settingsIdx),
        grantedSection,
        ...sections.slice(settingsIdx),
      ];
    }
    return [...sections, grantedSection];
  };

  // Dynamic Navigation Sections based strictly on Active Product
  const getNavSections = (): NavSection[] => {
    if (isAdmin) {
      const execItems: NavItem[] = canSeeDashboard("super_admin_command")
        ? [
            { title: "Sales & Funnel BDM", href: "/admin", icon: LayoutDashboard },
            { title: "Financial Overview", href: "/admin?tab=financials", icon: TrendingUp },
            { title: "Operation Activity", href: "/admin?tab=activity", icon: Activity },
            { title: "Workforce Attendance", href: "/admin?tab=attendance", icon: Users },
          ]
        : [];

      const adminCrmItems: NavItem[] = [];
      if (canSeeDashboard("crm_department")) adminCrmItems.push({ title: "Dept Dashboard", href: "/crm/dashboard", icon: LayoutDashboard });
      if (canViewModule("CRM", "leads")) adminCrmItems.push({ title: "Leads", href: "/crm/leads", icon: UserPlus });
      if (canViewModule("CRM", "prospects")) adminCrmItems.push({ title: "Prospects", href: "/crm/prospects", icon: Table2 });
      if (canViewModule("CRM", "sales_funnel")) adminCrmItems.push({ title: "Sales Funnel", href: "/crm/sales-funnel", icon: Filter });
      if (canViewModule("CRM", "quotations")) adminCrmItems.push({ title: "Quotations", href: "/crm/quotations", icon: FileText });
      if (canSeeDashboard("accounts_payments") || canViewModule("CRM", "payment_records")) adminCrmItems.push({ title: "Payment Records", href: "/crm/payments", icon: IndianRupee });
      if (canViewModule("CRM", "deals")) adminCrmItems.push({ title: "Deals", href: "/crm/deals", icon: Briefcase });
      if (canSeeDashboard("operations_handover")) adminCrmItems.push({ title: "Internal Operations", href: "/crm/operations", icon: GitBranch });
      if (canViewModule("CRM", "tasks")) adminCrmItems.push({ title: "Tasks", href: "/crm/tasks", icon: ClipboardCheck });
      if (canViewModule("CRM", "todo")) adminCrmItems.push({ title: "To-Do", href: "/crm/todo", icon: ListTodo });
      if (canSeeDashboard("crm_sales_reports")) adminCrmItems.push({ title: "Sales Reports", href: "/crm/sales-reports", icon: Activity });
      if (canViewModule("CRM", "clients")) adminCrmItems.push({ title: "Clients", href: "/crm/clients", icon: Users });
      if (canViewModule("CRM", "companies")) adminCrmItems.push({ title: "Companies", href: "/crm/companies", icon: Building2 });
      if (canViewModule("CRM", "services")) adminCrmItems.push({ title: "Services", href: "/crm/services", icon: Layers });

      const adminEnterpriseItems: NavItem[] = [];
      if (canSeeDashboard("hrms_overview")) adminEnterpriseItems.push({ title: "HRMS Portal", href: "/hrms", icon: Users });
      if (canSeeDashboard("support_quality")) adminEnterpriseItems.push({ title: "Support Desk", href: "/support", icon: MessageSquare });
      if (canViewModule("CHAT", "messaging")) adminEnterpriseItems.push({ title: "Team Chat", href: "/chat", icon: MessageSquare });

      const adminSections: NavSection[] = [];
      if (execItems.length > 0) adminSections.push({ section: "Executive Command", items: execItems });
      if (adminCrmItems.length > 0) adminSections.push({ section: "CRM Modules", items: adminCrmItems });
      if (adminEnterpriseItems.length > 0) adminSections.push({ section: "Enterprise Modules", items: adminEnterpriseItems });
      adminSections.push({ section: "Settings and access", items: getSettingsItems() });
      return withGrantedDashboardsSection(adminSections);
    }

    if (isCRM) {
      const crmItems: NavItem[] = [];
      if (canSeeDashboard("crm_department")) {
        crmItems.push({
          title: isSuperAdmin ? "Dept Dashboard" : "Dashboard",
          href: "/crm/dashboard",
          icon: LayoutDashboard,
          shortcut: isSuperAdmin ? undefined : "⌘D",
        });
      }
      if (canViewModule("CRM", "leads")) crmItems.push({ title: "Leads", href: "/crm/leads", icon: UserPlus });
      if (canViewModule("CRM", "prospects")) crmItems.push({ title: "Prospects", href: "/crm/prospects", icon: Table2 });
      if (canViewModule("CRM", "sales_funnel")) crmItems.push({ title: "Sales Funnel", href: "/crm/sales-funnel", icon: Filter });
      if (canViewModule("CRM", "quotations")) crmItems.push({ title: "Quotations", href: "/crm/quotations", icon: FileText });
      if (canSeeDashboard("accounts_payments")) crmItems.push({ title: "Payment Records", href: "/crm/payments", icon: IndianRupee });
      if (canViewModule("CRM", "deals")) crmItems.push({ title: "Deals", href: "/crm/deals", icon: Briefcase });

      // Respect explicit Operations Dashboard grants while keeping default isolation for Sales
      if (canSeeDashboard("operations_handover")) {
        crmItems.push({
          title: "Internal Operations",
          href: "/crm/operations",
          icon: GitBranch,
        });
      }
      if (canViewModule("CRM", "tasks")) crmItems.push({ title: "Tasks", href: "/crm/tasks", icon: ClipboardCheck });
      if (canViewModule("CRM", "todo")) crmItems.push({ title: "To-Do", href: "/crm/todo", icon: ListTodo });

      if (canSeeDashboard("crm_sales_reports")) crmItems.push({ title: "Sales Reports", href: "/crm/sales-reports", icon: Activity });
      if (canViewModule("CRM", "clients")) crmItems.push({ title: "Clients", href: "/crm/clients", icon: Users });
      if (canViewModule("CRM", "companies")) crmItems.push({ title: "Companies", href: "/crm/companies", icon: Building2 });
      if (canViewModule("CRM", "services")) crmItems.push({ title: "Services", href: "/crm/services", icon: Layers });

      return withGrantedDashboardsSection([
        {
          section: "CRM Modules",
          items: crmItems,
        },
        {
          section: "Settings and access",
          items: getSettingsItems(),
        },
      ]);
    }

    if (isHRMS) {
      const hrmsItems: NavItem[] = [];
      if (isHrAdmin || can("HRMS", "inbox", "canView")) {
        hrmsItems.push({
          title: "Inbox",
          href: "/hrms/inbox",
          icon: Inbox,
        });
      }
      if (canSeeDashboard("hrms_overview")) hrmsItems.push({ title: "Overview", href: "/hrms", icon: Compass, shortcut: "⌘M" });
      if (canViewModule("HRMS", "social_wall")) hrmsItems.push({ title: "Social Wall", href: "/hrms/social", icon: Award });
      if (canViewModule("HRMS", "employees")) hrmsItems.push({ title: "Directory", href: "/hrms/directory", icon: Users });
      if (canSeeDashboard("hrms_attendance")) hrmsItems.push({ title: "Attendance", href: "/hrms/attendance", icon: Clock });
      if (canViewModule("HRMS", "leaves")) hrmsItems.push({ title: "Leave", href: "/hrms/leave", icon: CalendarCheck });
      if (canViewModule("HRMS", "shifts")) hrmsItems.push({ title: "Shifts", href: "/hrms/shifts", icon: CalendarClock });
      if (canViewModule("HRMS", "reimbursements")) hrmsItems.push({ title: "Reimbursements", href: "/hrms/reimbursements", icon: Receipt });
      if (canViewModule("HRMS", "helpdesk")) hrmsItems.push({ title: "Helpdesk", href: "/hrms/helpdesk", icon: MessageSquare });
      if (canViewModule("HRMS", "performance")) hrmsItems.push({ title: "Performance", href: "/hrms/performance", icon: TrendingUp });
      if (canSeeDashboard("hrms_payroll")) hrmsItems.push({ title: "Payroll", href: "/hrms/payroll", icon: FileText });
      if (canViewModule("HRMS", "resignations")) hrmsItems.push({ title: "Resignations", href: "/hrms/resignations", icon: LogOut });
      if (canViewModule("HRMS", "surveys")) hrmsItems.push({ title: "Surveys", href: "/hrms/surveys", icon: Activity });
      if (canViewModule("HRMS", "calendar")) hrmsItems.push({ title: "Calendar", href: "/hrms/calendar", icon: Calendar });
      if (canViewModule("HRMS", "policies")) hrmsItems.push({ title: "Policies", href: "/hrms/policies", icon: BookText });

      if (isHrAdmin || can("HRMS", "workflows", "canView")) {
        hrmsItems.push({
          title: "Workflows",
          href: "/hrms/workflows",
          icon: Workflow,
        });
      }

      const accessItems: NavItem[] = [];
      if (canViewHierarchy) {
        accessItems.push({
          title: "Team Hierarchy",
          href: "/hrms/departments",
          icon: ShieldAlert,
        });
      }
      accessItems.push(...getSettingsItems());

      return withGrantedDashboardsSection([
        {
          section: "HRMS Modules",
          items: hrmsItems,
        },
        {
          section: "Settings and access",
          items: accessItems,
        },
      ]);
    }

    if (isSupport) {
      const supportItems: NavItem[] = [];
      if (canSeeDashboard("support_quality")) {
        supportItems.push(
          { title: "Overview", href: "/support", icon: Compass },
          { title: "Tickets", href: "/support/tickets", icon: MessageSquare, badge: 2 },
          { title: "Quality Audits", href: "/support/quality", icon: ShieldCheck }
        );
      }

      return withGrantedDashboardsSection([
        {
          section: "Support Desk",
          items: supportItems,
        },
        {
          section: "Settings and access",
          items: getSettingsItems(),
        },
      ]);
    }

    if (isChat) {
      const enterpriseModules: NavItem[] = [];
      if (!isSuperAdmin && (canSeeDashboard("crm_department") || canViewModule("CRM", "leads"))) {
        enterpriseModules.push({
          title: "CRM Suite",
          href: canSeeDashboard("crm_department") ? "/crm/dashboard" : "/crm/leads",
          icon: Briefcase,
        });
      }
      if (canSeeDashboard("hrms_overview")) {
        enterpriseModules.push({ title: "HRMS Portal", href: "/hrms", icon: Users });
      }
      if (canSeeDashboard("support_quality")) {
        enterpriseModules.push({ title: "Support Desk", href: "/support", icon: MessageSquare });
      }

      return withGrantedDashboardsSection([
        {
          section: "Team Messaging",
          items: canViewModule("CHAT", "messaging")
            ? [{ title: "Conversations", href: "/chat", icon: MessageSquare }]
            : [],
        },
        {
          section: "Enterprise Modules",
          items: enterpriseModules,
        },
        {
          section: "Settings and access",
          items: getSettingsItems(),
        },
      ]);
    }

    // Default / Global Fallback (including /settings/permissions)
    const fallbackMain: NavItem[] = [];
    if (canSeeDashboard("central_hub")) {
      fallbackMain.push({ title: "Overview", href: "/portal", icon: Compass });
    }
    if (!isSuperAdmin && (canSeeDashboard("crm_department") || canViewModule("CRM", "leads"))) {
      fallbackMain.push({
        title: "CRM Suite",
        href: canSeeDashboard("crm_department") ? "/crm/dashboard" : "/crm/leads",
        icon: Briefcase,
      });
    }
    if (canSeeDashboard("hrms_overview")) {
      fallbackMain.push({ title: "HRMS Portal", href: "/hrms", icon: Users });
    }
    if (canSeeDashboard("support_quality")) {
      fallbackMain.push({ title: "Support Desk", href: "/support", icon: MessageSquare });
    }

    return withGrantedDashboardsSection([
      {
        section: "Main menu",
        items: fallbackMain,
      },
      {
        section: "Settings and access",
        items: getSettingsItems(),
      },
    ]);
  };

  const navSections = getNavSections();

  // Product Tagline & Code
  const getProductInfo = () => {
    if (isAdmin) return { name: "BharatEdge", sub: "EXECUTIVE HQ", badgeColor: "bg-slate-900/10 text-slate-900 border-slate-300" };
    if (isCRM) return { name: "BharatEdge", sub: "CRM SUITE", badgeColor: "bg-amber-500/10 text-amber-700 border-amber-200" };
    if (isHRMS) return { name: "BharatEdge", sub: "HRMS PORTAL", badgeColor: "bg-sky-500/10 text-sky-700 border-sky-200" };
    if (isSupport) return { name: "BharatEdge", sub: "SUPPORT DESK", badgeColor: "bg-emerald-500/10 text-emerald-700 border-emerald-200" };
    if (isChat) return { name: "BharatEdge", sub: "TEAM CHAT", badgeColor: "bg-[#ACCAD5]/30 text-[#274854] border-[#ACCAD5]/50" };
    return { name: "BharatEdge", sub: "OPERATING OS", badgeColor: "bg-slate-500/10 text-slate-700 border-slate-200" };
  };

  const productInfo = getProductInfo();
  const displayName = profileName || user?.name || "Vimlendu Mishra";
  const displayRole = user?.jobTitle || (user?.role ? `${user.role} Admin` : "Enterprise Admin");
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <aside
      className={cn(
        "shrink-0 bg-white/75 dark:bg-[#0E131F]/80 backdrop-blur-md border-r border-white/50 dark:border-slate-800/70 shadow-[4px_0_24px_rgba(15,23,42,0.03)] dark:shadow-[4px_0_24px_rgba(0,0,0,0.5)] flex flex-col h-full select-none transition-all duration-300 ease-in-out",
        isCollapsed ? "w-[68px]" : "w-60"
      )}
    >
      {/* Top Header: Brand Logo & Functional Collapse / Expand Toggle Button */}
      <div
        className={cn(
          "h-16 flex items-center border-b border-slate-200/50 dark:border-slate-800 shrink-0 transition-all",
          isCollapsed ? "justify-center px-1" : "justify-between px-5"
        )}
      >
        {!isCollapsed ? (
          <>
            <Link
              href="/portal"
              title="BharatEdge Central Hub"
              className="flex items-center min-w-0 group py-1"
            >
              <img
                src="/be-logo.png"
                alt="BharatEdge Logo"
                className="h-8 w-auto max-w-[145px] object-contain group-hover:opacity-90 transition-opacity"
              />
            </Link>

            <button
              type="button"
              onClick={toggleSidebar}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 w-full py-0.5">
            <Link
              href="/portal"
              title="BharatEdge Central Hub"
              className="flex items-center justify-center group"
            >
              <img
                src="/be-logo.png"
                alt="BharatEdge Logo"
                className="w-11 h-auto max-h-6 object-contain group-hover:scale-105 transition-transform"
              />
            </Link>
            <button
              type="button"
              onClick={toggleSidebar}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Navigation Menu Sections (Scrollable) */}
      <div
        className={cn(
          "flex-1 overflow-y-auto space-y-5 scrollbar-none transition-all",
          isCollapsed ? "px-2 py-4" : "px-3.5 py-4"
        )}
      >
        {/* Switch Product Gateway Quick Pill (Only in expanded mode) */}
        {!isCollapsed && (
          <Link
            href="/portal"
            className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/70 border border-slate-200/60 text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-all shadow-2xs group"
          >
            <span className="flex items-center gap-1.5 truncate">
              <ArrowLeftRight className="h-3 w-3 text-slate-400 group-hover:text-amber-600 transition-colors" />
              Switch Product
            </span>
            <span className="text-[9px] font-mono text-slate-400 group-hover:text-slate-700">
              Central Hub ↵
            </span>
          </Link>
        )}

        {navSections.map((group) => (
          <div key={group.section} className="space-y-1">
            {!isCollapsed ? (
              <h4 className="text-[11px] font-medium text-slate-400 px-3 mb-1.5">
                {group.section}
              </h4>
            ) : (
              <div className="w-5 h-px bg-slate-200/80 mx-auto my-2" />
            )}

            <div className="space-y-1">
              {group.items.map((item) => {
                let isActive = false;
                if (item.href.includes("?")) {
                  const [itemPath, itemQuery] = item.href.split("?");
                  const itemParams = new URLSearchParams(itemQuery);
                  const tabParam = itemParams.get("tab");
                  const currentTab = searchParams.get("tab") || (pathname === "/admin" ? "orbital" : null);
                  isActive = pathname === itemPath && currentTab === tabParam;
                } else {
                  const currentTab = searchParams.get("tab");
                  if (item.href === "/admin") {
                    isActive = pathname === "/admin" && (!currentTab || currentTab === "orbital" || currentTab === "funnel");
                  } else {
                    isActive =
                      pathname === item.href ||
                      (item.href !== "/crm" &&
                        item.href !== "/hrms" &&
                        item.href !== "/support" &&
                        item.href !== "/portal" &&
                        pathname.startsWith(item.href + "/"));
                  }
                }
                const Icon = item.icon;
                const rawBadge = pendingCounts[item.href] ?? item.badge;
                const hasBadge =
                  rawBadge !== undefined &&
                  rawBadge !== null &&
                  (typeof rawBadge !== "number" || rawBadge > 0);
                const displayBadge =
                  typeof rawBadge === "number" && rawBadge > 99 ? "99+" : rawBadge;

                if (isCollapsed) {
                  return (
                    <Link
                      key={`${group.section}-${item.title}-${item.href}`}
                      href={item.href}
                      title={hasBadge ? `${item.title} (${rawBadge} pending)` : item.title}
                      className={cn(
                        "relative flex items-center justify-center w-10 h-10 mx-auto rounded-2xl transition-all group",
                        isActive
                          ? "bg-[#18181B] dark:bg-white text-white dark:text-slate-900 font-bold shadow-xs border border-slate-800 dark:border-slate-200"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          isActive ? "text-[#E86C2C]" : "text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200"
                        )}
                      />
                      {hasBadge && (
                        <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#F0944D] ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </Link>
                  );
                }

                return (
                  <Link
                    key={`${group.section}-${item.title}-${item.href}`}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2 rounded-full text-xs font-medium transition-all group",
                      isActive
                        ? "bg-[#18181B] dark:bg-white text-white dark:text-slate-900 font-semibold shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        isActive ? "text-[#E86C2C]" : "text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-200"
                      )}
                    />
                    <span className="truncate">{item.title}</span>

                    {/* Notification badge / count */}
                    {hasBadge && (
                      <span
                        className={cn(
                          "ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0",
                          isActive
                            ? "bg-[#F0944D] text-white"
                            : "bg-orange-50 text-[#D96E24] border border-orange-200/80"
                        )}
                      >
                        {displayBadge}
                      </span>
                    )}

                    {/* Keyboard shortcut badge */}
                    {item.shortcut && (
                      <span className="text-[10px] font-mono text-slate-400 ml-auto shrink-0 opacity-70 group-hover:opacity-100">
                        {item.shortcut}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* User Profile Anchor (Absolute Bottom) */}
      <div
        className={cn(
          "border-t border-slate-200/60 dark:border-slate-800 bg-[#F4F6F8] dark:bg-[#090D15] shrink-0 transition-all",
          isCollapsed ? "p-2.5 flex flex-col items-center gap-2" : "p-3.5"
        )}
      >
        {!isCollapsed ? (
          <>
            <h4 className="text-[11px] font-medium text-slate-400 px-1 mb-2">
              Account
            </h4>

            <div className="flex items-center justify-between p-1.5 rounded-2xl bg-white/70 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700 shadow-2xs">
              <div
                onClick={() => setIsProfileModalOpen(true)}
                className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-90 group/user flex-1"
                title="Click to view & edit your profile"
              >
                <div className="h-8 w-8 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs overflow-hidden border border-white">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    initial
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-slate-100 text-xs truncate leading-tight group-hover/user:text-[#C66318] transition-colors">
                    {displayName}
                  </p>
                  <p className="text-[10px] text-slate-400 truncate leading-tight">
                    {displayRole}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Sign out of session"
                className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              onClick={() => setIsProfileModalOpen(true)}
              title={`${displayName} (${displayRole}) - Click to edit your profile`}
              className="h-9 w-9 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center font-bold text-xs shadow-2xs cursor-pointer overflow-hidden border border-white hover:scale-105 transition-transform"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                initial
              )}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out of session"
              className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {/* My Profile Self-Edit Modal */}
      <MyProfileModal
        open={isProfileModalOpen}
        onOpenChange={setIsProfileModalOpen}
        onSaved={({ name, avatarUrl: nextAvatar }) => {
          setProfileName(name);
          setAvatarUrl(nextAvatar);
        }}
      />
    </aside>
  );
}

export default Sidebar;

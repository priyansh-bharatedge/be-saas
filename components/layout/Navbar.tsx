"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  MessageSquare,
  Search,
  LayoutGrid,
  ChevronRight,
  ChevronDown,
  Clock,
  Users,
  Compass,
  Briefcase,
  ShieldCheck,
  Building2,
  Inbox,
  Workflow,
  Receipt,
  TrendingUp,
  FileText,
  Activity,
  CalendarCheck,
  LayoutDashboard,
  ArrowUpRight,
} from "lucide-react";
import { AuthUser } from "@/lib/auth/session";
import NotificationBell from "@/components/notifications/NotificationBell";
import TopBarChatIcon from "@/components/layout/TopBarChatIcon";
import ThemeToggle from "@/components/layout/ThemeToggle";
import { usePermissions } from "@/hooks/usePermissions";
import { SYSTEM_DASHBOARDS } from "@/lib/auth/dashboard-registry";

interface NavbarProps {
  user?: AuthUser | null;
}

export function Navbar({ user }: NavbarProps) {
  const pathname = usePathname();
  const { canViewDashboard, getModule, isSuperAdmin } = usePermissions();
  const [hubOpen, setHubOpen] = useState(false);
  const hubRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHubOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!hubOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (hubRef.current && !hubRef.current.contains(e.target as Node)) {
        setHubOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHubOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [hubOpen]);

  const authorizedDashboards = SYSTEM_DASHBOARDS.filter((d) =>
    canViewDashboard(d.moduleKey)
  );

  // Generate dynamic breadcrumbs matching reference ("Maham > Schedule")
  const getBreadcrumbs = () => {
    if (pathname.startsWith("/admin")) {
      return { parent: "Executive Hub", title: "Super Admin Command Center", icon: ShieldCheck };
    }
    if (pathname.startsWith("/hrms/inbox")) {
      return { parent: "HRMS", title: "Admin Action Inbox", icon: Inbox };
    }
    if (pathname.startsWith("/hrms/workflows")) {
      return { parent: "HRMS", title: "Workflow Engine", icon: Workflow };
    }
    if (pathname.startsWith("/hrms/reimbursements")) {
      return { parent: "HRMS", title: "Reimbursements & Claims", icon: Receipt };
    }
    if (pathname.startsWith("/hrms/performance")) {
      return { parent: "HRMS", title: "Performance Appraisals", icon: TrendingUp };
    }
    if (pathname.startsWith("/hrms/payroll")) {
      return { parent: "HRMS", title: "Payroll & Salaries", icon: FileText };
    }
    if (pathname.startsWith("/hrms/helpdesk")) {
      return { parent: "HRMS", title: "Helpdesk Support", icon: MessageSquare };
    }
    if (pathname.startsWith("/hrms/surveys")) {
      return { parent: "HRMS", title: "Employee Surveys", icon: Activity };
    }
    if (pathname.startsWith("/hrms/resignations")) {
      return { parent: "HRMS", title: "Resignations & Exit", icon: Users };
    }
    if (pathname.startsWith("/hrms/lifecycle")) {
      return { parent: "HRMS", title: "Lifecycle Checklists", icon: ShieldCheck };
    }
    if (pathname.startsWith("/hrms/leave")) {
      return { parent: "HRMS", title: "Leave", icon: CalendarCheck };
    }
    if (pathname.startsWith("/hrms/directory/new")) {
      return { parent: "HRMS", title: "New Employee", icon: Users };
    }
    if (pathname.startsWith("/hrms/directory")) {
      return { parent: "HRMS", title: "Employee Directory", icon: Users };
    }
    if (pathname.startsWith("/hrms/attendance")) {
      return { parent: "HRMS", title: "Attendance & Logs", icon: Clock };
    }
    if (pathname.startsWith("/hrms/social")) {
      return { parent: "HRMS", title: "Social Wall", icon: Users };
    }
    if (pathname.startsWith("/hrms/calendar")) {
      return { parent: "HRMS", title: "Company Calendar", icon: CalendarCheck };
    }
    if (pathname.startsWith("/hrms/policies")) {
      return { parent: "HRMS", title: "Company Policies", icon: FileText };
    }
    if (pathname.startsWith("/hrms/departments")) {
      return { parent: "HRMS", title: "Department Access", icon: ShieldCheck };
    }
    if (pathname.startsWith("/hrms")) {
      return { parent: "HRMS", title: "Overview", icon: Compass };
    }
    if (pathname.startsWith("/crm/deals")) {
      return { parent: "CRM", title: "Deal Pipelines", icon: Briefcase };
    }
    if (pathname.startsWith("/crm/leads")) {
      return { parent: "CRM", title: "Leads Registry", icon: Building2 };
    }
    if (pathname.startsWith("/crm/prospects")) {
      return { parent: "CRM", title: "Prospect Master Sheets", icon: Building2 };
    }
    if (pathname.startsWith("/crm/sales-funnel")) {
      return { parent: "CRM", title: "Sales Funnel", icon: Activity };
    }
    if (pathname.startsWith("/crm/quotations")) {
      return { parent: "CRM", title: "Quotations Engine", icon: Briefcase };
    }
    if (pathname.startsWith("/crm/payments")) {
      return { parent: "CRM", title: "Payment Records", icon: Briefcase };
    }
    if (pathname.startsWith("/crm/operations")) {
      return { parent: "CRM", title: "Internal Operations", icon: Briefcase };
    }
    if (pathname.startsWith("/crm/clients")) {
      return { parent: "CRM", title: "Clients Directory", icon: Users };
    }
    if (pathname.startsWith("/crm/companies")) {
      return { parent: "CRM", title: "Companies Directory", icon: Building2 };
    }
    if (pathname.startsWith("/crm/services")) {
      return { parent: "CRM", title: "Services Catalog", icon: Briefcase };
    }
    if (pathname.startsWith("/crm/sales-reports")) {
      return { parent: "CRM", title: "Sales Call & TT Reports", icon: Activity };
    }
    if (pathname.startsWith("/crm/tasks")) {
      return { parent: "CRM", title: "Tasks", icon: Activity };
    }
    if (pathname.startsWith("/crm/todo")) {
      return { parent: "CRM", title: "To-Do", icon: Activity };
    }
    if (pathname.startsWith("/crm/workflows")) {
      return { parent: "CRM", title: "Sales Workflows", icon: Briefcase };
    }
    if (pathname.startsWith("/crm")) {
      return { parent: "CRM", title: "Overview", icon: Compass };
    }
    if (pathname.startsWith("/support/tickets")) {
      return { parent: "Support", title: "Ticket Management", icon: MessageSquare };
    }
    if (pathname.startsWith("/support/quality")) {
      return { parent: "Support", title: "Quality Audit Desk", icon: ShieldCheck };
    }
    if (pathname.startsWith("/support")) {
      return { parent: "Support", title: "Overview", icon: Compass };
    }
    if (pathname.startsWith("/chat")) {
      return { parent: "Team Chat", title: "Internal Messaging", icon: MessageSquare };
    }
    return { parent: "BharatEdge", title: "Operations", icon: Compass };
  };

  const crumb = getBreadcrumbs();
  const Icon = crumb.icon;

  return (
    <header className="sticky top-0 z-50 h-16 px-6 sm:px-8 border-b border-white/50 dark:border-slate-800/70 flex items-center justify-between shrink-0 bg-white/75 dark:bg-[#0E131F]/80 backdrop-blur-md select-none transition-colors">
      {/* Breadcrumbs on Left (matching reference: Maham > Schedule) */}
      <div className="flex items-center gap-2 text-xs">
        <span className="text-slate-400 dark:text-slate-500 font-medium">{crumb.parent}</span>
        <ChevronRight className="h-3 w-3 text-slate-300 dark:text-slate-600" />
        <span className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
          <Icon className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
          <span>{crumb.title}</span>
        </span>
      </div>

      {/* Quick Action Icons on Right */}
      <div className="flex items-center gap-2">
        {/* Search Action */}
        <button
          type="button"
          aria-label="Search"
          className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
        >
          <Search className="h-4 w-4" />
        </button>

        {/* Global Light / Dark Theme Toggle */}
        <ThemeToggle />

        {/* Message / Team Chat Action with live unread badge */}
        <TopBarChatIcon />

        {/* Notification Bell with Dropdown */}
        <NotificationBell />

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1" />

        {/* Central Hub & Dynamic Switcher Menu */}
        <div ref={hubRef} className="relative">
          <button
            type="button"
            onClick={() => setHubOpen((prev) => !prev)}
            title="Switch Product & Authorized Dashboards"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-2xs transition-all hover:scale-105 active:scale-95 cursor-pointer"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-[#C66318] dark:text-[#F0944D]" />
            <span className="hidden sm:inline">Hub</span>
            <ChevronDown className="h-3 w-3 text-slate-400 hidden sm:inline" />
          </button>

          {hubOpen && (
            <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800 shadow-[0_20px_50px_rgba(15,23,42,0.18)] p-2 z-50">
              <div className="px-2.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Switch Product &amp; Dashboards
                </span>
                <Link
                  href="/portal"
                  onClick={() => setHubOpen(false)}
                  className="text-[11px] font-semibold text-[#C66318] dark:text-[#F0944D] hover:underline flex items-center gap-0.5"
                >
                  Central Hub
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="max-h-80 overflow-y-auto py-1 space-y-0.5">
                {authorizedDashboards.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-slate-400">
                    No dashboards enabled for your account.
                  </p>
                ) : (
                  authorizedDashboards.map((dash) => {
                    const mod = getModule("DASHBOARDS", dash.moduleKey);
                    const isCustomGrant = !isSuperAdmin && mod?.source === "USER_OVERRIDE";
                    return (
                      <Link
                        key={dash.moduleKey}
                        href={dash.href}
                        onClick={() => setHubOpen(false)}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors group"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <LayoutDashboard className="h-3.5 w-3.5 text-[#F0944D] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {dash.label}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 truncate">
                              {dash.routeBadge}
                            </div>
                          </div>
                        </div>
                        {isCustomGrant && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#F0944D]/15 text-[#C66318] border border-[#F0944D]/30 shrink-0">
                            Granted
                          </span>
                        )}
                      </Link>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Navbar;

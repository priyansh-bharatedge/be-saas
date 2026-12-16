"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { PermissionDataScope, SystemRole } from "@prisma/client";
import {
  ShieldCheck,
  Users,
  Layers,
  History,
  Lock,
  RotateCcw,
  Save,
  Search,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  LayoutDashboard,
  ChevronDown,
  X,
  UserCheck,
  Activity,
} from "lucide-react";
import { UserActivityTimeline } from "@/components/admin/UserActivityTimeline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { DEPARTMENTS } from "@/lib/constants/departments";
import type { ModulePermissionState, PermissionProduct } from "@/lib/auth/permission-defaults";

interface MatrixRow {
  product: PermissionProduct;
  moduleKey: string;
  label: string;
  description: string;
  href?: string;
  routeBadge?: string;
  isOverridden: boolean;
  defaultState: ModulePermissionState;
  effective: ModulePermissionState;
}

interface EmployeeOption {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  systemRole: SystemRole;
  branch: string;
  _count?: { permissionOverrides: number };
}

interface UserResolvedRow {
  product: PermissionProduct;
  moduleKey: string;
  label: string;
  description: string;
  href?: string;
  routeBadge?: string;
  source: "SUPER_ADMIN" | "USER_OVERRIDE" | "ROLE_OVERRIDE" | "DEFAULT";
  defaultState: ModulePermissionState;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canApprove: boolean;
  canImport: boolean;
  canExport: boolean;
  dataScope: PermissionDataScope;
}

interface AuditLogEntry {
  id: string;
  targetType: string;
  targetRole?: SystemRole | null;
  targetDepartment?: string | null;
  product: string;
  moduleKey: string;
  actionSummary: string;
  createdAt: string;
  changedBy?: { firstName: string; lastName: string; workEmail: string } | null;
  targetEmployee?: { firstName: string; lastName: string; workEmail: string; employeeId: string } | null;
}

const ROLE_OPTIONS: Array<{ value: SystemRole; label: string }> = [
  { value: SystemRole.TEAM_MEMBER, label: "Team Member (Individual Contributor)" },
  { value: SystemRole.TEAM_LEADER, label: "Team Leader (TL)" },
  { value: SystemRole.BRANCH_MANAGER, label: "Branch Manager (BM)" },
  { value: SystemRole.HOD, label: "Head of Department (HOD)" },
  { value: SystemRole.HR_ADMIN, label: "HR Admin" },
  { value: SystemRole.ADMIN, label: "Admin (Executive Operations)" },
];

const ACTION_COLUMNS: Array<{ key: keyof Omit<ModulePermissionState, "dataScope">; label: string }> = [
  { key: "canView", label: "View" },
  { key: "canCreate", label: "Create" },
  { key: "canEdit", label: "Edit" },
  { key: "canDelete", label: "Delete" },
  { key: "canApprove", label: "Approve" },
  { key: "canImport", label: "Import" },
  { key: "canExport", label: "Export" },
];

export function PermissionsManagerClient() {
  const [activeTab, setActiveTab] = useState<"roles" | "users" | "audit" | "activity">("roles");
  const [productFilter, setProductFilter] = useState<"ALL" | PermissionProduct>("ALL");

  // Role tab state
  const [selectedRole, setSelectedRole] = useState<SystemRole>(SystemRole.TEAM_MEMBER);
  const [selectedDept, setSelectedDept] = useState<string>("*");
  const [roleMatrix, setRoleMatrix] = useState<MatrixRow[]>([]);
  const [dirtyRoleKeys, setDirtyRoleKeys] = useState<Set<string>>(new Set());
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [savingRoles, setSavingRoles] = useState(false);

  // User tab & Particular Person dropdown state
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [allEmployeesDirectory, setAllEmployeesDirectory] = useState<EmployeeOption[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeOption | null>(null);
  const [userRows, setUserRows] = useState<UserResolvedRow[]>([]);
  const [dirtyUserKeys, setDirtyUserKeys] = useState<Set<string>>(new Set());
  const [notifyEmployee, setNotifyEmployee] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [savingUsers, setSavingUsers] = useState(false);

  // Top Particular Person searchable picker state
  const [personDropdownOpen, setPersonDropdownOpen] = useState(false);
  const [personSearchQuery, setPersonSearchQuery] = useState("");
  const personDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!personDropdownOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (personDropdownRef.current && !personDropdownRef.current.contains(e.target as Node)) {
        setPersonDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPersonDropdownOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [personDropdownOpen]);

  // Audit tab state
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const loadRoleMatrix = useCallback(async () => {
    setLoadingRoles(true);
    try {
      const qs = new URLSearchParams({
        systemRole: selectedRole,
        department: selectedDept,
      });
      const res = await fetch(`/api/admin/permissions/roles?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to load role matrix.");
        return;
      }
      setRoleMatrix(json.matrix || []);
      setDirtyRoleKeys(new Set());
    } catch {
      toast.error("Failed to fetch role permissions.");
    } finally {
      setLoadingRoles(false);
    }
  }, [selectedRole, selectedDept]);

  useEffect(() => {
    if (activeTab === "roles") {
      loadRoleMatrix();
    }
  }, [activeTab, loadRoleMatrix]);

  const loadEmployeeDirectory = useCallback(async (query = "") => {
    try {
      const qs = query ? `?q=${encodeURIComponent(query)}` : "";
      const res = await fetch(`/api/admin/permissions/users${qs}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        const list = json.employees || [];
        setEmployees(list);
        if (!query) {
          setAllEmployeesDirectory(list);
        }
      }
    } catch {
      // Ignore transient load failures
    }
  }, []);

  useEffect(() => {
    loadEmployeeDirectory("");
  }, [loadEmployeeDirectory]);

  useEffect(() => {
    if (activeTab === "users") {
      loadEmployeeDirectory(employeeSearch);
    }
  }, [activeTab, employeeSearch, loadEmployeeDirectory]);

  const loadSelectedEmployeePermissions = useCallback(async (empId: string) => {
    setLoadingUsers(true);
    try {
      const res = await fetch(`/api/admin/permissions/users?employeeId=${encodeURIComponent(empId)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to load user permissions.");
        return;
      }
      setUserRows(json.resolved?.list || []);
      setDirtyUserKeys(new Set());
    } catch {
      toast.error("Failed to fetch user permissions.");
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const res = await fetch("/api/admin/permissions/audit", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) {
        setAuditLogs(json.logs || []);
      }
    } catch {
      toast.error("Failed to fetch audit logs.");
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "audit") {
      loadAuditLogs();
    }
  }, [activeTab, loadAuditLogs]);

  const toggleRoleFlag = (
    product: PermissionProduct,
    moduleKey: string,
    field: keyof Omit<ModulePermissionState, "dataScope">
  ) => {
    const key = `${product}:${moduleKey}`;
    setRoleMatrix((prev) =>
      prev.map((row) =>
        row.product === product && row.moduleKey === moduleKey
          ? {
              ...row,
              effective: {
                ...row.effective,
                [field]: !row.effective[field],
              },
            }
          : row
      )
    );
    setDirtyRoleKeys((prev) => new Set(prev).add(key));
  };

  const changeRoleScope = (
    product: PermissionProduct,
    moduleKey: string,
    dataScope: PermissionDataScope
  ) => {
    const key = `${product}:${moduleKey}`;
    setRoleMatrix((prev) =>
      prev.map((row) =>
        row.product === product && row.moduleKey === moduleKey
          ? {
              ...row,
              effective: {
                ...row.effective,
                dataScope,
              },
            }
          : row
      )
    );
    setDirtyRoleKeys((prev) => new Set(prev).add(key));
  };

  const handleSaveRoleOverrides = async () => {
    const itemsToSave = roleMatrix
      .filter((r) => dirtyRoleKeys.has(`${r.product}:${r.moduleKey}`))
      .map((r) => ({
        product: r.product,
        moduleKey: r.moduleKey,
        ...r.effective,
      }));

    if (itemsToSave.length === 0) {
      toast.info("No role permission changes to save.");
      return;
    }

    setSavingRoles(true);
    try {
      const res = await fetch("/api/admin/permissions/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemRole: selectedRole,
          department: selectedDept,
          items: itemsToSave,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to save role permissions.");
        return;
      }
      toast.success(json.message || "Role permissions updated.");
      window.dispatchEvent(new Event("be_permissions_updated"));
      await loadRoleMatrix();
    } catch {
      toast.error("Network error saving role permissions.");
    } finally {
      setSavingRoles(false);
    }
  };

  const handleResetRoleOverride = async (product?: string, moduleKey?: string) => {
    try {
      const qs = new URLSearchParams({
        systemRole: selectedRole,
        department: selectedDept,
      });
      if (product && moduleKey) {
        qs.set("product", product);
        qs.set("moduleKey", moduleKey);
      }
      const res = await fetch(`/api/admin/permissions/roles?${qs.toString()}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to reset role permissions.");
        return;
      }
      toast.success("Reset to canonical default permissions.");
      await loadRoleMatrix();
    } catch {
      toast.error("Failed to reset role permissions.");
    }
  };

  const toggleUserFlag = (
    product: PermissionProduct,
    moduleKey: string,
    field: keyof Omit<ModulePermissionState, "dataScope">
  ) => {
    const key = `${product}:${moduleKey}`;
    setUserRows((prev) =>
      prev.map((row) =>
        row.product === product && row.moduleKey === moduleKey
          ? {
              ...row,
              [field]: !row[field],
              source: "USER_OVERRIDE",
            }
          : row
      )
    );
    setDirtyUserKeys((prev) => new Set(prev).add(key));
  };

  const changeUserScope = (
    product: PermissionProduct,
    moduleKey: string,
    dataScope: PermissionDataScope
  ) => {
    const key = `${product}:${moduleKey}`;
    setUserRows((prev) =>
      prev.map((row) =>
        row.product === product && row.moduleKey === moduleKey
          ? {
              ...row,
              dataScope,
              source: "USER_OVERRIDE",
            }
          : row
      )
    );
    setDirtyUserKeys((prev) => new Set(prev).add(key));
  };

  const handleSaveUserOverrides = async () => {
    if (!selectedEmployee) return;
    const itemsToSave = userRows
      .filter((r) => dirtyUserKeys.has(`${r.product}:${r.moduleKey}`))
      .map((r) => ({
        product: r.product,
        moduleKey: r.moduleKey,
        canView: r.canView,
        canCreate: r.canCreate,
        canEdit: r.canEdit,
        canDelete: r.canDelete,
        canApprove: r.canApprove,
        canImport: r.canImport,
        canExport: r.canExport,
        dataScope: r.dataScope,
      }));

    if (itemsToSave.length === 0) {
      toast.info("No custom user overrides modified.");
      return;
    }

    setSavingUsers(true);
    try {
      const res = await fetch("/api/admin/permissions/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: selectedEmployee.id,
          notifyEmployee,
          items: itemsToSave,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to save user overrides.");
        return;
      }
      toast.success(json.message || "Custom user overrides saved.");
      window.dispatchEvent(new Event("be_permissions_updated"));
      await Promise.all([
        loadSelectedEmployeePermissions(selectedEmployee.id),
        loadEmployeeDirectory(employeeSearch),
      ]);
    } catch {
      toast.error("Network error saving user overrides.");
    } finally {
      setSavingUsers(false);
    }
  };

  const handleResetUserOverride = async (product?: string, moduleKey?: string) => {
    if (!selectedEmployee) return;
    try {
      const qs = new URLSearchParams({ employeeId: selectedEmployee.id });
      if (product && moduleKey) {
        qs.set("product", product);
        qs.set("moduleKey", moduleKey);
      }
      const res = await fetch(`/api/admin/permissions/users?${qs.toString()}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Failed to reset user overrides.");
        return;
      }
      toast.success("User permissions reset to inherited role defaults.");
      await Promise.all([
        loadSelectedEmployeePermissions(selectedEmployee.id),
        loadEmployeeDirectory(employeeSearch),
      ]);
    } catch {
      toast.error("Failed to reset user overrides.");
    }
  };

  const filteredRoleRows = roleMatrix.filter(
    (r) => productFilter === "ALL" || r.product === productFilter
  );

  const filteredUserRows = userRows.filter(
    (r) => productFilter === "ALL" || r.product === productFilter
  );

  const isDashboardsFilter = productFilter === "DASHBOARDS";
  const visibleActionColumns = isDashboardsFilter
    ? ACTION_COLUMNS.filter((c) => c.key === "canView")
    : ACTION_COLUMNS;

  const personDropdownEmployees = allEmployeesDirectory.filter((emp) => {
    const q = personSearchQuery.trim().toLowerCase();
    if (!q) return true;
    const fullName = `${emp.firstName} ${emp.lastName}`.toLowerCase();
    return (
      fullName.includes(q) ||
      emp.employeeId.toLowerCase().includes(q) ||
      emp.workEmail.toLowerCase().includes(q) ||
      emp.department.toLowerCase().includes(q) ||
      emp.branch.toLowerCase().includes(q) ||
      emp.systemRole.toLowerCase().includes(q)
    );
  });

  const handleSelectParticularPerson = (emp: EmployeeOption | null) => {
    setPersonDropdownOpen(false);
    setPersonSearchQuery("");
    if (!emp) {
      setSelectedEmployee(null);
      setUserRows([]);
      setDirtyUserKeys(new Set());
      return;
    }
    setSelectedEmployee(emp);
    loadSelectedEmployeePermissions(emp.id);
  };

  const renderUserOverrideTable = () => {
    if (loadingUsers) {
      return (
        <div className="py-12 text-center text-xs text-slate-400 font-mono">
          Resolving effective permissions...
        </div>
      );
    }

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-separate border-spacing-0 text-xs">
          <thead>
            <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
              <th className="py-2.5 px-3 rounded-l-xl font-semibold">
                {isDashboardsFilter ? "Dashboard" : "Module"}
              </th>
              <th className="py-2.5 px-2.5 font-semibold">Source</th>
              {visibleActionColumns.map((col) => (
                <th key={col.key} className="py-2.5 px-2 font-semibold text-center">
                  {isDashboardsFilter && col.key === "canView"
                    ? "View / Access"
                    : col.label}
                </th>
              ))}
              <th className="py-2.5 px-2.5 font-semibold">
                {isDashboardsFilter ? "Data Scope" : "Scope"}
              </th>
              <th className="py-2.5 px-2.5 rounded-r-xl font-semibold text-right">Reset</th>
            </tr>
          </thead>
          <tbody>
            {filteredUserRows.map((row) => {
              const key = `${row.product}:${row.moduleKey}`;
              const isDirty = dirtyUserKeys.has(key);
              const isDashRow = row.product === "DASHBOARDS";
              return (
                <tr
                  key={key}
                  className={
                    isDirty
                      ? "bg-amber-50/50 dark:bg-amber-950/20"
                      : "hover:bg-white/60 dark:hover:bg-slate-800/40"
                  }
                >
                  <td className="py-2.5 px-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#ACCAD5]/40 text-slate-800">
                        {row.product}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.label}
                      </span>
                      {row.routeBadge && (
                        <span className="px-2 py-0.5 rounded-md font-mono text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                          {row.routeBadge}
                        </span>
                      )}
                    </div>
                    {row.description && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {row.description}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 px-2.5 border-b border-slate-100 dark:border-slate-800 whitespace-nowrap">
                    {row.source === "USER_OVERRIDE" ? (
                      <Badge className="bg-[#F0944D]/15 text-[#C66318] border-[#F0944D]/40 text-[10px]">
                        Custom Override
                      </Badge>
                    ) : row.source === "ROLE_OVERRIDE" ? (
                      <Badge className="bg-sky-50 text-sky-700 border-sky-200 text-[10px]">
                        Inherited (Role)
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-slate-500 text-[10px]">
                        Inherited (Default)
                      </Badge>
                    )}
                  </td>
                  {visibleActionColumns.map((col) => (
                    <td
                      key={col.key}
                      className="py-2.5 px-2 border-b border-slate-100 dark:border-slate-800 text-center"
                    >
                      {isDashRow && col.key !== "canView" ? (
                        <span className="text-slate-300 dark:text-slate-600">—</span>
                      ) : (
                        <input
                          type="checkbox"
                          checked={row[col.key]}
                          onChange={() => toggleUserFlag(row.product, row.moduleKey, col.key)}
                          className="h-4 w-4 rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                        />
                      )}
                    </td>
                  ))}
                  <td className="py-2.5 px-2.5 border-b border-slate-100 dark:border-slate-800">
                    <select
                      value={row.dataScope}
                      onChange={(e) =>
                        changeUserScope(
                          row.product,
                          row.moduleKey,
                          e.target.value as PermissionDataScope
                        )
                      }
                      className="h-7 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                    >
                      <option value={PermissionDataScope.OWN}>OWN</option>
                      <option value={PermissionDataScope.TEAM}>TEAM</option>
                      <option value={PermissionDataScope.BRANCH}>BRANCH</option>
                      <option value={PermissionDataScope.DEPARTMENT}>DEPARTMENT</option>
                      <option value={PermissionDataScope.ALL}>ALL</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-2.5 border-b border-slate-100 dark:border-slate-800 text-right">
                    {row.source === "USER_OVERRIDE" && (
                      <button
                        type="button"
                        onClick={() => handleResetUserOverride(row.product, row.moduleKey)}
                        title="Revert to inherited role default"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-[28px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/90 dark:border-slate-800 shadow-[0_8px_30px_rgba(0,0,0,0.03)] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-[#F0944D] to-[#C66318] text-white flex items-center justify-center shadow-md shrink-0">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-editorial text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Permissions &amp; Access Control Manager
                </h1>
                <Badge className="bg-slate-900 text-white border-0 text-[10px] tracking-wide">
                  SUPER ADMIN ONLY
                </Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
                Dynamically configure role-level defaults and individual user overrides across CRM, HRMS, Support Desk, Team Chat, and System Dashboards.
                Precedence: Super Admin → User Override → Role Override → Default Matrix.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("roles")}
              className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "roles"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-white"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Role-Wise Defaults
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("users")}
              className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "users"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-white"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              User-Wise Overrides
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("audit")}
              className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "audit"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-white"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Audit Log
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("activity")}
              className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === "activity"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-white"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              User Activity
            </button>
          </div>
        </div>

        {/* Hard Security Floor Notice */}
        <div className="mt-4 flex items-center gap-2.5 rounded-2xl bg-[#ACCAD5]/25 dark:bg-slate-800/70 border border-[#ACCAD5]/50 dark:border-slate-700 px-4 py-2.5 text-[11px] text-slate-700 dark:text-slate-300">
          <Lock className="h-3.5 w-3.5 text-[#588594] shrink-0" />
          <span>
            <strong>Immutable Security Floor:</strong> Permissions Manager, Super Admin AI Agent, All-Org Chat Audit, and Employee Password Visibility remain strictly locked to{" "}
            <code className="px-1 py-0.5 rounded bg-white/80 dark:bg-slate-900 font-semibold">SUPER_ADMIN</code> regardless of overrides.
          </span>
        </div>
      </div>

      {/* Product Filter Pills (Shared for Roles & Users Tabs) */}
      {(activeTab === "roles" || activeTab === "users") && (
        <div className="flex flex-wrap items-center gap-2">
          {(["ALL", "CRM", "HRMS", "SUPPORT", "CHAT", "DASHBOARDS"] as const).map((prod) => (
            <button
              key={prod}
              type="button"
              onClick={() => setProductFilter(prod)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                productFilter === prod
                  ? "bg-[#F0944D] text-white shadow-xs"
                  : "bg-white/75 dark:bg-slate-900/75 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:bg-white"
              }`}
            >
              {prod === "DASHBOARDS" && <LayoutDashboard className="h-3.5 w-3.5" />}
              {prod === "ALL" ? "All Modules" : prod}
            </button>
          ))}
        </div>
      )}

      {/* TAB 1: ROLE-WISE MATRIX & DIRECT PARTICULAR PERSON OVERRIDE */}
      {activeTab === "roles" && (
        <div className="rounded-[28px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/90 dark:border-slate-800 shadow-[0_8px_30px_rgba(0,0,0,0.03)] p-6 space-y-5">
          <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 flex-1">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Target System Role
                </label>
                <select
                  value={selectedRole}
                  disabled={Boolean(selectedEmployee)}
                  title={
                    selectedEmployee
                      ? "Clear Particular Person to edit Role-Wide Defaults"
                      : undefined
                  }
                  onChange={(e) => setSelectedRole(e.target.value as SystemRole)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Department Scope Filter
                </label>
                <select
                  value={selectedDept}
                  disabled={Boolean(selectedEmployee)}
                  title={
                    selectedEmployee
                      ? "Clear Particular Person to edit Role-Wide Defaults"
                      : undefined
                  }
                  onChange={(e) => setSelectedDept(e.target.value)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="*">All Departments (* Role-Wide Override)</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>

              {/* Searchable Particular Person / Employee Selector */}
              <div ref={personDropdownRef} className="relative">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Particular Person (Employee)
                </label>
                <div className="mt-1 relative flex items-center">
                  <button
                    type="button"
                    onClick={() => setPersonDropdownOpen((o) => !o)}
                    className={`w-full h-10 px-3 pr-9 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                      selectedEmployee
                        ? "bg-[#FDEFE6]/80 dark:bg-slate-800 border-[#F0944D] text-slate-900 dark:text-white"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <span className="truncate">
                      {selectedEmployee
                        ? `${selectedEmployee.firstName} ${selectedEmployee.lastName} (${selectedEmployee.employeeId})`
                        : "Select Employee / Person (Role-Wide Mode)"}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  </button>
                  {selectedEmployee && (
                    <button
                      type="button"
                      title="Clear employee selection (return to Role-Wide Defaults)"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectParticularPerson(null);
                      }}
                      className="absolute right-8 p-1 rounded-full text-slate-400 hover:text-rose-600 hover:bg-white/80 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {personDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200 dark:border-slate-700 shadow-2xl p-2 z-50 space-y-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <Input
                        autoFocus
                        value={personSearchQuery}
                        onChange={(e) => setPersonSearchQuery(e.target.value)}
                        placeholder="Search name, ID (e.g. 291), dept, branch..."
                        className="pl-8 h-8 rounded-xl text-xs bg-slate-50 dark:bg-slate-800"
                      />
                    </div>

                    <div className="max-h-64 overflow-y-auto space-y-1 pr-0.5">
                      <button
                        type="button"
                        onClick={() => handleSelectParticularPerson(null)}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer ${
                          !selectedEmployee
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span>All in Role (Role-Wide Defaults)</span>
                        {!selectedEmployee && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </button>

                      {personDropdownEmployees.length === 0 ? (
                        <p className="py-4 text-center text-[11px] text-slate-400">
                          No matching employees found.
                        </p>
                      ) : (
                        personDropdownEmployees.map((emp) => {
                          const isCurrent = selectedEmployee?.id === emp.id;
                          const isTargetSuperAdmin = emp.systemRole === SystemRole.SUPER_ADMIN;
                          const overrideCount = emp._count?.permissionOverrides || 0;
                          return (
                            <button
                              key={emp.id}
                              type="button"
                              disabled={isTargetSuperAdmin}
                              onClick={() => handleSelectParticularPerson(emp)}
                              className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors flex items-center justify-between gap-2 ${
                                isCurrent
                                  ? "bg-[#FDEFE6] dark:bg-slate-800 text-slate-900 dark:text-white border border-[#F0944D]/50 cursor-pointer"
                                  : isTargetSuperAdmin
                                    ? "opacity-50 cursor-not-allowed text-slate-400"
                                    : "hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">
                                  {emp.firstName} {emp.lastName}{" "}
                                  <span className="font-mono text-[10px] text-slate-500">
                                    ({emp.employeeId})
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {emp.systemRole} • {emp.department} • {emp.branch}
                                </div>
                              </div>
                              {overrideCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-[#F0944D] text-white shrink-0">
                                  {overrideCount} custom
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedEmployee ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleResetUserOverride()}
                    className="rounded-full text-xs gap-1.5 border-slate-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset All User Overrides
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingUsers || dirtyUserKeys.size === 0}
                    onClick={handleSaveUserOverrides}
                    className="rounded-full text-xs gap-1.5 bg-[#F0944D] hover:bg-[#d97d38] text-white font-semibold px-5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingUsers
                      ? "Saving..."
                      : `Save Overrides${dirtyUserKeys.size > 0 ? ` (${dirtyUserKeys.size})` : ""}`}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleResetRoleOverride()}
                    className="rounded-full text-xs gap-1.5 border-slate-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Role to Defaults
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingRoles || dirtyRoleKeys.size === 0}
                    onClick={handleSaveRoleOverrides}
                    className="rounded-full text-xs gap-1.5 bg-[#F0944D] hover:bg-[#d97d38] text-white font-semibold px-5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingRoles
                      ? "Saving..."
                      : `Save Role Overrides${dirtyRoleKeys.size > 0 ? ` (${dirtyRoleKeys.size})` : ""}`}
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Clear Active Editing Mode Strip */}
          {selectedEmployee ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-[#FDEFE6]/70 dark:bg-slate-800/80 border border-[#F0944D]/40 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0944D] text-white text-[10px] font-bold">
                  <UserCheck className="h-3 w-3" />
                  Specific Employee Override
                </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {selectedEmployee.firstName} {selectedEmployee.lastName} ({selectedEmployee.employeeId})
                </span>
                <span className="text-slate-600 dark:text-slate-300">
                  {selectedEmployee.systemRole} • {selectedEmployee.department} • {selectedEmployee.branch}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyEmployee}
                    onChange={(e) => setNotifyEmployee(e.target.checked)}
                    className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
                  />
                  Notify in-app
                </label>
                <button
                  type="button"
                  onClick={() => handleSelectParticularPerson(null)}
                  className="text-[11px] font-semibold text-[#C66318] dark:text-[#F0944D] hover:underline cursor-pointer"
                >
                  Switch Back to Role Defaults
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-100/75 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700 px-4 py-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span>
                <strong>Mode: Role-Wide Defaults</strong> — Editing{" "}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label || selectedRole}
                </span>{" "}
                ({selectedDept === "*" ? "All Departments" : selectedDept}). Select a{" "}
                <strong>Particular Person</strong> above to customize individual dashboard or module overrides.
              </span>
            </div>
          )}

          {selectedEmployee ? (
            renderUserOverrideTable()
          ) : loadingRoles ? (
            <div className="py-12 text-center text-xs text-slate-400 font-mono">
              Loading role permission matrix...
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left border-separate border-spacing-0 text-xs">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4 rounded-l-xl font-semibold">
                      {isDashboardsFilter ? "Dashboard" : "Module"}
                    </th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    {visibleActionColumns.map((col) => (
                      <th key={col.key} className="py-3 px-2.5 font-semibold text-center">
                        {isDashboardsFilter && col.key === "canView" ? "View / Access" : col.label}
                      </th>
                    ))}
                    <th className="py-3 px-3 font-semibold">Data Scope</th>
                    <th className="py-3 px-3 rounded-r-xl font-semibold text-right">Reset</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoleRows.map((row) => {
                    const key = `${row.product}:${row.moduleKey}`;
                    const isDirty = dirtyRoleKeys.has(key);
                    const isDashRow = row.product === "DASHBOARDS";
                    return (
                      <tr
                        key={key}
                        className={`border-b border-slate-100 dark:border-slate-800 ${
                          isDirty ? "bg-amber-50/50 dark:bg-amber-950/20" : "hover:bg-white/60 dark:hover:bg-slate-800/40"
                        }`}
                      >
                        <td className="py-3 px-4 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#ACCAD5]/40 text-slate-800 dark:bg-slate-700 dark:text-slate-200">
                              {row.product}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.label}
                            </span>
                            {row.routeBadge && (
                              <span className="px-2 py-0.5 rounded-md font-mono text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                                {row.routeBadge}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5">{row.description}</p>
                        </td>
                        <td className="py-3 px-3 border-b border-slate-100 dark:border-slate-800 whitespace-nowrap">
                          {isDirty ? (
                            <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px]">
                              Unsaved
                            </Badge>
                          ) : row.isOverridden ? (
                            <Badge className="bg-[#F0944D]/15 text-[#C66318] border-[#F0944D]/40 text-[10px]">
                              Role Override
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-slate-500 text-[10px]">
                              Default
                            </Badge>
                          )}
                        </td>
                        {visibleActionColumns.map((col) => (
                          <td
                            key={col.key}
                            className="py-3 px-2.5 border-b border-slate-100 dark:border-slate-800 text-center"
                          >
                            {isDashRow && col.key !== "canView" ? (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            ) : (
                              <input
                                type="checkbox"
                                checked={row.effective[col.key]}
                                onChange={() => toggleRoleFlag(row.product, row.moduleKey, col.key)}
                                className="h-4 w-4 rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                              />
                            )}
                          </td>
                        ))}
                        <td className="py-3 px-3 border-b border-slate-100 dark:border-slate-800">
                          <select
                            value={row.effective.dataScope}
                            onChange={(e) =>
                              changeRoleScope(
                                row.product,
                                row.moduleKey,
                                e.target.value as PermissionDataScope
                              )
                            }
                            className="h-8 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                          >
                            <option value={PermissionDataScope.OWN}>OWN</option>
                            <option value={PermissionDataScope.TEAM}>TEAM</option>
                            <option value={PermissionDataScope.BRANCH}>BRANCH</option>
                            <option value={PermissionDataScope.DEPARTMENT}>DEPARTMENT</option>
                            <option value={PermissionDataScope.ALL}>ALL</option>
                          </select>
                        </td>
                        <td className="py-3 px-3 border-b border-slate-100 dark:border-slate-800 text-right">
                          {row.isOverridden && (
                            <button
                              type="button"
                              onClick={() => handleResetRoleOverride(row.product, row.moduleKey)}
                              title="Reset row to canonical default"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: USER-WISE CUSTOM OVERRIDES */}
      {activeTab === "users" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Employee Directory Selector */}
          <div className="lg:col-span-4 rounded-[28px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/90 dark:border-slate-800 shadow-[0_8px_30px_rgba(0,0,0,0.03)] p-5 space-y-4">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
                placeholder="Search employee name, email, dept..."
                className="pl-8 h-9 rounded-xl text-xs bg-white/90 dark:bg-slate-800"
              />
            </div>

            <div className="max-h-[560px] overflow-y-auto space-y-1.5 pr-1">
              {employees.map((emp) => {
                const isSelected = selectedEmployee?.id === emp.id;
                const overrideCount = emp._count?.permissionOverrides || 0;
                const isTargetSuperAdmin = emp.systemRole === SystemRole.SUPER_ADMIN;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    disabled={isTargetSuperAdmin}
                    onClick={() => {
                      setSelectedEmployee(emp);
                      loadSelectedEmployeePermissions(emp.id);
                    }}
                    className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                        : isTargetSuperAdmin
                          ? "bg-slate-100/60 dark:bg-slate-800/40 text-slate-400 border-slate-200/60 cursor-not-allowed"
                          : "bg-white/70 dark:bg-slate-800/60 hover:bg-white dark:hover:bg-slate-800 border-slate-200/70 dark:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">
                        {emp.firstName} {emp.lastName}
                      </span>
                      {overrideCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#F0944D] text-white shrink-0">
                          {overrideCount} custom
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 truncate ${
                        isSelected ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      {emp.systemRole} • {emp.department}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right User Permission Override Matrix */}
          <div className="lg:col-span-8 rounded-[28px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/90 dark:border-slate-800 shadow-[0_8px_30px_rgba(0,0,0,0.03)] p-6 space-y-4">
            {!selectedEmployee ? (
              <div className="py-24 text-center space-y-2">
                <Sparkles className="h-8 w-8 mx-auto text-[#F0944D]" />
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  Select an employee to customize individual module permissions
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Grant or restrict individual actions (Create, Edit, Delete, Approve, Import, Export) and data scopes without affecting the rest of their role or department.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {selectedEmployee.firstName} {selectedEmployee.lastName} ({selectedEmployee.employeeId})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedEmployee.systemRole} • {selectedEmployee.department} • {selectedEmployee.branch}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleResetUserOverride()}
                      className="rounded-full text-xs gap-1.5"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset All User Overrides
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingUsers || dirtyUserKeys.size === 0}
                      onClick={handleSaveUserOverrides}
                      className="rounded-full text-xs gap-1.5 bg-[#F0944D] hover:bg-[#d97d38] text-white font-semibold px-5"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingUsers
                        ? "Saving..."
                        : `Save Overrides${dirtyUserKeys.size > 0 ? ` (${dirtyUserKeys.size})` : ""}`}
                    </Button>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyEmployee}
                    onChange={(e) => setNotifyEmployee(e.target.checked)}
                    className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
                  />
                  Notify employee in-app when custom permissions are saved
                </label>

                {renderUserOverrideTable()}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PERMISSION AUDIT LOG */}
      {activeTab === "audit" && (
        <div className="rounded-[28px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/90 dark:border-slate-800 shadow-[0_8px_30px_rgba(0,0,0,0.03)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <History className="h-4 w-4 text-[#F0944D]" />
              Recent RBAC Permission Changes
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadAuditLogs}
              className="rounded-full text-xs"
            >
              Refresh
            </Button>
          </div>

          {loadingAudit ? (
            <div className="py-12 text-center text-xs text-slate-400 font-mono">
              Loading audit trail...
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No permission changes recorded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3.5 rounded-2xl bg-white/80 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge className="bg-slate-900 text-white border-0 text-[10px]">
                        {log.targetType}
                      </Badge>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {log.actionSummary}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Module: <span className="font-mono">{log.product}:{log.moduleKey}</span> • By{" "}
                      {log.changedBy
                        ? `${log.changedBy.firstName} ${log.changedBy.lastName}`
                        : "Super Admin"}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: USER ACTIVITY TIMELINE */}
      {activeTab === "activity" && (
        <UserActivityTimeline employees={allEmployeesDirectory} />
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import Link from "next/link";
import {
  Search,
  Plus,
  Users,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Edit,
  Trash2,
  UploadCloud,
  Eye,
  EyeOff,
  Copy,
  Sliders,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmployeeDetailDrawer } from "./EmployeeDetailDrawer";
import EditEmployeeModal from "./EditEmployeeModal";
import MyProfileModal from "./MyProfileModal";
import AdjustLeaveBalanceModal from "./AdjustLeaveBalanceModal";
import ConfirmationModal from "@/components/ui/confirmation-modal";
import BulkImportWizard from "@/components/shared/BulkImportWizard";
import BulkExportMenu from "@/components/shared/BulkExportMenu";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { deleteEmployeeAction } from "@/lib/actions/employee";
import { DEPARTMENT_FILTER_TABS } from "@/lib/constants/departments";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { SystemRole, EmployeeStatus } from "@prisma/client";

interface EmployeeRecord {
  id: string;
  employeeId: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  dateOfBirth: Date | string;
  gender: string;
  nationality: string;
  maritalStatus: string;
  contactNumber: string;
  personalEmail: string;
  permanentAddress: string;
  currentAddress: string;
  educationQualification: string;
  professionalCertifications?: string | null;
  keySkills?: string | null;
  languagesKnown: string[];
  emergencyFirstName: string;
  emergencyLastName: string;
  emergencyNumber: string;
  emergencyRelationship: string;
  dateOfJoining: Date | string;
  department: string;
  designation: string;
  workEmail: string;
  employmentType: string;
  totalExperience?: string | null;
  branch: string;
  systemRole: SystemRole;
  monthlyTarget?: number | null;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  panNumber: string;
  aadhaarNumber: string;
  salaryEntity: string;
  pfApplicable: boolean;
  uanNumber?: string | null;
  esicNumber?: string | null;
  status: EmployeeStatus;
  isPasswordSet?: boolean;
  visiblePassword?: string | null;
  branchManagerId?: string | null;
  branchManager?: { id: string; firstName: string; lastName: string; employeeId: string } | null;
  teamLeader?: { id: string; firstName: string; lastName: string; employeeId: string } | null;
  reportingManager?: { id: string; firstName: string; lastName: string; employeeId: string } | null;
}

interface EmployeeListViewProps {
  initialEmployees: EmployeeRecord[];
  totalCount: number;
  canCreate?: boolean;
  canDelete?: boolean;
  canEditHrFields?: boolean;
  currentUserId?: string;
  isSuperAdmin?: boolean;
}

const DEPARTMENTS = DEPARTMENT_FILTER_TABS;

const ROLES = [
  { label: "All Roles", value: "ALL" },
  { label: "Super Admin", value: "SUPER_ADMIN" },
  { label: "Admin", value: "ADMIN" },
  { label: "HOD", value: "HOD" },
  { label: "Branch Manager", value: "BRANCH_MANAGER" },
  { label: "HR Admin", value: "HR_ADMIN" },
  { label: "Team Leader", value: "TEAM_LEADER" },
  { label: "Team Member", value: "TEAM_MEMBER" },
];

const STATUSES = [
  { label: "All Status", value: "ALL" },
  { label: "Active", value: "ACTIVE" },
  { label: "Inactive", value: "INACTIVE" },
  { label: "Onboarding", value: "ONBOARDING" },
  { label: "On Leave", value: "ON_LEAVE" },
  { label: "Terminated", value: "TERMINATED" },
];

function getPaginationItems(current: number, total: number): (number | string)[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, "...", total];
  }
  if (current >= total - 3) {
    return [1, "...", total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, "...", current - 1, current, current + 1, "...", total];
}

export function EmployeeListView({
  initialEmployees,
  totalCount,
  canCreate = false,
  canDelete = false,
  canEditHrFields = false,
  currentUserId = "",
  isSuperAdmin: isSuperAdminProp = false,
}: EmployeeListViewProps) {
  const isSuperAdmin = useIsSuperAdmin(isSuperAdminProp);
  const { can } = usePermissions();
  const canCreateEmp = canCreate && can("HRMS", "employees", "canCreate");
  const canImportEmp = canCreate && can("HRMS", "employees", "canImport");
  const canExportEmp = can("HRMS", "employees", "canExport");
  const canEditEmp = canEditHrFields && can("HRMS", "employees", "canEdit");
  const canDeleteEmp = canDelete && can("HRMS", "employees", "canDelete");
  const canBulkDeleteEmp = isSuperAdmin && can("HRMS", "employees", "canDelete");
  const [employees, setEmployees] = useState<EmployeeRecord[]>(initialEmployees);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");

  const togglePasswordVisibility = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRevealedPasswords((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyPassword = (pwd: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(pwd);
    toast.success("Password copied to clipboard");
  };
  const [selectedDept, setSelectedDept] = useState("ALL");
  const [selectedRole, setSelectedRole] = useState("ALL");
  const [selectedStatus, setSelectedStatus] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [selectAllFiltered, setSelectAllFiltered] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [pageSize, setPageSize] = useState<number>(25);

  // Drawer state for viewing employee full 360 profile
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeRecord | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Edit & Delete modal states
  const router = useRouter();
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRecord | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [adjustLeaveEmployee, setAdjustLeaveEmployee] = useState<EmployeeRecord | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState<EmployeeRecord | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeletePending, setIsDeletePending] = useState(false);

  // Mass / Bulk Delete state
  const [isBulkDeletePending, setIsBulkDeletePending] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [isMyProfileOpen, setIsMyProfileOpen] = useState(false);

  const handleStatusChange = async (emp: EmployeeRecord, nextStatus: "ACTIVE" | "INACTIVE") => {
    if (emp.status === nextStatus) return;
    const fullName = `${emp.firstName} ${emp.lastName}`.trim();
    if (nextStatus === "INACTIVE") {
      const ok = window.confirm(
        `Deactivate ${fullName}? They will immediately lose portal login and session access, while all historical CRM/HRMS records remain preserved.`
      );
      if (!ok) return;
    }

    setUpdatingStatusId(emp.id);
    try {
      const res = await fetch(`/api/hrms/employees/${emp.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to update employee status.");
        return;
      }
      setEmployees((prev) =>
        prev.map((item) =>
          item.id === emp.id ? { ...item, status: nextStatus as EmployeeStatus } : item
        )
      );
      toast.success(
        nextStatus === "INACTIVE"
          ? `${fullName} has been deactivated and logged out.`
          : `${fullName} is now Active and can log in.`
      );
      router.refresh();
    } catch {
      toast.error("Network error updating employee status.");
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleOpenEdit = (e: React.MouseEvent, emp: EmployeeRecord) => {
    e.stopPropagation();
    setEditingEmployee(emp);
    setIsEditOpen(true);
  };

  const handleOpenDelete = (e: React.MouseEvent, emp: EmployeeRecord) => {
    e.stopPropagation();
    setDeletingEmployee(emp);
    setIsDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingEmployee) return;
    setIsDeletePending(true);
    const res = await deleteEmployeeAction(deletingEmployee.id);
    setIsDeletePending(false);
    if (res.success) {
      toast.success(`Employee ${deletingEmployee.firstName} ${deletingEmployee.lastName} removed.`);
      setEmployees((prev) => prev.filter((e) => e.id !== deletingEmployee.id));
      setIsDeleteOpen(false);
      setDeletingEmployee(null);
      if (selectedEmployee?.id === deletingEmployee.id) {
        setIsDrawerOpen(false);
      }
    } else {
      toast.error(res.error || "Failed to delete employee.");
    }
  };

  // Client-side filtering across current cached dataset
  const filteredEmployees = employees.filter((emp) => {
    const query = search.toLowerCase().trim();
    const fullName = `${emp.firstName} ${emp.lastName}`.toLowerCase();
    const matchesSearch =
      !query ||
      fullName.includes(query) ||
      emp.employeeId.toLowerCase().includes(query) ||
      emp.workEmail.toLowerCase().includes(query) ||
      emp.designation.toLowerCase().includes(query) ||
      emp.department.toLowerCase().includes(query);

    const matchesDept =
      selectedDept === "ALL"
        ? true
        : selectedDept === "Other"
        ? !["Sales", "Account", "Legal", "Operation", "Quality", "IT", "HR", "Executive Management"].some(
            (d) => (emp.department || "").toLowerCase().includes(d.toLowerCase())
          )
        : (emp.department || "").toLowerCase().includes(selectedDept.toLowerCase()) ||
          (emp.department || "").toLowerCase().startsWith(selectedDept.toLowerCase()) ||
          emp.department === selectedDept;

    const matchesRole = selectedRole === "ALL" || emp.systemRole === selectedRole;
    const matchesStatus =
      selectedStatus === "ALL" ||
      emp.status === selectedStatus ||
      (!emp.status && (selectedStatus === "ALL" || selectedStatus === "ACTIVE"));

    return matchesSearch && matchesDept && matchesRole && matchesStatus;
  });

  const effectivePageSize = pageSize >= 99999 ? (filteredEmployees.length || 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / effectivePageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedEmployees = filteredEmployees.slice(
    (safeCurrentPage - 1) * effectivePageSize,
    safeCurrentPage * effectivePageSize
  );

  const startIndex = filteredEmployees.length === 0 ? 0 : (safeCurrentPage - 1) * effectivePageSize + 1;
  const endIndex = Math.min(safeCurrentPage * effectivePageSize, filteredEmployees.length);

  const pageIds = paginatedEmployees.map((e) => e.id);
  const pageSelectedCount = pageIds.filter((id) => selectedEmployeeIds.includes(id)).length;
  const isAllPageSelected =
    paginatedEmployees.length > 0 &&
    (selectAllFiltered || pageSelectedCount === paginatedEmployees.length);
  const isIndeterminate = !isAllPageSelected && pageSelectedCount > 0 && !selectAllFiltered;

  const totalSelectedCount = selectAllFiltered
    ? filteredEmployees.length
    : selectedEmployeeIds.length;

  const handleConfirmBulkDelete = async () => {
    setIsBulkDeletePending(true);
    try {
      const payload = selectAllFiltered
        ? {
            selectAllFiltered: true,
            filters: {
              search,
              department: selectedDept,
              role: selectedRole,
              status: selectedStatus,
            },
          }
        : {
            ids: selectedEmployeeIds,
          };

      const res = await fetch("/api/hrms/employees/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to delete employee records.");
        return;
      }

      toast.success(data.message || `Deleted ${data.count} records successfully`);
      setSelectedEmployeeIds([]);
      setSelectAllFiltered(false);

      if (selectAllFiltered) {
        setEmployees((prev) =>
          prev.filter((e) => !filteredEmployees.some((fe) => fe.id === e.id && fe.id !== data.excludedId))
        );
      } else {
        setEmployees((prev) => prev.filter((e) => !selectedEmployeeIds.includes(e.id)));
      }
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toast.error(message);
    } finally {
      setIsBulkDeletePending(false);
    }
  };

  const handleOpenDrawer = (emp: EmployeeRecord) => {
    setSelectedEmployee(emp);
    setIsDrawerOpen(true);
  };

  const formatRowDate = (dateVal: string | Date | null | undefined) => {
    if (!dateVal) return "—";
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return "—";
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  };

  // Aesthetic soft status text matching reference ("Quotation Sent", "Sales Order")
  const getStatusTextColor = (status: string) => {
    switch (status) {
      case "ACTIVE":
        return "text-[#10B981]"; // Soft aesthetic emerald
      case "INACTIVE":
        return "text-rose-600 font-semibold";
      case "ONBOARDING":
        return "text-[#0EA5E9]"; // Soft aesthetic cyan/blue
      case "ON_LEAVE":
        return "text-[#F59E0B]"; // Soft aesthetic warm amber
      case "TERMINATED":
        return "text-[#F43F5E]"; // Soft aesthetic rose
      default:
        return "text-slate-600";
    }
  };

  const formatStatusText = (status: string) => {
    switch (status) {
      case "ACTIVE":
        return "Active";
      case "INACTIVE":
        return "Inactive";
      case "ONBOARDING":
        return "Onboarding";
      case "ON_LEAVE":
        return "On Leave";
      case "TERMINATED":
        return "Terminated";
      default:
        return status;
    }
  };

  return (
    <PermissionGuard product="HRMS" moduleKey="employees">
    <div className="space-y-6">
      {/* 1. Translucent, Glassmorphic Container Block (per Reference Image 1) */}
      <div className="rounded-[36px] bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 sm:p-8">
        {/* Top Department Category Pills / Tabs */}
        <div className="flex items-center gap-3 overflow-x-auto pb-3 scrollbar-none border-b border-slate-100/80 mb-6">
          {DEPARTMENTS.map((dept) => {
            const isActive = selectedDept === dept;
            return (
              <button
                key={dept}
                onClick={() => {
                  setSelectedDept(dept);
                  setCurrentPage(1);
                  setSelectedEmployeeIds([]);
                  setSelectAllFiltered(false);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? "text-slate-900 font-bold bg-white shadow-2xs border border-slate-200/70"
                    : "text-slate-500 hover:text-slate-900 font-medium"
                }`}
              >
                {dept === "ALL" ? "All Departments" : dept}
              </button>
            );
          })}
        </div>

        {/* Action Row: Create Button + Search & Filters */}
        <div className="relative z-50 flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
          {/* Create Employee + Import + Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {canCreateEmp && (
              <Link
                href="/hrms/directory/new"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-slate-200/90 bg-white/90 hover:bg-white text-slate-800 text-xs font-medium shadow-2xs hover:shadow-xs transition-all cursor-pointer w-fit"
              >
                <span>Create Employee</span>
                <Plus className="h-3.5 w-3.5 text-slate-500" />
              </Link>
            )}

            {canImportEmp && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsImportOpen(true)}
                className="rounded-full text-xs gap-1.5 h-9 border-slate-200 text-slate-700 bg-white/90 hover:bg-white shadow-2xs font-medium cursor-pointer"
              >
                <UploadCloud className="h-3.5 w-3.5 text-[#F0944D]" />
                Import Directory
              </Button>
            )}

            {canExportEmp && (
              <BulkExportMenu
                moduleKey="employees"
                selectedIds={canBulkDeleteEmp ? selectedEmployeeIds : []}
                totalCount={filteredEmployees.length}
                searchQuery={search}
              />
            )}

            {canBulkDeleteEmp && totalSelectedCount > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-50 border border-orange-200 text-xs text-[#F0944D] font-semibold">
                <span>{totalSelectedCount} selected</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmployeeIds([]);
                    setSelectAllFiltered(false);
                  }}
                  className="text-[10px] underline hover:text-orange-700 ml-1 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="relative">
              <Search className="absolute left-3.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search staff, ID, designation..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                  setSelectedEmployeeIds([]);
                  setSelectAllFiltered(false);
                }}
                className="w-56 sm:w-64 pl-9 pr-3.5 py-1.5 rounded-full bg-white/90 border border-slate-200/80 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/25 shadow-2xs"
              />
            </div>

            {/* Role Filter */}
            <select
              value={selectedRole}
              onChange={(e) => {
                setSelectedRole(e.target.value);
                setCurrentPage(1);
                setSelectedEmployeeIds([]);
                setSelectAllFiltered(false);
              }}
              className="px-3.5 py-1.5 rounded-full bg-white/90 border border-slate-200/80 text-xs text-slate-700 focus:outline-none shadow-2xs cursor-pointer"
            >
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setCurrentPage(1);
                setSelectedEmployeeIds([]);
                setSelectAllFiltered(false);
              }}
              className="px-3.5 py-1.5 rounded-full bg-white/90 border border-slate-200/80 text-xs text-slate-700 focus:outline-none shadow-2xs cursor-pointer"
            >
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>

            {(search || selectedDept !== "ALL" || selectedRole !== "ALL" || selectedStatus !== "ALL") && (
              <button
                onClick={() => {
                  setSearch("");
                  setSelectedDept("ALL");
                  setSelectedRole("ALL");
                  setSelectedStatus("ALL");
                  setCurrentPage(1);
                  setSelectedEmployeeIds([]);
                  setSelectAllFiltered(false);
                }}
                title="Reset filters"
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white transition-colors cursor-pointer border border-transparent hover:border-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Slim Frosted Multi-Page Selection Banner */}
        {isSuperAdmin && isAllPageSelected && filteredEmployees.length > paginatedEmployees.length && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl bg-orange-50/80 backdrop-blur-xl border border-orange-200/80 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2 shadow-2xs animate-in fade-in duration-200">
            {!selectAllFiltered ? (
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-800">
                  All {paginatedEmployees.length} employees on this page are selected.
                </span>
                <button
                  type="button"
                  onClick={() => setSelectAllFiltered(true)}
                  className="font-bold underline text-[#C66318] hover:text-[#9A4B10] transition-colors cursor-pointer"
                >
                  Select all {filteredEmployees.length} matching employees across all pages
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">
                  All {filteredEmployees.length} matching employees across all pages are selected.
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedEmployeeIds([]);
                setSelectAllFiltered(false);
              }}
              className="text-xs font-medium underline text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              Clear selection
            </button>
          </div>
        )}

        {/* 2 & 3. Data Table with Shaded Header & Clean Rows (per Reference Image 1) */}
        <StickyHorizontalTable>
          <table className="w-full min-w-[1080px] text-left border-separate border-spacing-0 text-xs">
            {/* Table Header (thead): Shaded translucent gray row with sentence case typography */}
            <thead>
              <tr className="bg-[#E7EAEF]/90 text-slate-600">
                {canBulkDeleteEmp && (
                  <th className="py-3 px-3 pl-4 font-medium text-slate-600 rounded-l-2xl whitespace-nowrap w-10 text-center">
                    <input
                      ref={(el) => {
                        if (el) el.indeterminate = isIndeterminate;
                      }}
                      type="checkbox"
                      checked={isAllPageSelected}
                      onChange={() => {
                        if (isAllPageSelected) {
                          setSelectAllFiltered(false);
                          setSelectedEmployeeIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                        } else {
                          setSelectedEmployeeIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                        }
                      }}
                      className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                    />
                  </th>
                )}
                <th className={`py-3 px-4 font-medium text-slate-600 whitespace-nowrap ${canBulkDeleteEmp ? "" : "rounded-l-2xl pl-5"}`}>
                  Employee ID
                </th>
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                  Joining Date
                </th>
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                  Staff Name
                </th>
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                  Department
                </th>
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                  Designation
                </th>
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                  Work Email
                </th>
                {isSuperAdmin && (
                  <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                    Login Password
                  </th>
                )}
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap">
                  Status
                </th>
                <th className="py-3 px-4 font-medium text-slate-600 whitespace-nowrap text-right">
                  System Role
                </th>
                <th className="py-3 px-4 pr-5 font-medium text-slate-600 rounded-r-2xl whitespace-nowrap text-right">
                  Actions
                </th>
              </tr>
            </thead>

            {/* Table Rows (tbody): Clean padding, no avatars, subtle border-bottom, soft status text */}
            <tbody>
              {paginatedEmployees.length === 0 ? (
                <tr>
                  <td colSpan={isSuperAdmin ? 11 : 9} className="text-center py-12 text-slate-400">
                    <Users className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    <p className="font-semibold text-slate-600">No employees found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Try adjusting your search query or department filter.</p>
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((emp) => {
                  const isSelected = selectAllFiltered || selectedEmployeeIds.includes(emp.id);
                  return (
                    <tr
                      key={emp.id}
                      className={`transition-colors cursor-pointer group ${
                        isSelected ? "bg-orange-50/40 hover:bg-orange-50/60" : "hover:bg-white/60"
                      }`}
                      onClick={() => handleOpenDrawer(emp)}
                    >
                      {canBulkDeleteEmp && (
                        <td className="py-3.5 px-3 pl-4 border-b border-slate-200/50 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            disabled={emp.id === currentUserId}
                            title={emp.id === currentUserId ? "Your own profile cannot be deleted" : undefined}
                            checked={emp.id !== currentUserId && isSelected}
                            onChange={() => {
                              if (emp.id === currentUserId) return;
                              if (selectAllFiltered) {
                                setSelectAllFiltered(false);
                                setSelectedEmployeeIds(
                                  filteredEmployees
                                    .map((e) => e.id)
                                    .filter((id) => id !== emp.id && id !== currentUserId)
                                );
                              } else {
                                setSelectedEmployeeIds((prev) =>
                                  prev.includes(emp.id)
                                    ? prev.filter((id) => id !== emp.id)
                                    : [...prev, emp.id]
                                );
                              }
                            }}
                            className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          />
                        </td>
                      )}
                    {/* Employee ID */}
                    <td className="py-3.5 px-4 pl-5 border-b border-slate-200/50 font-mono text-slate-600 text-xs whitespace-nowrap">
                      {emp.employeeId}
                    </td>

                    {/* Joining Date (Formatted as DD-MM-YYYY) */}
                    <td className="py-3.5 px-4 border-b border-slate-200/50 text-slate-600 text-xs whitespace-nowrap font-mono">
                      {formatRowDate(emp.dateOfJoining)}
                    </td>

                    {/* Staff Name (Clean text alignment without circular avatar) */}
                    <td className="py-3.5 px-4 border-b border-slate-200/50 font-medium text-slate-900 text-xs whitespace-nowrap">
                      {emp.firstName} {emp.lastName}
                    </td>

                    {/* Department */}
                    <td className="py-3.5 px-4 border-b border-slate-200/50 text-slate-600 text-xs whitespace-nowrap">
                      {emp.department}
                    </td>

                    {/* Designation */}
                    <td className="py-3.5 px-4 border-b border-slate-200/50 text-slate-700 text-xs whitespace-nowrap">
                      {emp.designation}
                    </td>

                    {/* Work Email */}
                    <td className="py-3.5 px-4 border-b border-slate-200/50 text-slate-600 text-xs whitespace-nowrap">
                      {emp.workEmail}
                    </td>

                    {/* Login Password (Super Admin Only) */}
                    {isSuperAdmin && (
                      <td
                        className="py-3.5 px-4 border-b border-slate-200/50 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {emp.isPasswordSet && emp.visiblePassword ? (
                          <div className="flex items-center gap-1.5 font-mono text-xs">
                            <span className="text-slate-800 font-semibold select-all">
                              {revealedPasswords[emp.id] ? emp.visiblePassword : "••••••••"}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => togglePasswordVisibility(emp.id, e)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                              title={revealedPasswords[emp.id] ? "Hide password" : "Show password"}
                            >
                              {revealedPasswords[emp.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleCopyPassword(emp.visiblePassword!, e)}
                              className="p-1 rounded text-slate-400 hover:text-[#C66318] hover:bg-orange-50 transition-colors cursor-pointer"
                              title="Copy password"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200/70">
                            Not Set Yet
                          </span>
                        )}
                      </td>
                    )}

                    {/* Interactive Active / Inactive Status Control */}
                    <td
                      className="py-3.5 px-4 border-b border-slate-200/50 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(canEditEmp || isSuperAdmin) &&
                      emp.id !== currentUserId &&
                      emp.systemRole !== "SUPER_ADMIN" ? (
                        <select
                          aria-label={`Change status for ${emp.firstName} ${emp.lastName}`}
                          disabled={updatingStatusId === emp.id}
                          value={emp.status === "INACTIVE" ? "INACTIVE" : emp.status === "ACTIVE" ? "ACTIVE" : emp.status}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "ACTIVE" || val === "INACTIVE") {
                              handleStatusChange(emp, val);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#F0944D]/35 transition-colors disabled:opacity-50 ${
                            emp.status === "INACTIVE"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : emp.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-50 text-slate-700 border-slate-200"
                          }`}
                        >
                          {emp.status !== "ACTIVE" && emp.status !== "INACTIVE" && (
                            <option value={emp.status} className="bg-white text-slate-700">
                              {formatStatusText(emp.status)}
                            </option>
                          )}
                          <option value="ACTIVE" className="bg-white text-emerald-700">
                            Active
                          </option>
                          <option value="INACTIVE" className="bg-white text-rose-700">
                            Inactive
                          </option>
                        </select>
                      ) : (
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                            emp.status === "INACTIVE"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : emp.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-50 text-slate-600 border-slate-200"
                          }`}
                        >
                          {formatStatusText(emp.status)}
                        </span>
                      )}
                    </td>

                    {/* System Role */}
                    <td className="py-3.5 px-4 border-b border-slate-200/50 text-right whitespace-nowrap text-slate-600 text-xs font-medium">
                      {emp.systemRole.replace("_", " ")}
                    </td>

                    {/* Actions: Edit & Delete */}
                    <td className="py-3.5 px-4 pr-5 border-b border-slate-200/50 text-right whitespace-nowrap">
                      <div
                        className="flex items-center justify-end gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canEditEmp && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAdjustLeaveEmployee(emp);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                            title="Adjust Leave Balance (HR Admin)"
                          >
                            <Sliders className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canEditEmp ? (
                          <button
                            type="button"
                            onClick={(e) => handleOpenEdit(e, emp)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#588594] hover:bg-[#EBF3F6] transition-colors cursor-pointer"
                            title="Edit Staff Record"
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                        ) : emp.id === currentUserId ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsMyProfileOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EBF3F6] hover:bg-[#DCE9EE] text-[#3D6472] border border-[#ACCAD5]/60 text-[11px] font-semibold transition-colors cursor-pointer"
                            title="Edit My Profile"
                          >
                            <Edit className="h-3 w-3" />
                            <span>Edit My Profile</span>
                          </button>
                        ) : null}
                        {isSuperAdmin && emp.id !== currentUserId && (
                          <button
                            type="button"
                            onClick={(e) => handleOpenDelete(e, emp)}
                            className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete Staff Record (Super Admin Only)"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
            </tbody>
          </table>
        </StickyHorizontalTable>

        {/* 4. Styled Pagination & Rows Per Page Component */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-6 pt-3 border-t border-slate-100/80">
          {/* Left: Windowed Page Pills with Neon-Yellow Highlight for Active Page */}
          <div className="flex items-center gap-1.5">
            {/* Previous Chevron Button */}
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safeCurrentPage === 1}
              aria-label="Previous page"
              className="w-7 h-7 rounded-full flex items-center justify-center border border-slate-200/80 bg-white/90 text-slate-500 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-2xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>

            {/* Windowed Page Pills */}
            {getPaginationItems(safeCurrentPage, totalPages).map((item, idx) => {
              if (typeof item === "string") {
                return (
                  <span key={`ellipsis-${idx}`} className="px-1 text-xs text-slate-400 select-none">
                    {item}
                  </span>
                );
              }

              const page = item as number;
              const isActive = safeCurrentPage === page;
              return (
                <button
                  key={page}
                  onClick={() => setCurrentPage(page)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-all cursor-pointer shadow-2xs ${
                    isActive
                      ? "bg-[#E2F16D] text-slate-950 font-bold border border-[#D4E882]"
                      : "bg-white/80 border border-slate-200/70 text-slate-600 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  {page}
                </button>
              );
            })}

            {/* Next Chevron Button */}
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safeCurrentPage === totalPages || totalPages === 0}
              aria-label="Next page"
              className="w-7 h-7 rounded-full flex items-center justify-center border border-slate-200/80 bg-white/90 text-slate-500 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-2xs"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Right: Showing Range Badge & Rows per page selector */}
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="font-medium">
              Showing{" "}
              <span className="font-semibold text-slate-800">
                {filteredEmployees.length === 0 ? "0" : `${startIndex}–${endIndex}`}
              </span>{" "}
              of <span className="font-semibold text-slate-800">{filteredEmployees.length}</span> employees
            </span>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 hidden sm:inline">Rows per page:</span>
              <select
                value={pageSize >= 99999 ? "ALL" : String(pageSize)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "ALL") {
                    setPageSize(999999);
                  } else {
                    setPageSize(Number(val));
                  }
                  setCurrentPage(1);
                }}
                className="px-2 py-1 rounded-lg bg-white/90 border border-slate-200/80 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#F0944D] cursor-pointer shadow-2xs"
              >
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
                <option value="ALL">All</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* 360 Degree Profile Slide-Over Drawer */}
      <EmployeeDetailDrawer
        employee={selectedEmployee}
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        isSuperAdmin={isSuperAdmin}
        canEditHrFields={canEditHrFields}
      />

      {/* Self-Profile Modal */}
      <MyProfileModal
        open={isMyProfileOpen}
        onOpenChange={setIsMyProfileOpen}
        onSaved={({ name }) => {
          const parts = name.trim().split(/\s+/);
          const nextFirst = parts[0] || "";
          const nextLast = parts.slice(1).join(" ") || "";
          setEmployees((prev) =>
            prev.map((item) =>
              item.id === currentUserId
                ? {
                    ...item,
                    firstName: nextFirst || item.firstName,
                    lastName: nextLast || item.lastName,
                  }
                : item
            )
          );
          router.refresh();
        }}
      />

      {/* Edit Employee Modal */}
      {editingEmployee && (
        <EditEmployeeModal
          open={isEditOpen}
          onOpenChange={(open) => {
            setIsEditOpen(open);
            if (!open) setEditingEmployee(null);
          }}
          employee={editingEmployee}
          canEditHrFields={canEditHrFields}
          isSelf={editingEmployee.id === currentUserId}
          onSuccess={() => {
            router.refresh();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        open={isDeleteOpen}
        onOpenChange={(open) => {
          setIsDeleteOpen(open);
          if (!open) setDeletingEmployee(null);
        }}
        title="Delete Employee Record"
        description={`Are you sure you want to permanently delete the staff record for ${deletingEmployee?.firstName} ${deletingEmployee?.lastName} (${deletingEmployee?.employeeId})? This action will safely clean up associated leave balances and historical logs.`}
        confirmLabel="Confirm Delete"
        isPending={isDeletePending}
        onConfirm={handleConfirmDelete}
      />

      {/* Bulk / Mass Delete Floating Action Bar + Double Confirmation Modal (Super Admin Only) */}
      <SuperAdminBulkActionBar
        isSuperAdmin={canBulkDeleteEmp}
        selectedCount={totalSelectedCount}
        moduleName="HRMS Directory"
        showInlineSelectAllBanner={false}
        onClear={() => {
          setSelectedEmployeeIds([]);
          setSelectAllFiltered(false);
        }}
        isDeleting={isBulkDeletePending}
        onConfirmDelete={handleConfirmBulkDelete}
      />

      {/* Adjust Leave Balance Modal (HR Admin / Super Admin) */}
      <AdjustLeaveBalanceModal
        employee={adjustLeaveEmployee}
        isOpen={!!adjustLeaveEmployee}
        onClose={() => setAdjustLeaveEmployee(null)}
        onSuccess={() => router.refresh()}
      />

      {/* Bulk Import Directory Wizard */}
      {canImportEmp && (
        <BulkImportWizard
          open={isImportOpen}
          onOpenChange={setIsImportOpen}
          moduleKey="employees"
          onSuccess={() => window.location.reload()}
        />
      )}
    </div>
    </PermissionGuard>
  );
}

export default EmployeeListView;

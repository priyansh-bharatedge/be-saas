"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { SuperAdminDeleteDialog } from "@/components/shared/SuperAdminDeleteDialog";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  FileText,
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
  Settings,
  RefreshCw,
  Eye,
  Save,
  Search,
  Download,
  Trash2,
} from "lucide-react";
import { PayrollPaymentStatus } from "@prisma/client";
import {
  generateMonthlyPayrollAction,
  getAllPayrollsAction,
  updateEmployeeSalaryStructureAction,
  updatePayrollConfigAction,
  updatePayrollStatusAction,
} from "@/lib/actions/payroll";
import type { PayrollItemizedBreakdown } from "@/lib/hrms/payroll-engine";

interface PayrollItem {
  id: string;
  employeeDbId?: string;
  employeeName?: string;
  employeeId?: string;
  department?: string;
  designation?: string;
  branch?: string;
  pfApplicable?: boolean;
  pfNumber?: string | null;
  bankDetails?: string;
  month: number;
  year: number;
  baseSalary: number;
  fixedPay: number;
  variablePay: number;
  attendanceDeduction: number;
  ttDeduction: number;
  shortfallDeduction: number;
  pfDeduction: number;
  professionalTax: number;
  deductions: number;
  reimbursementsAdded: number;
  netPayable: number;
  breakdown?: PayrollItemizedBreakdown | null;
  paymentStatus: PayrollPaymentStatus;
  paidAt?: string | null;
  paymentReference?: string | null;
  payslipUrl?: string | null;
  createdAt: string;
}

interface PayrollConfigData {
  id: string;
  minDailyTtMinutes: number;
  minMonthlyTtMinutes: number;
  ttPenaltyRatePerMinute: number;
  shortfallDeductionPercentage: number;
  professionalTax: number;
}

interface StaffSalaryRow {
  id: string;
  employeeId: string;
  name: string;
  department: string;
  designation: string;
  branch: string;
  fixedSalary: number;
  variableSalary: number;
  pfApplicable: boolean;
  pfNumber: string | null;
}

interface PayrollViewProps {
  initialMyRecords: PayrollItem[];
  initialAllRecords: PayrollItem[];
  initialConfig: PayrollConfigData | null;
  initialStaffSalaries: StaffSalaryRow[];
  isHrAdmin: boolean;
  currentMonth: number;
  currentYear: number;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function PayrollView({
  initialMyRecords,
  initialAllRecords,
  initialConfig,
  initialStaffSalaries,
  isHrAdmin,
  currentMonth,
  currentYear,
}: PayrollViewProps) {
  const router = useRouter();
  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canCreatePayroll = can("HRMS", "payroll", "canCreate");
  const canApprovePayroll = can("HRMS", "payroll", "canApprove");
  const canExportPayroll = can("HRMS", "payroll", "canExport");
  const canBulkDeletePayroll = isSuperAdmin && can("HRMS", "payroll", "canDelete");
  const {
    selectedIds,
    isDeleting: isBulkDeleting,
    toggleOne,
    togglePageAll,
    clearSelection,
    getPageSelectionState,
    runBulkDelete,
  } = useSuperAdminBulkSelect();

  const [activeTab, setActiveTab] = useState<"my" | "admin" | "rules">(
    isHrAdmin ? "admin" : "my"
  );
  const [myRecords, setMyRecords] = useState<PayrollItem[]>(initialMyRecords);
  const [allRecords, setAllRecords] = useState<PayrollItem[]>(initialAllRecords);
  const [deleteTargetPayroll, setDeleteTargetPayroll] = useState<PayrollItem | null>(null);
  const [isDeletingPayroll, setIsDeletingPayroll] = useState(false);

  const handleConfirmDeletePayroll = async () => {
    if (!deleteTargetPayroll) return;
    setIsDeletingPayroll(true);
    try {
      const res = await fetch("/api/bulk-delete/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [deleteTargetPayroll.id] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to delete payroll record.");
        return;
      }
      setMyRecords((prev) => prev.filter((item) => item.id !== deleteTargetPayroll.id));
      setAllRecords((prev) => prev.filter((item) => item.id !== deleteTargetPayroll.id));
      setDeleteTargetPayroll(null);
      toast.success("Record deleted successfully");
      router.refresh();
    } catch {
      toast.error("Failed to delete payroll record.");
    } finally {
      setIsDeletingPayroll(false);
    }
  };

  // Filter period for Admin desk
  const [filterMonth, setFilterMonth] = useState(currentMonth);
  const [filterYear, setFilterYear] = useState(currentYear);

  // Payroll Rules State
  const [minDailyTt, setMinDailyTt] = useState(initialConfig?.minDailyTtMinutes ?? 120);
  const [minMonthlyTt, setMinMonthlyTt] = useState(
    initialConfig?.minMonthlyTtMinutes ?? 2600
  );
  const [ttPenaltyRate, setTtPenaltyRate] = useState(
    initialConfig?.ttPenaltyRatePerMinute ?? 2.5
  );
  const [shortfallPct, setShortfallPct] = useState(
    initialConfig?.shortfallDeductionPercentage ?? 10
  );
  const [profTax, setProfTax] = useState(initialConfig?.professionalTax ?? 200);

  // Staff Salary Editor State
  const [staffSalaries, setStaffSalaries] =
    useState<StaffSalaryRow[]>(initialStaffSalaries);
  const [salaryEdits, setSalaryEdits] = useState<
    Record<string, { fixedSalary: string; variableSalary: string }>
  >({});
  const [salarySearch, setSalarySearch] = useState("");
  const [savingEmpId, setSavingEmpId] = useState<string | null>(null);

  // Generate modal
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [genMonth, setGenMonth] = useState(currentMonth);
  const [genYear, setGenYear] = useState(currentYear);

  // Payheet / Payslip Breakdown modal
  const [payslipRecord, setPayslipRecord] = useState<PayrollItem | null>(null);

  // Pay modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [utrRef, setUtrRef] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleFilterChange = (m: number, y: number) => {
    setFilterMonth(m);
    setFilterYear(y);
    startTransition(async () => {
      const res = await getAllPayrollsAction({ month: m, year: y });
      if (res.success && res.data) {
        setAllRecords(res.data);
      }
    });
  };

  const handleGeneratePayroll = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await generateMonthlyPayrollAction({
        month: Number(genMonth),
        year: Number(genYear),
      });

      if (res.success) {
        toast.success(
          `Automated payroll calculated for ${res.data?.generatedCount} active staff!`
        );
        setIsGenerateOpen(false);
        setFilterMonth(Number(genMonth));
        setFilterYear(Number(genYear));
        const listRes = await getAllPayrollsAction({
          month: Number(genMonth),
          year: Number(genYear),
        });
        if (listRes.success && listRes.data) {
          setAllRecords(listRes.data);
        }
      } else {
        toast.error(res.error || "Failed to generate payroll.");
      }
    });
  };

  const handleSaveRules = () => {
    startTransition(async () => {
      const res = await updatePayrollConfigAction({
        minDailyTtMinutes: Number(minDailyTt),
        minMonthlyTtMinutes: Number(minMonthlyTt),
        ttPenaltyRatePerMinute: Number(ttPenaltyRate),
        shortfallDeductionPercentage: Number(shortfallPct),
        professionalTax: Number(profTax),
      });
      if (res.success) {
        toast.success("Payroll rules saved cleanly!");
      } else {
        toast.error(res.error || "Failed to save payroll rules.");
      }
    });
  };

  const handleSaveStaffSalary = async (emp: StaffSalaryRow) => {
    const edited = salaryEdits[emp.id];
    const fixedVal = Number(edited?.fixedSalary ?? emp.fixedSalary);
    const variableVal = Number(edited?.variableSalary ?? emp.variableSalary);
    if (isNaN(fixedVal) || fixedVal < 0 || isNaN(variableVal) || variableVal < 0) {
      toast.error("Fixed and variable salary must be non-negative numbers.");
      return;
    }

    setSavingEmpId(emp.id);
    try {
      const res = await updateEmployeeSalaryStructureAction({
        employeeId: emp.id,
        fixedSalary: fixedVal,
        variableSalary: variableVal,
      });
      if (res.success) {
        toast.success(`Updated compensation for ${emp.name}`);
        setStaffSalaries((prev) =>
          prev.map((s) =>
            s.id === emp.id
              ? { ...s, fixedSalary: fixedVal, variableSalary: variableVal }
              : s
          )
        );
      } else {
        toast.error(res.error || "Failed to update salary structure.");
      }
    } finally {
      setSavingEmpId(null);
    }
  };

  const handleOpenPay = (id: string) => {
    setSelectedRecordId(id);
    setUtrRef("");
    setPayModalOpen(true);
  };

  const handleConfirmPay = () => {
    if (!selectedRecordId) return;

    startTransition(async () => {
      const res = await updatePayrollStatusAction({
        payrollId: selectedRecordId,
        status: PayrollPaymentStatus.PAID,
        paymentReference: utrRef.trim() || undefined,
      });

      if (res.success) {
        toast.success("Salary payment marked as PAID with notification sent.");
        setAllRecords((prev) =>
          prev.map((r) =>
            r.id === selectedRecordId
              ? {
                  ...r,
                  paymentStatus: PayrollPaymentStatus.PAID,
                  paymentReference: utrRef,
                }
              : r
          )
        );
        setPayModalOpen(false);
      } else {
        toast.error(res.error || "Failed to record payment.");
      }
    });
  };

  const handleDownloadPayslipCsv = (item: PayrollItem) => {
    const bd = item.breakdown;
    const rows = [
      ["BharatEdge Services — Monthly Payslip Breakdown", `${item.month}/${item.year}`],
      ["Employee Name", item.employeeName || "Employee"],
      ["Employee ID", item.employeeId || "—"],
      ["Department", item.department || "—"],
      ["Working Days / Present / Half Days / LOP", `${bd?.workingDaysInMonth ?? "-"} / ${bd?.presentDays ?? "-"} / ${bd?.halfDays ?? "-"} / ${bd?.lopDays ?? 0}`],
      ["Fixed Salary (₹)", String(item.fixedPay + item.attendanceDeduction || item.baseSalary)],
      ["Variable Salary (₹)", String(item.variablePay)],
      ["Reimbursements Added (+₹)", String(item.reimbursementsAdded)],
      ["Attendance / LOP Deduction (-₹)", String(item.attendanceDeduction)],
      ["Talk-Time Deduction (-₹)", String(item.ttDeduction)],
      ["Target Shortfall Deduction (-₹)", String(item.shortfallDeduction)],
      ["PF Deduction (-₹)", `${item.pfDeduction} (${bd?.pfReason || "Checked"})`],
      ["Professional Tax (-₹)", String(item.professionalTax)],
      ["Total Deductions (-₹)", String(item.deductions)],
      ["Net Payable (₹)", String(item.netPayable)],
      ["Status", item.paymentStatus],
    ];

    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `Payslip_${item.employeeId || "EMP"}_${item.month}_${item.year}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getStatusBadge = (status: PayrollPaymentStatus) => {
    switch (status) {
      case "PAID":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
            <CheckCircle2 className="h-3 w-3" /> Disbursed &amp; Paid
          </span>
        );
      case "PROCESSED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
            <Clock className="h-3 w-3" /> Processed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <Clock className="h-3 w-3" /> Pending Disbursal
          </span>
        );
    }
  };

  const records = activeTab === "my" ? myRecords : allRecords;
  const totalNet = records.reduce((sum, r) => sum + r.netPayable, 0);
  const paidCount = records.filter((r) => r.paymentStatus === "PAID").length;
  const pendingCount = records.filter((r) => r.paymentStatus === "PENDING").length;

  return (
    <PermissionGuard product="HRMS" moduleKey="payroll">
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-3xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Automated Monthly Payroll Engine
            </h2>
            <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#EBF3F6] text-[#588594] border border-[#ACCAD5]/50">
              Attendance • TT • Targets • Conditional PF • PT
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Automated salary calculation factoring working days, branch holidays, LOP, Sales Talk-Time, 50/50 revenue shortfall, conditional PF, ₹200 PT, and reimbursements.
          </p>
        </div>

        {isHrAdmin && canCreatePayroll && (
          <Button
            onClick={() => setIsGenerateOpen(true)}
            className="rounded-full bg-gradient-to-r from-[#588594] to-[#F0944D] text-white font-semibold text-xs px-5 py-2.5 shadow-xs cursor-pointer flex items-center gap-2 self-start sm:self-center"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Generate / Recalculate Payroll
          </Button>
        )}
      </div>

      {/* KPI Cards */}
      {activeTab !== "rules" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 shadow-2xs">
            <span className="text-xs font-semibold text-slate-400 block mb-1">
              Total Net Payable
            </span>
            <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
              ₹{totalNet.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </span>
            <span className="text-[11px] text-slate-400 block mt-0.5">
              {records.length} payroll records
            </span>
          </div>
          <div className="p-5 rounded-2xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-emerald-200/70 dark:border-emerald-900 shadow-2xs">
            <span className="text-xs font-semibold text-emerald-600 block mb-1">
              Disbursed &amp; Settled
            </span>
            <span className="text-xl font-bold text-emerald-800 dark:text-emerald-300">
              {paidCount} Salaries
            </span>
            <span className="text-[11px] text-slate-400 block mt-0.5">
              Credited to bank accounts
            </span>
          </div>
          <div className="p-5 rounded-2xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-amber-200/70 dark:border-amber-900 shadow-2xs">
            <span className="text-xs font-semibold text-amber-600 block mb-1">
              Pending Disbursals
            </span>
            <span className="text-xl font-bold text-amber-800 dark:text-amber-300">
              {pendingCount} Salaries
            </span>
            <span className="text-[11px] text-slate-400 block mt-0.5">
              Awaiting bank batch payment
            </span>
          </div>
        </div>
      )}

      {/* Tabs & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveTab("my")}
            className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "my"
                ? "bg-[#588594] text-white shadow-2xs"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            My Payslips ({myRecords.length})
          </button>

          {isHrAdmin && (
            <>
              <button
                onClick={() => setActiveTab("admin")}
                className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === "admin"
                    ? "bg-[#1E293B] text-white shadow-2xs"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Payroll Administration Desk ({allRecords.length})</span>
              </button>

              <button
                onClick={() => setActiveTab("rules")}
                className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === "rules"
                    ? "bg-[#F0944D] text-white shadow-2xs"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Payroll Rules &amp; Salary Structure</span>
              </button>
            </>
          )}
        </div>

        {activeTab === "admin" && isHrAdmin && (
          <div className="flex items-center gap-2">
            <select
              value={filterMonth}
              onChange={(e) => handleFilterChange(Number(e.target.value), filterYear)}
              className="h-9 px-3 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={filterYear}
              onChange={(e) => handleFilterChange(filterMonth, Number(e.target.value))}
              className="h-9 px-3 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 3: Payroll Rules & Salary Structure (HR Admin Only) */}
      {activeTab === "rules" && isHrAdmin ? (
        <div className="space-y-6">
          {/* Rules Form */}
          <div className="p-6 rounded-3xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Automated Deduction &amp; Compliance Rules
                </h3>
                <p className="text-[11px] text-slate-500">
                  Configure Talk-Time thresholds, Target Shortfall penalty %, and statutory Professional Tax without touching code.
                </p>
              </div>
              <Button
                size="sm"
                onClick={handleSaveRules}
                disabled={isPending}
                className="rounded-full bg-[#588594] hover:bg-[#466C78] text-white text-xs font-semibold px-5 gap-1.5"
              >
                <Save className="h-3.5 w-3.5" />
                {isPending ? "Saving..." : "Save Rules"}
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Min Daily TT (mins)
                </Label>
                <Input
                  type="number"
                  value={minDailyTt}
                  onChange={(e) => setMinDailyTt(Number(e.target.value))}
                  className="mt-1 h-9 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Min Monthly TT (mins)
                </Label>
                <Input
                  type="number"
                  value={minMonthlyTt}
                  onChange={(e) => setMinMonthlyTt(Number(e.target.value))}
                  className="mt-1 h-9 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  TT Penalty (₹ / min)
                </Label>
                <Input
                  type="number"
                  step="0.5"
                  value={ttPenaltyRate}
                  onChange={(e) => setTtPenaltyRate(Number(e.target.value))}
                  className="mt-1 h-9 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Target Shortfall Deduction (%)
                </Label>
                <Input
                  type="number"
                  step="0.5"
                  value={shortfallPct}
                  onChange={(e) => setShortfallPct(Number(e.target.value))}
                  className="mt-1 h-9 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Professional Tax (₹ / mo)
                </Label>
                <Input
                  type="number"
                  value={profTax}
                  onChange={(e) => setProfTax(Number(e.target.value))}
                  className="mt-1 h-9 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Staff Fixed & Variable Salary Structure */}
          <div className="p-6 rounded-3xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Employee Fixed &amp; Variable Salary Structure
                </h3>
                <p className="text-[11px] text-slate-500">
                  PF deduction applies strictly only when PF Applicable is checked AND PF Number is filled.
                </p>
              </div>
              <div className="relative w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <Input
                  placeholder="Search staff..."
                  value={salarySearch}
                  onChange={(e) => setSalarySearch(e.target.value)}
                  className="pl-8 h-9 rounded-full text-xs"
                />
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[1040px] text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-slate-800 text-[10px] uppercase text-slate-500 font-semibold">
                    <th className="py-2.5 px-3 rounded-l-xl">Employee</th>
                    <th className="py-2.5 px-3">Department / Branch</th>
                    <th className="py-2.5 px-3">PF Eligibility</th>
                    <th className="py-2.5 px-3">Fixed Salary (₹)</th>
                    <th className="py-2.5 px-3">Variable Salary (₹)</th>
                    <th className="py-2.5 px-3 rounded-r-xl text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staffSalaries
                    .filter((s) => {
                      const q = salarySearch.trim().toLowerCase();
                      return (
                        !q ||
                        s.name.toLowerCase().includes(q) ||
                        s.employeeId.toLowerCase().includes(q) ||
                        s.department.toLowerCase().includes(q)
                      );
                    })
                    .map((emp) => {
                      const pfEligible =
                        emp.pfApplicable && Boolean(emp.pfNumber?.trim());
                      const edited = salaryEdits[emp.id];
                      const fixedVal = edited?.fixedSalary ?? String(emp.fixedSalary);
                      const varVal = edited?.variableSalary ?? String(emp.variableSalary);

                      return (
                        <tr key={emp.id}>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {emp.name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {emp.employeeId}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            <div>{emp.department}</div>
                            <div className="text-[10px] text-slate-400">{emp.branch}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            {pfEligible ? (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                PF Active ({emp.pfNumber})
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 text-[10px] font-medium">
                                Exempt (₹0)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <Input
                              type="number"
                              value={fixedVal}
                              onChange={(e) =>
                                setSalaryEdits((prev) => ({
                                  ...prev,
                                  [emp.id]: {
                                    fixedSalary: e.target.value,
                                    variableSalary: varVal,
                                  },
                                }))
                              }
                              className="h-8 w-32 rounded-lg text-xs font-mono"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <Input
                              type="number"
                              value={varVal}
                              onChange={(e) =>
                                setSalaryEdits((prev) => ({
                                  ...prev,
                                  [emp.id]: {
                                    fixedSalary: fixedVal,
                                    variableSalary: e.target.value,
                                  },
                                }))
                              }
                              className="h-8 w-32 rounded-lg text-xs font-mono"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={savingEmpId === emp.id}
                              onClick={() => handleSaveStaffSalary(emp)}
                              className="h-8 rounded-full text-[11px] px-3 cursor-pointer"
                            >
                              {savingEmpId === emp.id ? "Saving..." : "Save"}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : records.length === 0 ? (
        <div className="text-center py-16 bg-white/60 dark:bg-slate-900/60 rounded-3xl border border-slate-200/60 dark:border-slate-800 p-8">
          <FileText className="h-10 w-10 mx-auto text-slate-300 mb-2" />
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
            No payroll records found for {MONTH_NAMES[filterMonth - 1]} {filterYear}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {isHrAdmin
              ? "Click 'Generate / Recalculate Payroll' above to run the automated engine."
              : "Payslips will appear here once processed by HR."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {canBulkDeletePayroll && (
            <div className="flex items-center justify-between px-4 py-2 rounded-2xl bg-white/75 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 shadow-2xs">
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  ref={(el) => {
                    if (el) {
                      el.indeterminate = getPageSelectionState(records.map((r) => r.id)).isIndeterminate;
                    }
                  }}
                  type="checkbox"
                  checked={getPageSelectionState(records.map((r) => r.id)).isAllPageSelected}
                  onChange={() => togglePageAll(records.map((r) => r.id))}
                  className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                />
                <span>Select All ({records.length})</span>
              </label>
            </div>
          )}

          {records.map((item) => (
            <div
              key={item.id}
              className="p-5 rounded-2xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all hover:border-[#ACCAD5]"
            >
              <div className="flex items-start gap-3 flex-1">
                {canBulkDeletePayroll && (
                  <div className="pt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleOne(item.id)}
                      className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                    />
                  </div>
                )}
                <div className="space-y-2 flex-1 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  {item.employeeName && (
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {item.employeeName} ({item.employeeId}) •{" "}
                    </span>
                  )}
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono">
                    {MONTH_NAMES[item.month - 1]} {item.year}
                  </h4>
                  {getStatusBadge(item.paymentStatus)}
                  {item.pfDeduction === 0 && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-medium">
                      PF: ₹0
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1 text-slate-600 dark:text-slate-300">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Gross (Fix + Var)</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      ₹{item.baseSalary.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Attendance / LOP</span>
                    <span className="font-semibold text-rose-600">
                      -₹{item.attendanceDeduction.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">TT + Shortfall</span>
                    <span className="font-semibold text-rose-600">
                      -₹{(item.ttDeduction + item.shortfallDeduction).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">PF + PT (₹200)</span>
                    <span className="font-semibold text-rose-600">
                      -₹{(item.pfDeduction + item.professionalTax).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Reimbursements</span>
                    <span className="font-semibold text-emerald-600">
                      +₹{item.reimbursementsAdded.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Net Disbursable</span>
                    <span className="font-bold text-slate-900 dark:text-white font-mono text-sm">
                      ₹{item.netPayable.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>

                {item.bankDetails && (
                  <div className="text-[11px] text-slate-400 pt-0.5">
                    Account: {item.bankDetails}
                    {item.paymentReference ? ` • UTR: ${item.paymentReference}` : ""}
                  </div>
                )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                {activeTab === "admin" && canApprovePayroll && item.paymentStatus === "PENDING" && (
                  <Button
                    size="sm"
                    onClick={() => handleOpenPay(item.id)}
                    disabled={isPending}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 rounded-xl shadow-2xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    Record Disbursal
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPayslipRecord(item)}
                  className="rounded-xl border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5 text-[#588594]" />
                  Breakdown
                </Button>

                {canExportPayroll && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadPayslipCsv(item)}
                    className="rounded-xl border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#F0944D]" />
                    Payslip
                  </Button>
                )}

                {isSuperAdmin && (
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => setDeleteTargetPayroll(item)}
                    className="h-8 w-8 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl"
                    title="Delete Payroll Record (Super Admin Only)"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Itemized Payslip Breakdown Modal */}
      <Dialog
        open={!!payslipRecord}
        onOpenChange={(open) => !open && setPayslipRecord(null)}
      >
        <DialogContent className="sm:max-w-[580px] max-h-[88vh] overflow-y-auto rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/80 dark:border-slate-800 p-6 shadow-2xl">
          {payslipRecord && (
            <div className="space-y-4 text-xs">
              <DialogHeader>
                <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Itemized Payslip • {MONTH_NAMES[payslipRecord.month - 1]}{" "}
                  {payslipRecord.year}
                </DialogTitle>
                <p className="text-xs text-slate-500">
                  {payslipRecord.employeeName || "Employee"} ({payslipRecord.employeeId}) •{" "}
                  {payslipRecord.department}
                </p>
              </DialogHeader>

              {payslipRecord.breakdown && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Working Days</span>
                    <strong>{payslipRecord.breakdown.workingDaysInMonth}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Present / Half</span>
                    <strong>
                      {payslipRecord.breakdown.presentDays} / {payslipRecord.breakdown.halfDays}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Branch Holidays</span>
                    <strong>{payslipRecord.breakdown.branchHolidaysCount}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">LOP Days</span>
                    <strong className="text-rose-600">{payslipRecord.breakdown.lopDays}</strong>
                  </div>
                </div>
              )}

              <div className="space-y-2 rounded-2xl border border-slate-200/80 dark:border-slate-700 p-4">
                <div className="font-bold uppercase text-[10px] tracking-wider text-slate-400">
                  Earnings
                </div>
                <div className="flex justify-between">
                  <span>Fixed Salary</span>
                  <span className="font-mono font-semibold">
                    ₹{(payslipRecord.breakdown?.fixedSalary ?? payslipRecord.baseSalary).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Variable Salary</span>
                  <span className="font-mono font-semibold">
                    ₹{payslipRecord.variablePay.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-600">
                  <span>Approved Reimbursements</span>
                  <span className="font-mono font-semibold">
                    +₹{payslipRecord.reimbursementsAdded.toLocaleString("en-IN")}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 font-bold uppercase text-[10px] tracking-wider text-slate-400">
                  Deductions
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>Attendance / LOP Deduction</span>
                  <span className="font-mono font-semibold">
                    -₹{payslipRecord.attendanceDeduction.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>
                    Sales Talk-Time Deduction
                    {payslipRecord.breakdown?.isSalesStaff &&
                      ` (${payslipRecord.breakdown.actualMonthlyTtMinutes}m / ${payslipRecord.breakdown.requiredMonthlyTtMinutes}m)`}
                  </span>
                  <span className="font-mono font-semibold">
                    -₹{payslipRecord.ttDeduction.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>Target Shortfall Deduction</span>
                  <span className="font-mono font-semibold">
                    -₹{payslipRecord.shortfallDeduction.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>
                    PF Deduction{" "}
                    <span className="text-[10px] text-slate-400 font-normal">
                      ({payslipRecord.breakdown?.pfReason || "Conditional PF"})
                    </span>
                  </span>
                  <span className="font-mono font-semibold">
                    -₹{payslipRecord.pfDeduction.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>Professional Tax (PT)</span>
                  <span className="font-mono font-semibold">
                    -₹{payslipRecord.professionalTax.toLocaleString("en-IN")}
                  </span>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex justify-between text-sm font-extrabold text-slate-900 dark:text-white">
                  <span>Net Payable Salary</span>
                  <span className="font-mono">
                    ₹{payslipRecord.netPayable.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleDownloadPayslipCsv(payslipRecord)}
                  className="rounded-full text-xs gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download CSV
                </Button>
                <Button
                  size="sm"
                  onClick={() => setPayslipRecord(null)}
                  className="rounded-full text-xs bg-slate-900 text-white"
                >
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Generate Payroll Dialog */}
      <Dialog open={isGenerateOpen} onOpenChange={setIsGenerateOpen}>
        <DialogContent className="sm:max-w-[440px] rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/80 dark:border-slate-800 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
              Generate / Recalculate Monthly Payroll
            </DialogTitle>
            <p className="text-xs text-slate-500">
              Runs idempotently per employee for the selected month/year using live Attendance, Branch Holidays, Sales Talk-Time, Targets, Conditional PF, ₹200 PT, and Reimbursements.
            </p>
          </DialogHeader>

          <form onSubmit={handleGeneratePayroll} className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                  Month (1 - 12) *
                </Label>
                <Input
                  type="number"
                  min="1"
                  max="12"
                  value={genMonth}
                  onChange={(e) => setGenMonth(parseInt(e.target.value) || 1)}
                  className="mt-1 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                  required
                />
              </div>
              <div>
                <Label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                  Year *
                </Label>
                <Input
                  type="number"
                  min="2024"
                  max="2030"
                  value={genYear}
                  onChange={(e) => setGenYear(parseInt(e.target.value) || 2026)}
                  className="mt-1 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                  required
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsGenerateOpen(false)}
                className="rounded-full text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isPending}
                className="rounded-full text-xs font-semibold px-5 bg-gradient-to-r from-[#588594] to-[#F0944D] text-white cursor-pointer"
              >
                {isPending ? "Calculating..." : "Run Payroll Engine"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Disbursal Payment Dialog */}
      <Dialog open={payModalOpen} onOpenChange={setPayModalOpen}>
        <DialogContent className="sm:max-w-[420px] rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/80 dark:border-slate-800 p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
              Record Salary Disbursal
            </DialogTitle>
            <p className="text-xs text-slate-500 mt-1">
              Confirm bank NEFT/RTGS transaction reference for this salary credit.
            </p>
          </DialogHeader>

          <div className="space-y-3 mt-3">
            <div>
              <Label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                Bank UTR / Transaction Reference
              </Label>
              <Input
                placeholder="e.g. ICICI260938472910"
                value={utrRef}
                onChange={(e) => setUtrRef(e.target.value)}
                className="mt-1 bg-slate-50 dark:bg-slate-800 text-xs font-semibold font-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPayModalOpen(false)}
                className="rounded-full text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleConfirmPay}
                disabled={isPending}
                className="rounded-full text-xs font-semibold px-5 text-white bg-slate-900 hover:bg-black cursor-pointer"
              >
                {isPending ? "Confirming..." : "Confirm & Notify Employee"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <SuperAdminDeleteDialog
        open={Boolean(deleteTargetPayroll)}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetPayroll(null);
        }}
        entityName="Payroll Record"
        recordLabel={
          deleteTargetPayroll
            ? `${deleteTargetPayroll.employeeName || deleteTargetPayroll.employeeId} — ${MONTH_NAMES[deleteTargetPayroll.month - 1]} ${deleteTargetPayroll.year}`
            : ""
        }
        isDeleting={isDeletingPayroll}
        onConfirm={handleConfirmDeletePayroll}
      />

      <SuperAdminBulkActionBar
        isSuperAdmin={canBulkDeletePayroll}
        selectedCount={selectedIds.length}
        moduleName="Payroll"
        onClear={clearSelection}
        isDeleting={isBulkDeleting}
        onConfirmDelete={() =>
          runBulkDelete({
            moduleKey: "payroll",
            onDeleted: (deletedIds) => {
              setMyRecords((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
              setAllRecords((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
              router.refresh();
            },
          })
        }
      />
    </div>
    </PermissionGuard>
  );
}

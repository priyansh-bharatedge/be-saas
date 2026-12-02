import { z } from "zod";

export const salesTargetSchema = z.object({
  bdmId: z.string().min(1, "BDM is required"),
  month: z.coerce.number().min(1, "Month must be between 1 and 12").max(12),
  year: z.coerce.number().min(2020).max(2035),
  targetAmount: z.coerce.number().min(0, "Target amount must be positive"),
  targetDealsCount: z.coerce.number().min(0).optional().default(0),
  remarks: z.string().optional().or(z.literal("")),
});

export type SalesTargetFormData = z.infer<typeof salesTargetSchema>;

export interface SalesKpiMetrics {
  totalQuotations: number;
  totalPaymentRecords: number;
  totalRevenue: number;
  verifiedRevenue: number;
  unverifiedRevenue: number;
  crmPendingCount: number;

  bookedDealAmount: number;
  totalGst: number;
  totalWithoutGst: number;
  receivedGst: number;
  receivedWithoutGst: number;
  totalOutsourceCost: number;

  targetAmount: number;
  targetDealsCount?: number;
  achievedAmount: number;
  achievedDealsCount: number;
  shortfallAmount: number;
  achievementRate: number;

  receivedAmount?: number;
  pendingAmount?: number;
  dailyCalls?: number;
  dailyTalkTimeMinutes?: number;
  monthlyCalls?: number;
  monthlyTalkTimeMinutes?: number;
  talkTimeHours?: number;
  avgDailyTalkTimeMinutes?: number;
  activeCallDays?: number;
}

export interface SalesTopServiceItem {
  serviceName: string;
  teamType: string;
  dealCount: number;
  revenue: number;
  sharePct: number;
}

export interface SalesPipelineSummary {
  leadsCount: number;
  leadsByStatus: Record<string, number>;
  prospectRowsCount: number;
  funnelEntriesCount: number;
  funnelDueTodayCount: number;
  funnelMissedCount: number;
  funnelConvertedCount: number;
  quotationsCount: number;
  quotationsValue: number;
  dealsTotalCount: number;
  dealsByStage: Record<string, number>;
}

export interface BdmPerformanceSummary {
  bdmId: string;
  bdmName: string;
  bdmEmail: string;
  tlId: string | null;
  tlName: string | null;
  metrics: SalesKpiMetrics;
}

export interface TlTeamPerformance {
  tlId: string;
  tlName: string;
  teamMembers: BdmPerformanceSummary[];
  teamTotals: SalesKpiMetrics;
}

export interface AccountsDashboardMetrics {
  totalRevenue: number;
  receivedAmount: number;
  pendingAmount: number;
  totalGst: number;
  withoutGst: number;
  receivedGst: number;
  receivedWithoutGst: number;
  totalOutsourceCost: number;

  bsplReceived: number;
  bsplPending: number;
  bsplDealsCount: number;

  bsaplReceived: number;
  bsaplPending: number;
  bsaplDealsCount: number;

  unverifiedPaymentsCount: number;
  unverifiedPaymentsAmount: number;
  verifiedPaymentsCount: number;
  verifiedPaymentsAmount: number;
  rejectedPaymentsCount: number;
  rejectedPaymentsAmount: number;

  recentPayments: Array<{
    id: string;
    receiptNumber: string;
    amount: number;
    bankType: string;
    paymentType: string;
    status: string;
    clientName: string;
    recordedByName?: string;
    date: string;
  }>;
  collectionRatePct: number;
  pendingBalanceDealsCount: number;
  pendingBalanceDeals: Array<{
    id: string;
    dealNumber: string;
    companyName: string;
    contactName: string;
    totalValue: number;
    amountReceived: number;
    amountPending: number;
    accountsStatus: string;
    bookingDate: string;
  }>;
}

export interface LegalDashboardMetrics {
  totalAssignedCount: number;
  dealsPendingReviewCount: number;
  legalDocsSentCount: number;
  legalDocsReceivedCount: number;
  dealsForwardedToOperationsCount: number;
  onHoldOrRejectedCount: number;
  avgTurnaroundDays: number;
  recentLegalDeals: Array<{
    id: string;
    dealNumber: string;
    title: string;
    clientName: string;
    companyName: string;
    totalValue: number;
    internalLegalStatus: string;
    accountsStatus: string;
    bookingDate: string;
    legalRemarks?: string | null;
  }>;
}

export interface OperationDrillItem {
  id: string;
  operationNumber: string;
  dealId: string;
  dealNumber: string;
  companyName: string;
  serviceName: string;
  teamType: string;
  stage: string;
  internalStage: string;
  status: string;
  assignedTlName: string | null;
  assignedTmName: string | null;
  qualityScore: number | null;
  updatedAt: string;
}

export interface OperationStepActivityItem {
  stepKey: string;
  stepLabel: string;
  count: number;
  files: OperationDrillItem[];
}

export interface OperationMemberBreakdownItem {
  employeeId: string;
  employeeName: string;
  role: string;
  filesHandled: number;
  activeCount: number;
  qualityCount: number;
  completedCount: number;
  stepsCompleted: number;
}

export interface OperationsDashboardMetrics {
  totalFilesHandled: number;
  sentToQualityCount: number;
  revisionNeededCount: number;
  workloadByTeam: Record<
    string,
    { total: number; active: number; quality: number; completed: number }
  >;
  activeFilesCount: number;
  completedFilesCount: number;
  unassignedQueueCount: number;
  recentOperations: OperationDrillItem[];
  allHandledFiles: OperationDrillItem[];
  activeFilesList: OperationDrillItem[];
  sentToQualityFilesList: OperationDrillItem[];
  completedFilesList: OperationDrillItem[];
  stepActivity: OperationStepActivityItem[];
  memberBreakdown: OperationMemberBreakdownItem[];
}

export interface QualityDashboardMetrics {
  allFilesCount: number;
  pendingAuditCount: number;
  completedAuditCount: number;
  dealsInQualityCount: number;
  averageScore: number;
  highQualityCount: number;
  returnedForRevisionCount: number;
  breakdownByTeamType: Record<
    string,
    { total: number; pending: number; passed: number; rework: number; avgScore: number }
  >;
  recentQualityOperations: OperationDrillItem[];
  recentQualityDeals: Array<{
    id: string;
    dealNumber: string;
    companyName: string;
    totalValue: number;
    isQualityPassed: boolean;
    qualityRemarks: string | null;
    updatedAt: string;
  }>;
}

export interface DashboardScopeInfo {
  mode: "OWN" | "TEAM" | "DEPARTMENT" | "ORG";
  canSwitchScope: boolean;
  canSwitchDepartment: boolean;
  canSelectTl: boolean;
  canSelectEmployee: boolean;
  activeScopeLabel: string;
  selectedDepartment: string;
  selectedTlId: string;
  selectedEmployeeId: string;
  availableDepartments: string[];
  availableTls: Array<{ id: string; name: string; department: string }>;
  availableEmployees: Array<{
    id: string;
    name: string;
    department: string;
    systemRole: string;
    tlId: string | null;
  }>;
}

export interface DashboardData {
  userDepartment: string;
  userSystemRole: string;
  userName: string;
  userId: string;
  isSuperAdmin: boolean;
  isSalesHod: boolean;
  isSalesTl: boolean;
  isSalesTm: boolean;
  selectedMonth: number;
  selectedYear: number;
  dateRange: {
    range: string;
    startDate: string;
    endDate: string;
    label: string;
    monthsInRange: number;
  };
  scopeInfo: DashboardScopeInfo;
  salesData: {
    personalMetrics?: SalesKpiMetrics;
    teamPerformance?: TlTeamPerformance;
    orgPerformance?: {
      summary: SalesKpiMetrics;
      teams: TlTeamPerformance[];
      allBdms: BdmPerformanceSummary[];
    };
    scopedSummary: SalesKpiMetrics;
    topServices: SalesTopServiceItem[];
    pipeline: SalesPipelineSummary;
    activeBdmsList: Array<{ id: string; name: string; department: string }>;
  };
  accountsData: AccountsDashboardMetrics;
  legalData: LegalDashboardMetrics;
  operationsData: OperationsDashboardMetrics;
  qualityData: QualityDashboardMetrics;
}

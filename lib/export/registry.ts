import { db } from "@/lib/db";
import type { PermissionProduct } from "@/lib/auth/permission-defaults";

export type ExportDataType =
  | "text"
  | "number"
  | "currency"
  | "date"
  | "select"
  | "boolean";

export type ExportRelationType =
  | "primary"
  | "belongsTo"
  | "hasMany"
  | "customJson";

export interface ExportFieldOption {
  label: string;
  value: string;
}

export interface ExportFieldDef {
  key: string;
  label: string;
  group: string;
  dataType: ExportDataType;
  filterable: boolean;
  selectable: boolean;
  options?: ExportFieldOption[];
  relationType?: ExportRelationType;
  defaultSelected?: boolean;
}

export interface ExportModuleMeta {
  key: string;
  label: string;
  product: "CRM" | "HRMS" | "SUPPORT";
  permissionProduct: PermissionProduct;
  permissionModuleKey: string;
  description: string;
  supportsChildExpansion?: boolean;
  childRelationLabel?: string;
  fields: ExportFieldDef[];
}

function f(
  key: string,
  label: string,
  group: string,
  dataType: ExportDataType = "text",
  opts: Partial<ExportFieldDef> = {}
): ExportFieldDef {
  return {
    key,
    label,
    group,
    dataType,
    filterable: opts.filterable ?? true,
    selectable: opts.selectable ?? true,
    relationType: opts.relationType ?? "primary",
    options: opts.options,
    defaultSelected: opts.defaultSelected,
  };
}

export const EXPORT_MODULE_REGISTRY: Record<string, ExportModuleMeta> = {
  deals: {
    key: "deals",
    label: "Deals",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "deals",
    description: "Booked commercial deals, client/company master links, services subform, payments & operations.",
    supportsChildExpansion: true,
    childRelationLabel: "Deal Services Subform",
    fields: [
      f("dealNumber", "Deal Number", "Primary Fields", "text", { defaultSelected: true }),
      f("title", "Deal Title", "Primary Fields", "text", { defaultSelected: true }),
      f("bookingDate", "Booking Date", "Primary Fields", "date", { defaultSelected: true }),
      f("stage", "Pipeline Stage", "Primary Fields", "select", {
        defaultSelected: true,
        options: [
          { label: "LEAD", value: "LEAD" },
          { label: "PROPOSAL", value: "PROPOSAL" },
          { label: "NEGOTIATION", value: "NEGOTIATION" },
          { label: "CLOSED_WON", value: "CLOSED_WON" },
          { label: "CLOSED_LOST", value: "CLOSED_LOST" },
        ],
      }),
      f("accountsStatus", "Accounts Status", "Primary Fields", "select", {
        defaultSelected: true,
        options: [
          { label: "Draft", value: "DRAFT" },
          { label: "Pending Accounts", value: "PENDING_ACCOUNTS" },
          { label: "Handed to Legal", value: "SENT_TO_LEGAL" },
          { label: "In Operations", value: "SENT_TO_OPERATION" },
          { label: "Quality Audit", value: "QUALITY" },
        ],
      }),
      f("internalLegalStatus", "Legal Status", "Primary Fields", "select"),
      f("teamType", "Team Type", "Primary Fields", "select"),
      f("subTotal", "Subtotal (Excl. GST)", "Primary Fields", "currency"),
      f("gstAmount", "GST Amount (₹)", "Primary Fields", "currency"),
      f("totalValue", "Total Deal Value (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("amountReceived", "Amount Received (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("amountPending", "Pending Receivable (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("panNumber", "PAN Number", "Primary Fields", "text"),
      f("gstNumber", "GST Number", "Primary Fields", "text"),
      f("state", "Deal State", "Primary Fields", "text"),
      f("bankEntity", "Bank Entity", "Primary Fields", "select"),
      f("notes", "Deal Notes", "Primary Fields", "text"),
      f("legalRemarks", "Legal Remarks", "Primary Fields", "text"),
      f("createdAt", "Created At", "Primary Fields", "date"),

      // Related Client
      f("client.name", "Client Name", "Related: Client", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("client.phone", "Client Phone", "Related: Client", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("client.email", "Client Email", "Related: Client", "text", { relationType: "belongsTo" }),
      f("client.state", "Client State", "Related: Client", "text", { relationType: "belongsTo" }),
      f("client.city", "Client City", "Related: Client", "text", { relationType: "belongsTo" }),
      f("client.panNumber", "Client PAN", "Related: Client", "text", { relationType: "belongsTo" }),
      f("client.gstNumber", "Client GST", "Related: Client", "text", { relationType: "belongsTo" }),

      // Related Company
      f("company.name", "Company Name", "Related: Company", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("company.companyType", "Company Type", "Related: Company", "select", { relationType: "belongsTo" }),
      f("company.address", "Company Address", "Related: Company", "text", { relationType: "belongsTo" }),

      // Related Staff
      f("assignedEmployee.name", "Primary BDM", "Related: Ownership", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("assignedEmployee.department", "Primary BDM Dept", "Related: Ownership", "select", { relationType: "belongsTo" }),
      f("assignedEmployee.branch", "Branch", "Related: Ownership", "select", { relationType: "belongsTo" }),
      f("partnerBdm.name", "Partner BDM", "Related: Ownership", "select", { relationType: "belongsTo" }),

      // Related HasMany: Deal Services Subform
      f("services.serviceName", "Service Name", "Related: Deal Services Subform", "select", { relationType: "hasMany", defaultSelected: true }),
      f("services.totalPrice", "Service Agreement (₹)", "Related: Deal Services Subform", "currency", { relationType: "hasMany" }),
      f("services.withoutGstAmount", "Service Excl. GST (₹)", "Related: Deal Services Subform", "currency", { relationType: "hasMany" }),
      f("services.gstAmount", "Service GST (₹)", "Related: Deal Services Subform", "currency", { relationType: "hasMany" }),
      f("services.amountReceived", "Service Received (₹)", "Related: Deal Services Subform", "currency", { relationType: "hasMany" }),
      f("services.amountPending", "Service Pending (₹)", "Related: Deal Services Subform", "currency", { relationType: "hasMany" }),
      f("services.teamType", "Service Team Type", "Related: Deal Services Subform", "select", { relationType: "hasMany" }),

      // Related HasMany: Payments & Operations
      f("payments.receiptNumber", "Payment Receipt #s", "Related: Payments & Operations", "text", { relationType: "hasMany" }),
      f("payments.status", "Payment Status", "Related: Payments & Operations", "select", { relationType: "hasMany" }),
      f("internalOperations.operationNumber", "Operation #s", "Related: Payments & Operations", "text", { relationType: "hasMany" }),
      f("internalOperations.internalStage", "Operation Stage", "Related: Payments & Operations", "select", { relationType: "hasMany" }),
      f("internalOperations.assignedTlName", "Operation TL", "Related: Payments & Operations", "select", { relationType: "hasMany" }),
      f("internalOperations.assignedTmName", "Operation TM", "Related: Payments & Operations", "select", { relationType: "hasMany" }),
    ],
  },

  deal_services_subform: {
    key: "deal_services_subform",
    label: "Deal Services Subform",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "deals",
    description: "Line-item service breakdown, GST split, payment stages, and linked operations per deal.",
    fields: [
      f("serviceName", "Service Name", "Primary Fields", "select", { defaultSelected: true }),
      f("teamType", "Team Type", "Primary Fields", "select", { defaultSelected: true }),
      f("totalPrice", "Total Price (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("withoutGstAmount", "Excl. GST (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("gstAmount", "GST Amount (₹)", "Primary Fields", "currency"),
      f("amountReceived", "Amount Received (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("amountPending", "Amount Pending (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("paymentType", "Payment Type", "Primary Fields", "select"),
      f("paymentStage", "Payment Stage", "Primary Fields", "text"),
      f("legalStatus", "Legal Status", "Primary Fields", "select"),
      f("remarks", "Service Remarks", "Primary Fields", "text"),
      f("deal.dealNumber", "Parent Deal #", "Related: Parent Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.companyName", "Company Name", "Related: Parent Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.contactName", "Client Name", "Related: Parent Deal", "text", { relationType: "belongsTo" }),
      f("deal.bookingDate", "Booking Date", "Related: Parent Deal", "date", { relationType: "belongsTo" }),
      f("deal.assignedEmployeeName", "Primary BDM", "Related: Parent Deal", "select", { relationType: "belongsTo" }),
    ],
  },

  internal_operations: {
    key: "internal_operations",
    label: "Internal Operations",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "operations",
    description: "1-per-service execution files, TL/TM/CA assignments, workflowData & quality review.",
    fields: [
      f("operationNumber", "Operation #", "Primary Fields", "text", { defaultSelected: true }),
      f("serviceName", "Service Name", "Primary Fields", "select", { defaultSelected: true }),
      f("teamType", "Team Type", "Primary Fields", "select", { defaultSelected: true }),
      f("stage", "Workflow Stage", "Primary Fields", "select", {
        defaultSelected: true,
        options: [
          { label: "Operation", value: "OPERATION" },
          { label: "Quality", value: "QUALITY" },
        ],
      }),
      f("internalStage", "Operation Stage", "Primary Fields", "select", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select"),
      f("incubatorName", "Incubator Name", "Primary Fields", "text"),
      f("applicationId", "Application ID", "Primary Fields", "text"),
      f("projectAssignDate", "Project Assign Date", "Primary Fields", "date", { defaultSelected: true }),
      f("dueDate", "Due Date", "Primary Fields", "date"),
      f("completionDate", "Completion Date", "Primary Fields", "date"),
      f("qualityScore", "Quality Score", "Primary Fields", "number"),
      f("qualityFeedback", "Quality Feedback", "Primary Fields", "text"),
      f("createdAt", "Created At", "Primary Fields", "date"),

      // Related Deal & Staff
      f("deal.dealNumber", "Parent Deal #", "Related: Parent Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.companyName", "Company Name", "Related: Parent Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.contactName", "Client Name", "Related: Parent Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.contactPhone", "Client Phone", "Related: Parent Deal", "text", { relationType: "belongsTo" }),
      f("deal.contactEmail", "Client Email", "Related: Parent Deal", "text", { relationType: "belongsTo" }),
      f("deal.totalValue", "Deal Total Value (₹)", "Related: Parent Deal", "currency", { relationType: "belongsTo" }),
      f("deal.bookingDate", "Deal Booking Date", "Related: Parent Deal", "date", { relationType: "belongsTo" }),
      f("deal.assignedEmployeeName", "Deal BDM", "Related: Parent Deal", "select", { relationType: "belongsTo" }),
      f("assignedTl.name", "Assigned TL", "Related: Assignment", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("assignedTm.name", "Assigned TM", "Related: Assignment", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("caCs1.name", "CA / CS 1", "Related: Assignment", "select", { relationType: "belongsTo" }),
      f("caCs2.name", "CA / CS 2", "Related: Assignment", "select", { relationType: "belongsTo" }),
      f("workflowData.companyType", "Company Type (Workflow)", "Custom / Workflow Data", "select", { relationType: "customJson" }),
    ],
  },

  sales_funnel: {
    key: "sales_funnel",
    label: "Sales Funnel",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "sales_funnel",
    description: "BDM funnel entries, follow-up dates, escalations, and live Manage Columns custom fields.",
    fields: [
      f("companyName", "Company Name", "Primary Fields", "text", { defaultSelected: true }),
      f("contactPersonName", "Contact Name", "Primary Fields", "text", { defaultSelected: true }),
      f("phone", "Phone Number", "Primary Fields", "text", { defaultSelected: true }),
      f("email", "Email", "Primary Fields", "text"),
      f("city", "City", "Primary Fields", "text"),
      f("state", "State", "Primary Fields", "text"),
      f("serviceInquired", "Service Inquired", "Primary Fields", "text", { defaultSelected: true }),
      f("ticketSize", "Ticket Size (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("followUpDate", "Follow-Up Date", "Primary Fields", "date", { defaultSelected: true }),
      f("isMissedFollowUp", "Is Missed Follow-Up", "Primary Fields", "boolean"),
      f("isOpenPool", "In Open Pool", "Primary Fields", "boolean"),
      f("remark", "BDM Remark", "Primary Fields", "text"),
      f("tlRemark", "TL Remark", "Primary Fields", "text"),
      f("followUpApprovalStatus", "HOD Approval Status", "Primary Fields", "select"),
      f("importedAt", "Imported At", "Primary Fields", "date"),
      f("bdm.name", "BDM Owner", "Related: Sheet & Owner", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("bdm.branch", "BDM Branch", "Related: Sheet & Owner", "select", { relationType: "belongsTo" }),
      f("sheet.name", "Funnel Sheet Name", "Related: Sheet & Owner", "select", { relationType: "belongsTo" }),
    ],
  },

  leads: {
    key: "leads",
    label: "Leads",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "leads",
    description: "Inbound & outbound lead registry, qualification status, and assigned executives.",
    fields: [
      f("leadNumber", "Lead #", "Primary Fields", "text", { defaultSelected: true }),
      f("name", "Lead Name", "Primary Fields", "text", { defaultSelected: true }),
      f("phone", "Phone", "Primary Fields", "text", { defaultSelected: true }),
      f("email", "Email", "Primary Fields", "text"),
      f("companyName", "Company Name", "Primary Fields", "text", { defaultSelected: true }),
      f("source", "Lead Source", "Primary Fields", "select", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("estimatedBudget", "Estimated Budget (₹)", "Primary Fields", "currency"),
      f("notes", "Notes", "Primary Fields", "text"),
      f("createdAt", "Created Date", "Primary Fields", "date", { defaultSelected: true }),
      f("assignedEmployee.name", "Assigned Executive", "Related: Ownership", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("assignedEmployee.branch", "Branch", "Related: Ownership", "select", { relationType: "belongsTo" }),
    ],
  },

  prospects: {
    key: "prospects",
    label: "Prospects",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "prospects",
    description: "Prospect master spreadsheet rows, assigned BDMs, and custom dynamic columns.",
    fields: [
      f("sheet.name", "Prospect Sheet", "Related: Sheet & Owner", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("assignedBdm.name", "Assigned BDM", "Related: Sheet & Owner", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("updatedAt", "Last Updated", "Primary Fields", "date", { defaultSelected: true }),
    ],
  },

  quotations: {
    key: "quotations",
    label: "Quotations",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "quotations",
    description: "Commercial proposals, GST totals, validity dates, and converted deal links.",
    supportsChildExpansion: true,
    childRelationLabel: "Quotation Services",
    fields: [
      f("quotationNumber", "Quotation #", "Primary Fields", "text", { defaultSelected: true }),
      f("clientName", "Client Name", "Primary Fields", "text", { defaultSelected: true }),
      f("clientPhone", "Client Phone", "Primary Fields", "text", { defaultSelected: true }),
      f("clientEmail", "Client Email", "Primary Fields", "text"),
      f("companyName", "Company Name", "Primary Fields", "text", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("subTotal", "Subtotal (₹)", "Primary Fields", "currency"),
      f("gstAmount", "GST Amount (₹)", "Primary Fields", "currency"),
      f("grandTotal", "Grand Total (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("validUntil", "Valid Until", "Primary Fields", "date"),
      f("createdAt", "Created Date", "Primary Fields", "date", { defaultSelected: true }),
      f("preparedBy.name", "Prepared By", "Related: Ownership", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.dealNumber", "Converted Deal #", "Related: Deal", "text", { relationType: "belongsTo" }),
    ],
  },

  payment_records: {
    key: "payment_records",
    label: "Payment Records",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "payment_records",
    description: "Payment receipts, BSPL/BSAPL segregation, UTR refs, and accounts verification.",
    fields: [
      f("receiptNumber", "Receipt #", "Primary Fields", "text", { defaultSelected: true }),
      f("amount", "Amount (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("bankType", "Bank Entity", "Primary Fields", "select", { defaultSelected: true }),
      f("paymentType", "Payment Type", "Primary Fields", "select", { defaultSelected: true }),
      f("paymentMode", "Payment Mode", "Primary Fields", "select", { defaultSelected: true }),
      f("transactionRef", "UTR / Transaction Ref #", "Primary Fields", "text"),
      f("status", "Verification Status", "Primary Fields", "select", { defaultSelected: true }),
      f("paymentDate", "Payment Date", "Primary Fields", "date", { defaultSelected: true }),
      f("verifiedAt", "Verified Date", "Primary Fields", "date"),
      f("remarks", "Remarks", "Primary Fields", "text"),
      f("client.name", "Client Name", "Related: Client & Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("client.phone", "Client Phone", "Related: Client & Deal", "text", { relationType: "belongsTo" }),
      f("deal.dealNumber", "Linked Deal #", "Related: Client & Deal", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("deal.companyName", "Company Name", "Related: Client & Deal", "text", { relationType: "belongsTo" }),
      f("recordedBy.name", "Recorded By (BDM)", "Related: Staff", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("verifiedBy.name", "Verified By", "Related: Staff", "select", { relationType: "belongsTo" }),
    ],
  },

  sales_reports: {
    key: "sales_reports",
    label: "Sales Reports",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "sales_reports",
    description: "Daily talk-time, call counts, disposition aggregations, and custom Manage Columns.",
    fields: [
      f("reportDate", "Report Date", "Primary Fields", "date", { defaultSelected: true }),
      f("bdmName", "BDM Name", "Primary Fields", "select", { defaultSelected: true }),
      f("bdmEmail", "BDM Email", "Primary Fields", "text"),
      f("totalCalls", "Total Calls", "Primary Fields", "number", { defaultSelected: true }),
      f("connectedCalls", "Connected Calls", "Primary Fields", "number"),
      f("talkTimeMinutes", "Talk Time (Mins)", "Primary Fields", "number", { defaultSelected: true }),
      f("branch", "Branch", "Primary Fields", "select"),
    ],
  },

  clients: {
    key: "clients",
    label: "Clients",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "clients",
    description: "Verified master client records, contact numbers, PAN/GST, and account managers.",
    fields: [
      f("clientNumber", "Client #", "Primary Fields", "text", { defaultSelected: true }),
      f("name", "Client Name", "Primary Fields", "text", { defaultSelected: true }),
      f("phone", "Phone", "Primary Fields", "text", { defaultSelected: true }),
      f("alternatePhone", "Alternate Phone", "Primary Fields", "text"),
      f("email", "Email", "Primary Fields", "text", { defaultSelected: true }),
      f("companyName", "Company Name", "Primary Fields", "text", { defaultSelected: true }),
      f("panNumber", "PAN Number", "Primary Fields", "text"),
      f("gstNumber", "GST Number", "Primary Fields", "text"),
      f("city", "City", "Primary Fields", "text"),
      f("state", "State", "Primary Fields", "text"),
      f("createdAt", "Created Date", "Primary Fields", "date"),
      f("assignedEmployee.name", "Account Manager", "Related: Ownership", "select", { relationType: "belongsTo", defaultSelected: true }),
    ],
  },

  companies: {
    key: "companies",
    label: "Companies",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "companies",
    description: "Registered corporate entities, GSTIN/PAN, incorporation dates, and locations.",
    fields: [
      f("name", "Company Name", "Primary Fields", "text", { defaultSelected: true }),
      f("companyType", "Company Type", "Primary Fields", "select", { defaultSelected: true }),
      f("panNumber", "PAN Number", "Primary Fields", "text", { defaultSelected: true }),
      f("gstNumber", "GST Number", "Primary Fields", "text", { defaultSelected: true }),
      f("incorporatedDate", "Incorporation Date", "Primary Fields", "date"),
      f("city", "City", "Primary Fields", "text"),
      f("state", "State", "Primary Fields", "text", { defaultSelected: true }),
      f("address", "Address", "Primary Fields", "text"),
      f("createdAt", "Created Date", "Primary Fields", "date"),
    ],
  },

  services: {
    key: "services",
    label: "Services",
    product: "CRM",
    permissionProduct: "CRM",
    permissionModuleKey: "services",
    description: "Master service catalog, pricing tiers, government/professional fees, and GST rates.",
    fields: [
      f("name", "Service Name", "Primary Fields", "text", { defaultSelected: true }),
      f("code", "Service Code", "Primary Fields", "text"),
      f("category", "Category", "Primary Fields", "select", { defaultSelected: true }),
      f("minimumPrice", "Min Price (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("outsourceCost", "Outsource Cost (₹)", "Primary Fields", "currency"),
      f("govtFee", "Govt Fee (₹)", "Primary Fields", "currency"),
      f("profFee", "Prof Fee (₹)", "Primary Fields", "currency"),
      f("defaultGstRate", "Default GST %", "Primary Fields", "number", { defaultSelected: true }),
      f("isActive", "Active", "Primary Fields", "boolean", { defaultSelected: true }),
    ],
  },

  employees: {
    key: "employees",
    label: "Employees",
    product: "HRMS",
    permissionProduct: "HRMS",
    permissionModuleKey: "employees",
    description: "Workforce directory, departments, designations, branches, and reporting managers.",
    fields: [
      f("employeeId", "Employee ID", "Primary Fields", "text", { defaultSelected: true }),
      f("fullName", "Full Name", "Primary Fields", "text", { defaultSelected: true }),
      f("workEmail", "Work Email", "Primary Fields", "text", { defaultSelected: true }),
      f("phone", "Phone", "Primary Fields", "text"),
      f("department", "Department", "Primary Fields", "select", { defaultSelected: true }),
      f("designation", "Designation", "Primary Fields", "text", { defaultSelected: true }),
      f("systemRole", "System Role", "Primary Fields", "select"),
      f("branch", "Branch", "Primary Fields", "select", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("dateOfJoining", "Joining Date", "Primary Fields", "date"),
      f("reportingManager.name", "Reporting Manager", "Related: Hierarchy", "select", { relationType: "belongsTo" }),
    ],
  },

  attendance: {
    key: "attendance",
    label: "Attendance",
    product: "HRMS",
    permissionProduct: "HRMS",
    permissionModuleKey: "attendance",
    description: "Daily attendance logs, IST clock-in/out timestamps, working hours, and break minutes.",
    fields: [
      f("date", "Attendance Date", "Primary Fields", "date", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("arrivalCategory", "Arrival Category", "Primary Fields", "select"),
      f("clockInTime", "Clock-In Time", "Primary Fields", "text", { defaultSelected: true }),
      f("clockOutTime", "Clock-Out Time", "Primary Fields", "text", { defaultSelected: true }),
      f("totalActiveHours", "Total Working Hours", "Primary Fields", "number", { defaultSelected: true }),
      f("totalBreakMinutes", "Break Minutes", "Primary Fields", "number"),
      f("isLateComing", "Late Coming", "Primary Fields", "boolean"),
      f("isHalfDay", "Half Day", "Primary Fields", "boolean"),
      f("employee.employeeId", "Employee ID", "Related: Employee", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.name", "Employee Name", "Related: Employee", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.department", "Department", "Related: Employee", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.branch", "Branch", "Related: Employee", "select", { relationType: "belongsTo" }),
    ],
  },

  leave_requests: {
    key: "leave_requests",
    label: "Leave Requests",
    product: "HRMS",
    permissionProduct: "HRMS",
    permissionModuleKey: "leaves",
    description: "Leave applications, short leaves, and TL/HR approval statuses.",
    fields: [
      f("leaveType", "Leave Type", "Primary Fields", "select", { defaultSelected: true }),
      f("startDate", "Start Date", "Primary Fields", "date", { defaultSelected: true }),
      f("endDate", "End Date", "Primary Fields", "date", { defaultSelected: true }),
      f("totalDays", "Total Days", "Primary Fields", "number", { defaultSelected: true }),
      f("tlStatus", "TL Status", "Primary Fields", "select"),
      f("hrStatus", "HR Status", "Primary Fields", "select"),
      f("finalStatus", "Final Status", "Primary Fields", "select", { defaultSelected: true }),
      f("reason", "Reason", "Primary Fields", "text"),
      f("employee.name", "Employee Name", "Related: Employee", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.department", "Department", "Related: Employee", "select", { relationType: "belongsTo" }),
    ],
  },

  payroll: {
    key: "payroll",
    label: "Payroll",
    product: "HRMS",
    permissionProduct: "HRMS",
    permissionModuleKey: "payroll",
    description: "Monthly payroll runs, gross/net payouts, deductions, and payment status.",
    fields: [
      f("month", "Month", "Primary Fields", "number", { defaultSelected: true }),
      f("year", "Year", "Primary Fields", "number", { defaultSelected: true }),
      f("grossSalary", "Gross Salary (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("totalDeductions", "Deductions (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("netSalary", "Net Salary (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("employee.employeeId", "Employee ID", "Related: Employee", "text", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.name", "Employee Name", "Related: Employee", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.department", "Department", "Related: Employee", "select", { relationType: "belongsTo" }),
    ],
  },

  reimbursements: {
    key: "reimbursements",
    label: "Reimbursements",
    product: "HRMS",
    permissionProduct: "HRMS",
    permissionModuleKey: "reimbursements",
    description: "Expense claims, categories, amounts, and approval status.",
    fields: [
      f("title", "Expense Title", "Primary Fields", "text", { defaultSelected: true }),
      f("category", "Category", "Primary Fields", "select", { defaultSelected: true }),
      f("expenseDate", "Expense Date", "Primary Fields", "date", { defaultSelected: true }),
      f("amount", "Amount (₹)", "Primary Fields", "currency", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("description", "Description", "Primary Fields", "text"),
      f("employee.name", "Employee Name", "Related: Employee", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("employee.department", "Department", "Related: Employee", "select", { relationType: "belongsTo" }),
    ],
  },

  tickets: {
    key: "tickets",
    label: "Support Tickets",
    product: "SUPPORT",
    permissionProduct: "SUPPORT",
    permissionModuleKey: "tickets",
    description: "Client support desk tickets, priority, SLA status, and assignee tracking.",
    fields: [
      f("ticketNumber", "Ticket #", "Primary Fields", "text", { defaultSelected: true }),
      f("subject", "Subject", "Primary Fields", "text", { defaultSelected: true }),
      f("priority", "Priority", "Primary Fields", "select", { defaultSelected: true }),
      f("status", "Status", "Primary Fields", "select", { defaultSelected: true }),
      f("source", "Source", "Primary Fields", "select"),
      f("createdAt", "Created At", "Primary Fields", "date", { defaultSelected: true }),
      f("assignedEmployee.name", "Assigned To", "Related: Assignment", "select", { relationType: "belongsTo", defaultSelected: true }),
      f("customerName", "Customer Name", "Primary Fields", "text", { defaultSelected: true }),
      f("customerEmail", "Customer Email", "Primary Fields", "text"),
    ],
  },
};

/**
 * Dynamically augments static module fields with live Manage Columns / JSONB custom fields from PostgreSQL.
 */
export async function discoverExportModuleSchema(
  moduleKey: string
): Promise<{ module: ExportModuleMeta; fields: ExportFieldDef[] } | null> {
  const base = EXPORT_MODULE_REGISTRY[moduleKey];
  if (!base) return null;

  const fields: ExportFieldDef[] = [...base.fields];
  const existingKeys = new Set(fields.map((x) => x.key));

  try {
    if (moduleKey === "sales_funnel") {
      const cols = await db.salesFunnelColumn.findMany({
        orderBy: { sortOrder: "asc" },
      });
      for (const c of cols) {
        const customKey = `customFields.${c.key}`;
        if (existingKeys.has(c.key) || existingKeys.has(customKey)) continue;
        existingKeys.add(customKey);
        const dt: ExportDataType =
          c.fieldType === "NUMBER"
            ? "number"
            : c.fieldType === "DATE"
            ? "date"
            : c.fieldType === "SELECT"
            ? "select"
            : "text";
        fields.push(
          f(customKey, c.label, "Dynamic Manage Columns", dt, {
            relationType: "customJson",
          })
        );
      }
    } else if (moduleKey === "sales_reports") {
      const cols = await db.salesReportColumn.findMany({
        orderBy: { sortOrder: "asc" },
      });
      for (const c of cols) {
        const customKey = `customFields.${c.key}`;
        if (existingKeys.has(c.key) || existingKeys.has(customKey)) continue;
        existingKeys.add(customKey);
        const dt: ExportDataType =
          c.fieldType === "NUMBER" || c.fieldType === "DURATION"
            ? "number"
            : c.fieldType === "DATE"
            ? "date"
            : "text";
        fields.push(
          f(customKey, c.label, "Dynamic Manage Columns", dt, {
            relationType: "customJson",
          })
        );
      }
    } else if (moduleKey === "prospects") {
      const cols = await db.prospectColumn.findMany({
        orderBy: { order: "asc" },
        take: 60,
      });
      for (const c of cols) {
        const customKey = `data.${c.key}`;
        if (existingKeys.has(customKey)) continue;
        existingKeys.add(customKey);
        fields.push(
          f(customKey, c.name, "Dynamic Manage Columns", "text", {
            relationType: "customJson",
          })
        );
      }
    }
  } catch (err) {
    console.warn("[discoverExportModuleSchema] Dynamic column discovery warning:", err);
  }

  return { module: base, fields };
}

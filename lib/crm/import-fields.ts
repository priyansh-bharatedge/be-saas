export interface ImportFieldDef {
  key: string;
  label: string;
  required?: boolean;
  description?: string;
  aliases: string[];
  sampleValue?: string | number;
}

export type RelationalImportMode = "deals" | "subform" | "operations";

export const DEAL_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "externalRefId",
    label: "External Deal Ref / Record Id",
    aliases: [
      "external deal ref",
      "externalrefid",
      "record id",
      "primary zoho deal id",
      "zoho deal id",
      "zoho id",
      "crm id",
    ],
    sampleValue: "zcrm_1078476000026426202",
  },
  {
    key: "importRefCode",
    label: "Import Deal Ref",
    aliases: ["import deal ref", "importrefcode", "import ref", "ref code", "deal ref code"],
    sampleValue: "NOV26-001",
  },
  {
    key: "bookingDate",
    label: "Booking Date",
    aliases: ["booking date", "deal date", "closing date", "created date", "date"],
    sampleValue: "2026-11-02",
  },
  {
    key: "dealName",
    label: "Deal Name",
    aliases: ["deal name", "deal title", "title"],
    sampleValue: "AJIT KUMAR SINGH (2026-11-02)",
  },
  {
    key: "companyName",
    label: "Company Name",
    required: true,
    aliases: ["company name", "company", "entity name", "account name", "business name"],
    sampleValue: "AVYANRRA EXIM LLP",
  },
  {
    key: "clientName",
    label: "Client Name",
    aliases: ["client name", "contact name", "customer name", "full name"],
    sampleValue: "Mukesh Sharma",
  },
  {
    key: "clientEmail",
    label: "Client Email",
    aliases: ["client email", "contact email", "email", "email id"],
    sampleValue: "client@example.com",
  },
  {
    key: "clientPhone",
    label: "Client Phone",
    aliases: ["client phone", "contact phone", "phone", "mobile", "phone number", "contact number"],
    sampleValue: "9876543210",
  },
  {
    key: "alternatePhone",
    label: "Alternate Phone",
    aliases: ["alternate phone", "alt phone", "secondary phone", "alternate mobile"],
    sampleValue: "9876543211",
  },
  {
    key: "panNumber",
    label: "PAN Number",
    aliases: ["pan number", "pan", "pan no"],
    sampleValue: "ABCDE1234F",
  },
  {
    key: "gstNumber",
    label: "GST Number",
    aliases: ["gst number", "gstin", "gst no"],
    sampleValue: "24ABCDE1234F1Z5",
  },
  {
    key: "state",
    label: "State",
    aliases: ["state", "client state", "place of supply"],
    sampleValue: "Gujarat",
  },
  {
    key: "city",
    label: "City",
    aliases: ["city", "client city", "company city", "town"],
    sampleValue: "Ahmedabad",
  },
  {
    key: "address",
    label: "Address",
    aliases: ["address", "company address", "client address", "registered address", "full address"],
    sampleValue: "SG Highway, Ahmedabad",
  },
  {
    key: "companyType",
    label: "Company Type",
    aliases: ["company type", "entity type", "constitution", "business type"],
    sampleValue: "LLP",
  },
  {
    key: "incorporatedDate",
    label: "Incorporation Date",
    aliases: ["incorporation date", "incorporated date", "doi", "date of incorporation"],
    sampleValue: "2024-05-10",
  },
  {
    key: "bankEntity",
    label: "Bank Entity",
    aliases: ["bank entity", "bank", "entity", "bank type", "bspl", "bsapl"],
    sampleValue: "BSPL",
  },
  {
    key: "stage",
    label: "BE SAAS Stage / Stage",
    aliases: ["be saas stage", "stage", "deal stage", "zoho stage(s)", "zoho stage"],
    sampleValue: "Operation",
  },
  {
    key: "legalStatus",
    label: "Legal Status",
    aliases: ["legal status", "internal legal status"],
    sampleValue: "Received",
  },
  {
    key: "legalSender",
    label: "Legal Sender",
    aliases: ["legal sender", "legal doc sender", "legal doc sender name", "sender name"],
    sampleValue: "Adv. Rohit Verma",
  },
  {
    key: "legalReceiver",
    label: "Legal Receiver",
    aliases: ["legal receiver", "legal doc receiver", "legal doc receiver name", "receiver name"],
    sampleValue: "Client",
  },
  {
    key: "r1ReceivedDate",
    label: "R1 Received Date",
    aliases: ["r1 received date", "r1 date", "legal received date", "signed date"],
    sampleValue: "2026-11-05",
  },
  {
    key: "bdmLookup",
    label: "BDM Work Email / Employee",
    aliases: [
      "bdm work email",
      "employee",
      "bdm key",
      "bdm email",
      "bdm name",
      "deal owner",
      "primary bdm",
      "be saas employee name",
    ],
    sampleValue: "bdm@bharat-edge.com",
  },
  {
    key: "partnerBdmLookup",
    label: "Partner BDM Email / Name",
    aliases: ["partner bdm email", "partner bdm", "partner bdm name", "partner"],
    sampleValue: "",
  },
  {
    key: "totalValue",
    label: "Total Deal Amount (Incl. GST)",
    aliases: [
      "total deal amount (incl. gst)",
      "total deal amount",
      "total value",
      "amount",
      "grand total",
      "total amount",
    ],
    sampleValue: 11800,
  },
  {
    key: "amountWithoutGst",
    label: "Amount Without GST",
    aliases: ["amount without gst", "without gst", "taxable amount", "subtotal", "sub total", "base amount"],
    sampleValue: 10000,
  },
  {
    key: "gstAmount",
    label: "GST Amount",
    aliases: ["gst amount", "gst", "tax amount"],
    sampleValue: 1800,
  },
  {
    key: "receivedAmount",
    label: "Received Amount",
    aliases: ["received amount", "amount received", "collected amount", "paid amount"],
    sampleValue: 11800,
  },
  {
    key: "pendingAmount",
    label: "Pending Amount",
    aliases: ["pending amount", "amount pending", "balance amount", "pending balance"],
    sampleValue: 0,
  },
  {
    key: "paymentStatus",
    label: "Payment Status",
    aliases: ["payment status", "collection status"],
    sampleValue: "Paid",
  },
  {
    key: "notes",
    label: "Notes / Services Summary",
    aliases: ["notes", "services summary", "remarks"],
    sampleValue: "Imported parent deal",
  },
];

export const SUBFORM_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "parentDealLookup",
    label: "Parent Deal Lookup (Ref / Zoho ID / Deal #)",
    required: true,
    aliases: [
      "parent external ref id",
      "zoho parent deal id",
      "parent id.id",
      "parent id",
      "import deal ref",
      "deal number",
      "deal #",
      "parent deal id",
      "parent deal",
    ],
    sampleValue: "NOV26-001",
  },
  {
    key: "importRefCode",
    label: "Import Deal Ref (Optional Secondary Lookup)",
    aliases: ["import deal ref", "importrefcode"],
    sampleValue: "NOV26-001",
  },
  {
    key: "zohoParentDealId",
    label: "Zoho Parent Deal ID (Optional Secondary Lookup)",
    aliases: ["zoho parent deal id", "parent external ref id", "parent id.id"],
    sampleValue: "zcrm_1078476000026426202",
  },
  {
    key: "companyName",
    label: "Company Name (Fallback Context)",
    aliases: ["company name", "company", "entity name"],
    sampleValue: "AVYANRRA EXIM LLP",
  },
  {
    key: "bookingDate",
    label: "Booking Date (Fallback Context)",
    aliases: ["booking date", "deal date", "date"],
    sampleValue: "2026-11-02",
  },
  {
    key: "subformExternalId",
    label: "Subform External ID / Record Id",
    aliases: ["subform external id", "record id", "subform id", "line id", "subform record id"],
    sampleValue: "zcrm_sub_001",
  },
  {
    key: "serviceName",
    label: "Service Name (Scheme)",
    required: true,
    aliases: ["service name (scheme)", "service name", "scheme", "service", "product name"],
    sampleValue: "AHIDF 2.0",
  },
  {
    key: "agreementAmount",
    label: "Agreement Amount (Incl. GST)",
    aliases: [
      "agreement amount (incl. gst)",
      "agreement amount",
      "total price",
      "total amount",
      "total",
    ],
    sampleValue: 17700,
  },
  {
    key: "withoutGst",
    label: "Without GST",
    aliases: ["without gst", "amount without gst", "withoutgstamount", "base amount", "excl. gst"],
    sampleValue: 15000,
  },
  {
    key: "gstAmount",
    label: "GST Amount",
    aliases: ["gst amount", "gst", "tax amount"],
    sampleValue: 2700,
  },
  {
    key: "receivedAmount",
    label: "Received Amount",
    aliases: ["received amount", "amount received", "paid amount"],
    sampleValue: 17700,
  },
  {
    key: "pendingAmount",
    label: "Pending Amount",
    aliases: ["pending amount", "amount pending", "balance"],
    sampleValue: 0,
  },
  {
    key: "paymentType",
    label: "Payment Type",
    aliases: ["payment type", "paymenttype", "collection type"],
    sampleValue: "Full amount paid",
  },
  {
    key: "paymentStage",
    label: "Payment Stages",
    aliases: ["payment stages", "payment stage", "paymentstage"],
    sampleValue: "Full Paid",
  },
  {
    key: "paymentReceivedDate",
    label: "Payment Received Date",
    aliases: ["payment received date", "received date", "payment date"],
    sampleValue: "2026-11-02",
  },
  {
    key: "successFeesPercent",
    label: "Success Fees (%)",
    aliases: ["success fees (%)", "success fees", "success fee %", "success fee"],
    sampleValue: 0.5,
  },
  {
    key: "amountAfterDisbursement",
    label: "Amount After Disbursement",
    aliases: ["amount after disbursement", "after disbursement", "disbursement amount"],
    sampleValue: 0,
  },
  {
    key: "teamType",
    label: "BE SAAS Team Type",
    aliases: ["be saas team type", "team type", "department", "internal team type"],
    sampleValue: "Funding",
  },
  {
    key: "legalStatus",
    label: "Internal Legal Status",
    aliases: ["internal legal status", "legal status", "legalstatus"],
    sampleValue: "Received",
  },
];

export const OPERATION_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "parentDealLookup",
    label: "Parent Deal Lookup (Ref / Zoho ID / Deal #)",
    required: true,
    aliases: [
      "parent external ref id",
      "zoho parent deal id",
      "parent record / deal.id",
      "parent id.id",
      "import deal ref",
      "deal number",
      "deal #",
      "deal id",
    ],
    sampleValue: "NOV26-001",
  },
  {
    key: "importRefCode",
    label: "Import Deal Ref (Optional Secondary Lookup)",
    aliases: ["import deal ref", "importrefcode"],
    sampleValue: "NOV26-001",
  },
  {
    key: "companyName",
    label: "Company Name (Fallback Context)",
    aliases: ["company name", "company", "entity name"],
    sampleValue: "AJIT KUMAR SINGH",
  },
  {
    key: "bookingDate",
    label: "Booking Date (Fallback Context)",
    aliases: ["booking date", "deal date"],
    sampleValue: "2026-11-02",
  },
  {
    key: "serviceName",
    label: "Service Name",
    required: true,
    aliases: ["service name", "service", "scheme"],
    sampleValue: "AHIDF 2.0",
  },
  {
    key: "teamType",
    label: "BE SAAS Team Type",
    aliases: ["be saas team type", "team type", "department"],
    sampleValue: "Funding",
  },
  {
    key: "internalStage",
    label: "BE SAAS Operation Stage",
    aliases: [
      "be saas operation stage",
      "operation stage",
      "internal stage",
      "zoho operation stage",
      "stage",
    ],
    sampleValue: "Application submitted",
  },
  {
    key: "sentToQuality",
    label: "Sent To Quality",
    aliases: ["sent to quality", "senttoquality", "quality handed"],
    sampleValue: "Yes",
  },
  {
    key: "projectAssignDate",
    label: "Project Assign Date",
    aliases: ["project assign date", "assign date", "assigned date"],
    sampleValue: "2026-11-03",
  },
  {
    key: "tlLookup",
    label: "Operation TL Email / Name",
    aliases: ["operation tl email", "operation tl name", "tl email", "tl name", "assigned tl"],
    sampleValue: "Hitesh Sharad",
  },
  {
    key: "tlNameFallback",
    label: "Operation TL Name (Fallback if Email Empty)",
    aliases: ["operation tl name", "tl name"],
    sampleValue: "Hitesh Sharad",
  },
  {
    key: "tmLookup",
    label: "Operation TM Email / Name",
    aliases: ["operation tm email", "operation tm name", "tm email", "tm name", "assigned tm"],
    sampleValue: "Akash Kushwaha",
  },
  {
    key: "tmNameFallback",
    label: "Operation TM Name (Fallback if Email Empty)",
    aliases: ["operation tm name", "tm name"],
    sampleValue: "Akash Kushwaha",
  },
  {
    key: "caCs1Lookup",
    label: "CA/CS 1",
    aliases: ["ca/cs 1", "ca cs 1", "cacs1"],
    sampleValue: "",
  },
  {
    key: "caCs2Lookup",
    label: "CA/CS 2",
    aliases: ["ca/cs 2", "ca cs 2", "cacs2"],
    sampleValue: "",
  },
  {
    key: "companyType",
    label: "Company Type",
    aliases: ["company type", "entity type", "companytype"],
    sampleValue: "PVT LTD",
  },
  {
    key: "docCollectionName",
    label: "Doc Collection Name",
    aliases: ["doc collection name", "doc assignee", "doc collector"],
    sampleValue: "",
  },
  {
    key: "docCollectionDate",
    label: "Doc Collection Date",
    aliases: ["doc collection date", "doc date"],
    sampleValue: "",
  },
  {
    key: "docCollectionStatus",
    label: "Doc Collection Status",
    aliases: ["doc collection status", "doc status"],
    sampleValue: "Approved",
  },
  {
    key: "dprCreator",
    label: "DPR Creator",
    aliases: ["dpr creator", "dpr name", "dpr assignee", "pitch deck creator"],
    sampleValue: "",
  },
  {
    key: "dprDate",
    label: "DPR Date",
    aliases: ["dpr date"],
    sampleValue: "",
  },
  {
    key: "dprStatus",
    label: "DPR Status",
    aliases: ["dpr status"],
    sampleValue: "Approved",
  },
  {
    key: "financeCreator",
    label: "Finance Creator",
    aliases: ["finance creator", "finance name", "finance assignee"],
    sampleValue: "",
  },
  {
    key: "financeDate",
    label: "Finance Date",
    aliases: ["finance date"],
    sampleValue: "",
  },
  {
    key: "financeStatus",
    label: "Finance Status",
    aliases: ["finance status"],
    sampleValue: "Approved",
  },
  {
    key: "applicationSubmitter",
    label: "Application Submitter",
    aliases: ["application submitter", "application assignee", "submitted by"],
    sampleValue: "",
  },
  {
    key: "applicationDate",
    label: "Application Date",
    aliases: ["application date", "submission date"],
    sampleValue: "",
  },
  {
    key: "applicationStatus",
    label: "Application Status",
    aliases: ["application status", "submission status"],
    sampleValue: "Filed",
  },
  {
    key: "applicationId",
    label: "ID of Application",
    aliases: ["id of application", "application id", "app id", "portal id"],
    sampleValue: "APP-2026-1102",
  },
  {
    key: "applicationPassword",
    label: "Password",
    aliases: ["password", "application password", "portal password"],
    sampleValue: "",
  },
  {
    key: "registrationNumber",
    label: "Registration Number",
    aliases: ["registration number", "reg no", "cin / llpin"],
    sampleValue: "",
  },
  {
    key: "incubatorName",
    label: "Incubator Name",
    aliases: ["incubator name", "incubator"],
    sampleValue: "iCreate",
  },
  {
    key: "allAssignedStaff",
    label: "All Assigned Staff (RBAC Sync)",
    aliases: ["all assigned staff (rbac sync)", "all assigned staff", "assigned staff"],
    sampleValue: "",
  },
];

export function autoMapImportHeaders(
  headers: string[],
  fields: ImportFieldDef[]
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const usedFields = new Set<string>();

  for (const rawHeader of headers) {
    const norm = rawHeader.trim().toLowerCase().replace(/\s+/g, " ");
    if (!norm) {
      mapping[rawHeader] = "__SKIP__";
      continue;
    }

    // First look for exact alias match
    let matched: ImportFieldDef | undefined;
    for (const field of fields) {
      if (usedFields.has(field.key)) continue;
      if (
        field.key.toLowerCase() === norm ||
        field.label.toLowerCase() === norm ||
        field.aliases.some((a) => a === norm)
      ) {
        matched = field;
        break;
      }
    }

    // Fallback: partial inclusion match if not yet used
    if (!matched) {
      for (const field of fields) {
        if (usedFields.has(field.key)) continue;
        if (
          field.aliases.some(
            (a) => (norm.includes(a) || a.includes(norm)) && Math.min(norm.length, a.length) >= 4
          )
        ) {
          matched = field;
          break;
        }
      }
    }

    if (matched) {
      mapping[rawHeader] = matched.key;
      usedFields.add(matched.key);
    } else {
      mapping[rawHeader] = "__SKIP__";
    }
  }

  return mapping;
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Briefcase,
  User,
  Building2,
  Sparkles,
  Calculator,
  Plus,
  Trash2,
  UploadCloud,
  FileText,
  ShieldCheck,
  Send,
  Loader2,
  ExternalLink,
  Eye,
  CheckCircle2,
  AlertCircle,
  Users,
  Scale,
  Cog,
  Layers,
  X,
  Search,
  ChevronDown,
  Check,
} from "lucide-react";
import {
  dealFormSchema,
  DealFormData,
  DealServiceLineDraft,
  SerializedDeal,
  DealMasterData,
  computeServiceLineBreakdown,
  computeDealCommercialSummary,
} from "@/lib/validations/deal";
import { normalizePaymentScreenshots } from "@/lib/validations/payment";
import { getTodayIstDateStr } from "@/lib/crm/date-utils";
import { DealStage, LegalStatus } from "@prisma/client";
import { toast } from "sonner";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";

let serviceUidSeq = 1;
function nextServiceUid(): string {
  serviceUidSeq += 1;
  return `svc-${Date.now()}-${serviceUidSeq}`;
}

function createEmptyDealService(): DealServiceLineDraft {
  return {
    uid: nextServiceUid(),
    serviceId: "",
    serviceName: "",
    minimumPrice: 0,
    outsourceCost: 0,
    totalAmount: 0,
    withoutGstAmount: 0,
    gstAmount: 0,
    amountReceived: 0,
    receivedWithoutGst: 0,
    receivedGst: 0,
    amountPending: 0,
    remarks: "",
    teamType: "Incorporation",
    legalStatus: LegalStatus.PENDING,
    legalDocType: "Service Agreement",
    agreementTerms: "",
    legalRemarks: "",
  };
}

interface DealFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal?: SerializedDeal | null;
  masterData: DealMasterData;
  onSubmit: (data: DealFormData) => Promise<void>;
  onSendToAccounts?: (dealId: string) => Promise<void>;
  onSendToOperation?: (dealId: string) => Promise<void>;
  isSubmitting?: boolean;
  isSalesUser?: boolean;
  isLegalUser?: boolean;
  isStrictLegalUser?: boolean;
  canManageAll?: boolean;
}

export default function DealFormModal({
  open,
  onOpenChange,
  deal,
  masterData,
  onSubmit,
  onSendToAccounts,
  onSendToOperation,
  isSubmitting = false,
  isSalesUser = false,
  isLegalUser = false,
  isStrictLegalUser = false,
  canManageAll = false,
}: DealFormModalProps) {
  const isEditing = Boolean(deal);
  const canAccessLegalDocTracking = Boolean(isStrictLegalUser);

  const legalEmployees = useMemo(() => {
    return [...masterData.employees]
      .filter((emp) => (emp.department || "").trim().toLowerCase() === "legal")
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [masterData.employees]);

  // Department RBAC for Legal fields:
  // - Sales Department: Hide Section 5 and per-service legal fields completely
  // - Legal Department & Super Admin: Full edit access
  // - Other Departments (Accounts, Operations, Quality, etc.): Read-only display
  const canViewLegal = !isSalesUser;
  const canEditLegal = Boolean(isLegalUser || canManageAll);

  // Document upload state
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docTitle, setDocTitle] = useState("");
  const [docType, setDocType] = useState("CLIENT_KYC");
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);

  // Multi-screenshot upload state
  const [isUploadingScreenshot, setIsUploadingScreenshot] = useState(false);
  const [uploadedScreenshots, setUploadedScreenshots] = useState<
    Array<{ url: string; key?: string; name: string }>
  >([]);

  // Transition actions
  const [isSendingToAccounts, setIsSendingToAccounts] = useState(false);
  const [isSendingToOperation, setIsSendingToOperation] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<DealFormData>({
    resolver: zodResolver(dealFormSchema) as any,
    defaultValues: {
      title: "",
      bookingDate: getTodayIstDateStr(),
      assignedEmployeeId: "",
      partnerBdmId: "",
      panNumber: "",
      gstNumber: "",
      stage: DealStage.LEAD,

      clientId: "",
      clientName: "",
      clientPhone: "",
      clientEmail: "",
      clientAlternatePhone: "",
      clientGender: "",
      clientState: "Gujarat",
      clientCity: "Ahmedabad",
      clientAddress: "",

      companyName: "",
      companyId: "",
      companyType: "Private Limited Company",
      companyIncorporatedDate: "",
      companyAddress: "",

      services: [{ ...createEmptyDealService(), totalAmount: 0, amountReceived: 0 }],

      subTotal: 0,
      gstRate: 18,
      gstAmount: 0,
      totalValue: 0,
      amountReceived: 0,
      amountPending: 0,

      paymentScreenshotUrl: "",
      paymentScreenshotKey: "",
      paymentScreenshotUrls: [],
      documents: [],
      agreementTerms: "",
      legalRemarks: "",
      legalDocSenderName: "",
      legalDocSenderDate: "",
      legalDocReceiverName: "",
      legalDocReceiverDate: "",
      accountsStatus: "DRAFT",
      isQualityPassed: false,
      qualityRemarks: "",
      notes: "",
    },
  });

  const [serviceLines, setServiceLines] = useState<DealServiceLineDraft[]>(() => [
    createEmptyDealService(),
  ]);
  const watchedPartnerBdmId = useWatch({ control, name: "partnerBdmId" });
  const watchedDocuments = watch("documents") || [];

  // Section 8 Commercial Summary derived synchronously from serviceLines (zero stale closure)
  const commercialSummary = useMemo(
    () => computeDealCommercialSummary(serviceLines),
    [serviceLines]
  );

  const commitServiceLines = (nextLines: DealServiceLineDraft[]) => {
    setServiceLines(nextLines);
    const summary = computeDealCommercialSummary(nextLines);
    setValue(
      "services",
      nextLines.map((l) => ({
        id: l.id,
        serviceId: l.serviceId === "OTHER" || l.serviceId === "CUSTOM" ? "" : l.serviceId,
        serviceName: l.serviceName,
        minimumPrice: l.minimumPrice,
        outsourceCost: l.outsourceCost,
        totalAmount: Number(l.totalAmount) || 0,
        withoutGstAmount: l.withoutGstAmount,
        gstAmount: l.gstAmount,
        amountReceived: Number(l.amountReceived) || 0,
        receivedWithoutGst: l.receivedWithoutGst,
        receivedGst: l.receivedGst,
        amountPending: l.amountPending,
        remarks: l.remarks,
        teamType: l.teamType,
        legalStatus: l.legalStatus,
        legalDocType: l.legalDocType,
        agreementTerms: l.agreementTerms,
        legalRemarks: l.legalRemarks,
      })),
      { shouldDirty: true }
    );
    setValue("subTotal", summary.subTotal);
    setValue("gstAmount", summary.gstAmount);
    setValue("totalValue", summary.totalValue);
    setValue("amountReceived", summary.amountReceived);
    setValue("amountPending", summary.amountPending);
  };

  // Populate form
  useEffect(() => {
    if (deal) {
      reset({
        title: deal.title,
        bookingDate: deal.bookingDate || new Date().toISOString().split("T")[0],
        assignedEmployeeId: deal.assignedEmployeeId || "",
        partnerBdmId: deal.partnerBdmId || "",
        panNumber: deal.panNumber || "",
        gstNumber: deal.gstNumber || "",
        stage: deal.stage,

        clientId: deal.clientId || "",
        clientName: deal.clientName || "",
        clientPhone: deal.clientPhone || "",
        clientEmail: deal.clientEmail || "",
        clientAlternatePhone: deal.clientAlternatePhone || "",
        clientGender: deal.clientGender || "",
        clientState: deal.clientState || "",
        clientCity: deal.clientCity || "",
        clientAddress: deal.clientAddress || "",

        companyName: deal.companyName || "",
        companyId: deal.companyId || "",
        companyType: deal.companyType || "Private Limited Company",
        companyIncorporatedDate: deal.companyIncorporatedDate || "",
        companyAddress: deal.companyAddress || "",

        services: deal.services.length
          ? deal.services.map((s) => ({
            id: s.id,
            serviceId: s.serviceId || "",
            serviceName: s.serviceName,
            minimumPrice: s.minimumPrice,
            outsourceCost: s.outsourceCost,
            totalAmount: s.totalPrice,
            withoutGstAmount: s.withoutGstAmount,
            gstAmount: s.gstAmount,
            amountReceived: s.amountReceived,
            receivedWithoutGst: s.receivedWithoutGst,
            receivedGst: s.receivedGst,
            amountPending: s.amountPending,
            remarks: s.remarks || "",
            teamType: s.teamType || "Team Incorporation",
            legalStatus: s.legalStatus || LegalStatus.PENDING,
            legalDocType: s.legalDocType || "Service Agreement",
            agreementTerms: s.agreementTerms || "",
            legalRemarks: s.legalRemarks || "",
          }))
          : [
            {
              serviceId: "",
              serviceName: "Professional Advisory Service",
              minimumPrice: 10000,
              outsourceCost: 0,
              totalAmount: 11800,
              withoutGstAmount: 10000,
              gstAmount: 1800,
              amountReceived: 11800,
              receivedWithoutGst: 10000,
              receivedGst: 1800,
              amountPending: 0,
              remarks: "",
              teamType: "Team Incorporation",
              legalStatus: LegalStatus.PENDING,
              legalDocType: "Service Agreement",
              agreementTerms: "",
              legalRemarks: "",
            },
          ],

        subTotal: deal.subTotal,
        gstRate: 18,
        gstAmount: deal.gstAmount,
        totalValue: deal.totalValue,
        amountReceived: deal.amountReceived,
        amountPending: deal.amountPending,

        paymentScreenshotUrl: deal.paymentScreenshotUrl || "",
        paymentScreenshotKey: deal.paymentScreenshotKey || "",
        paymentScreenshotUrls: normalizePaymentScreenshots(
          deal.paymentScreenshotUrls,
          deal.paymentScreenshotUrl
        ),
        documents: deal.documents.map((d) => ({
          id: d.id,
          title: d.title,
          docType: d.docType,
          fileUrl: d.fileUrl,
          fileKey: d.fileKey,
        })),
        agreementTerms: deal.agreementTerms || "",
        legalRemarks: deal.legalRemarks || "",
        legalDocSenderName: deal.legalDocSenderName || "",
        legalDocSenderDate: deal.legalDocSenderDate || "",
        legalDocReceiverName: deal.legalDocReceiverName || "",
        legalDocReceiverDate: deal.legalDocReceiverDate || "",
        accountsStatus: deal.accountsStatus || "DRAFT",
        isQualityPassed: deal.isQualityPassed || false,
        qualityRemarks: deal.qualityRemarks || "",
        notes: deal.notes || "",
      });

      const mappedLines: DealServiceLineDraft[] = deal.services.length
        ? deal.services.map((s) => ({
            uid: s.id || nextServiceUid(),
            id: s.id,
            serviceId: s.serviceId || "",
            serviceName: s.serviceName,
            minimumPrice: s.minimumPrice,
            outsourceCost: s.outsourceCost,
            totalAmount: s.totalPrice,
            withoutGstAmount: s.withoutGstAmount,
            gstAmount: s.gstAmount,
            amountReceived: s.amountReceived,
            receivedWithoutGst: s.receivedWithoutGst,
            receivedGst: s.receivedGst,
            amountPending: s.amountPending,
            remarks: s.remarks || "",
            teamType: s.teamType || "Incorporation",
            legalStatus: s.legalStatus || LegalStatus.PENDING,
            legalDocType: s.legalDocType || "Service Agreement",
            agreementTerms: s.agreementTerms || "",
            legalRemarks: s.legalRemarks || "",
          }))
        : [createEmptyDealService()];
      setServiceLines(mappedLines);

      const existingProofs = normalizePaymentScreenshots(
        deal.paymentScreenshotUrls,
        deal.paymentScreenshotUrl
      );
      setUploadedScreenshots(
        existingProofs.map((url, idx) => ({
          url,
          key: idx === 0 ? deal.paymentScreenshotKey || undefined : undefined,
          name:
            decodeURIComponent(url.split("/").pop()?.split("?")[0] || "") ||
            `Payment Slip #${idx + 1}`,
        }))
      );
    } else {
      const defaultEmployee = masterData.employees[0]?.id || "";
      reset({
        title: "New Client Engagement",
        bookingDate: getTodayIstDateStr(),
        assignedEmployeeId: defaultEmployee,
        partnerBdmId: "",
        panNumber: "",
        gstNumber: "",
        stage: DealStage.LEAD,

        clientId: "",
        clientName: "",
        clientPhone: "",
        clientEmail: "",
        clientAlternatePhone: "",
        clientGender: "",
        clientState: "Gujarat",
        clientCity: "Ahmedabad",
        clientAddress: "",

        companyName: "",
        companyId: "",
        companyType: "Private Limited Company",
        companyIncorporatedDate: "",
        companyAddress: "",

        services: [{ ...createEmptyDealService(), totalAmount: 0, amountReceived: 0 }],

        subTotal: 0,
        gstRate: 18,
        gstAmount: 0,
        totalValue: 0,
        amountReceived: 0,
        amountPending: 0,

        paymentScreenshotUrl: "",
        paymentScreenshotKey: "",
        paymentScreenshotUrls: [],
        documents: [],
        agreementTerms: "",
        legalRemarks: "",
        legalDocSenderName: "",
        legalDocSenderDate: "",
        legalDocReceiverName: "",
        legalDocReceiverDate: "",
        accountsStatus: "DRAFT",
        isQualityPassed: false,
        qualityRemarks: "",
        notes: "",
      });

      setServiceLines([createEmptyDealService()]);
      setUploadedScreenshots([]);
      setSelectedClientId("");
      setSelectedCompanyId("");
      setClientSearchQuery("");
      setCompanySearchQuery("");
      setClientDropdownOpen(false);
      setCompanyDropdownOpen(false);
    }
  }, [deal, open, reset, masterData.employees]);

  // Live clients list (syncs with masterData + fetches all 306+ clients on modal open)
  const [liveClients, setLiveClients] = useState<DealMasterData["clients"]>(masterData.clients);
  useEffect(() => {
    setLiveClients(masterData.clients);
  }, [masterData.clients]);

  useEffect(() => {
    if (!open || isEditing) return;
    let cancelled = false;
    fetch("/api/crm/clients/search?all=true", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json?.success || !Array.isArray(json.clients)) return;
        const mapped: DealMasterData["clients"] = json.clients.map((c: any) => ({
          id: c.id,
          clientNumber: c.clientNumber ?? null,
          name: c.name || "",
          phone: c.phone || "",
          alternatePhone: c.alternatePhone ?? null,
          email: c.email ?? null,
          gender: c.gender ?? null,
          state: c.state ?? null,
          city: c.city ?? null,
          address: c.address ?? null,
          companyId: c.companyId ?? null,
          companyName: c.company?.name || c.companyName || null,
          gstNumber: c.company?.gstNumber || c.gstNumber || null,
        }));
        if (mapped.length > 0) {
          setLiveClients(mapped);
        }
      })
      .catch(() => {
        // Fallback silently to masterData.clients
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEditing]);

  // Searchable Client Combobox State
  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const [clientSearchQuery, setClientSearchQuery] = useState("");
  const [clientActiveIndex, setClientActiveIndex] = useState(0);
  const clientComboboxRef = useRef<HTMLDivElement>(null);
  const clientSearchInputRef = useRef<HTMLInputElement>(null);

  // Searchable Company Combobox State
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [companyDropdownOpen, setCompanyDropdownOpen] = useState(false);
  const [companySearchQuery, setCompanySearchQuery] = useState("");
  const [companyActiveIndex, setCompanyActiveIndex] = useState(0);
  const companyComboboxRef = useRef<HTMLDivElement>(null);
  const companySearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!clientDropdownOpen && !companyDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        clientDropdownOpen &&
        clientComboboxRef.current &&
        !clientComboboxRef.current.contains(e.target as Node)
      ) {
        setClientDropdownOpen(false);
      }
      if (
        companyDropdownOpen &&
        companyComboboxRef.current &&
        !companyComboboxRef.current.contains(e.target as Node)
      ) {
        setCompanyDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setClientDropdownOpen(false);
        setCompanyDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [clientDropdownOpen, companyDropdownOpen]);

  useEffect(() => {
    if (clientDropdownOpen) {
      setClientActiveIndex(0);
      requestAnimationFrame(() => clientSearchInputRef.current?.focus());
    }
  }, [clientDropdownOpen]);

  useEffect(() => {
    if (companyDropdownOpen) {
      setCompanyActiveIndex(0);
      requestAnimationFrame(() => companySearchInputRef.current?.focus());
    }
  }, [companyDropdownOpen]);

  const filteredClients = useMemo(() => {
    const q = clientSearchQuery.trim().toLowerCase();
    if (!q) return liveClients;
    const qDigits = q.replace(/[^\d]/g, "").replace(/^91(?=\d{10}$)/, "");
    return liveClients.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.email && c.email.toLowerCase().includes(q)) return true;
      if (c.clientNumber && c.clientNumber.toLowerCase().includes(q)) return true;
      if (c.companyName && c.companyName.toLowerCase().includes(q)) return true;
      const p1 = (c.phone || "").replace(/[^\d]/g, "");
      const p2 = (c.alternatePhone || "").replace(/[^\d]/g, "");
      if (qDigits && (p1.includes(qDigits) || p2.includes(qDigits))) return true;
      if ((c.phone || "").toLowerCase().includes(q)) return true;
      if ((c.alternatePhone || "").toLowerCase().includes(q)) return true;
      return false;
    });
  }, [liveClients, clientSearchQuery]);

  const filteredCompanies = useMemo(() => {
    const q = companySearchQuery.trim().toLowerCase();
    if (!q) return masterData.companies;
    return masterData.companies.filter(
      (co) =>
        co.name.toLowerCase().includes(q) ||
        (co.companyType && co.companyType.toLowerCase().includes(q))
    );
  }, [masterData.companies, companySearchQuery]);

  const selectedClientObj = useMemo(
    () => liveClients.find((c) => c.id === selectedClientId) || null,
    [liveClients, selectedClientId]
  );

  const selectedCompanyObj = useMemo(
    () => masterData.companies.find((co) => co.id === selectedCompanyId) || null,
    [masterData.companies, selectedCompanyId]
  );

  const handleClearClient = () => {
    setSelectedClientId("");
    setValue("clientId", "");
    setValue("clientName", "");
    setValue("clientPhone", "");
    setValue("clientEmail", "");
    setValue("clientAlternatePhone", "");
    setValue("clientGender", "");
    setValue("clientAddress", "");
    setClientDropdownOpen(false);
    setClientSearchQuery("");
  };

  const handleSelectClient = (clientId: string) => {
    const client = liveClients.find((c) => c.id === clientId);
    if (!client) return;

    setSelectedClientId(client.id);
    setValue("clientId", client.id);
    setValue("clientName", client.name);
    setValue("clientPhone", client.phone);
    setValue("clientEmail", client.email || "");
    setValue("clientAlternatePhone", client.alternatePhone || "");
    setValue("clientGender", client.gender || "");
    setValue("clientState", client.state || "Gujarat");
    setValue("clientCity", client.city || "Ahmedabad");
    setValue("clientAddress", client.address || "");

    if (client.companyName) {
      setValue("companyName", client.companyName);
      if (client.companyId) {
        setValue("companyId", client.companyId);
        setSelectedCompanyId(client.companyId);
        const comp = masterData.companies.find((co) => co.id === client.companyId);
        if (comp) {
          setValue("companyType", comp.companyType || "Private Limited Company");
          setValue("companyIncorporatedDate", comp.incorporatedDate || "");
          setValue("companyAddress", comp.address || client.address || "");
          if (comp.gstNumber) {
            setValue("gstNumber", comp.gstNumber.toUpperCase());
          }
        }
      }
    }
    if (client.gstNumber) {
      setValue("gstNumber", client.gstNumber.toUpperCase());
    }
    setClientDropdownOpen(false);
    setClientSearchQuery("");
  };

  const handleClearCompany = () => {
    setSelectedCompanyId("");
    setValue("companyId", "");
    setValue("companyName", "");
    setValue("companyIncorporatedDate", "");
    setValue("companyAddress", "");
    setCompanyDropdownOpen(false);
    setCompanySearchQuery("");
  };

  const handleSelectCompany = (companyId: string) => {
    const comp = masterData.companies.find((co) => co.id === companyId);
    if (!comp) return;

    setSelectedCompanyId(comp.id);
    setValue("companyId", comp.id);
    setValue("companyName", comp.name);
    setValue("companyType", comp.companyType || "Private Limited Company");
    setValue("companyIncorporatedDate", comp.incorporatedDate || "");
    setValue("companyAddress", comp.address || "");
    if (comp.gstNumber) {
      setValue("gstNumber", comp.gstNumber.toUpperCase());
    }
    setCompanyDropdownOpen(false);
    setCompanySearchQuery("");
  };

  const handleSelectService = (index: number, serviceId: string) => {
    if (!serviceId || serviceId === "OTHER") {
      const nextLines = serviceLines.map((line, i) =>
        i !== index
          ? line
          : {
              ...line,
              serviceId: serviceId === "OTHER" ? "OTHER" : "",
              serviceName: serviceId === "" ? "" : line.serviceName,
            }
      );
      commitServiceLines(nextLines);
      return;
    }

    const s = masterData.services.find((item) => item.id === serviceId);
    if (!s) return;

    const basePrice = Math.max(0, Number(s.minimumPrice) || 0);
    const outsource =
      s.outsourceCost ?? s.outsourcePrice ?? ((s.govtFee || 0) + (s.profFee || 0));
    const gstRatePct = Number(s.defaultGstRate ?? 18) / 100;
    const gstAmt = Math.round(basePrice * gstRatePct * 100) / 100;
    const totAmt = Math.round((basePrice + gstAmt) * 100) / 100;
    const exclGst =
      totAmt > 0 ? Math.round((totAmt / (1 + gstRatePct)) * 100) / 100 : 0;
    const displayName = s.remarks ? `${s.name} — ${s.remarks}` : s.name;

    const nextLines = serviceLines.map((line, i) =>
      i !== index
        ? line
        : {
            ...line,
            serviceId: s.id,
            serviceName: displayName,
            minimumPrice: basePrice,
            outsourceCost: outsource,
            totalAmount: totAmt,
            withoutGstAmount: exclGst,
            gstAmount: Math.round((totAmt - exclGst) * 100) / 100,
            amountReceived: 0,
            receivedWithoutGst: 0,
            receivedGst: 0,
            amountPending: totAmt,
          }
    );
    commitServiceLines(nextLines);
  };

  const handleServiceTotalChange = (index: number, rawValue: string) => {
    const isEmpty = rawValue.trim() === "";
    const parsedVal: number | "" = isEmpty ? "" : Math.max(0, Number(rawValue) || 0);

    const nextLines = serviceLines.map((line, i) => {
      if (i !== index) return line;
      const calc = computeServiceLineBreakdown({
        totalAmount: parsedVal,
        amountReceived: line.amountReceived,
      });
      return {
        ...line,
        totalAmount: parsedVal,
        withoutGstAmount: calc.withoutGst,
        gstAmount: calc.gst,
        receivedWithoutGst: calc.receivedWithoutGst,
        receivedGst: calc.receivedGst,
        amountPending: calc.pending,
      };
    });
    commitServiceLines(nextLines);
  };

  const handleServiceReceivedChange = (index: number, rawValue: string) => {
    const isEmpty = rawValue.trim() === "";
    const parsedRec: number | "" = isEmpty ? "" : Math.max(0, Number(rawValue) || 0);

    const nextLines = serviceLines.map((line, i) => {
      if (i !== index) return line;
      const calc = computeServiceLineBreakdown({
        totalAmount: line.totalAmount,
        amountReceived: parsedRec,
      });
      return {
        ...line,
        amountReceived: parsedRec,
        receivedWithoutGst: calc.receivedWithoutGst,
        receivedGst: calc.receivedGst,
        amountPending: calc.pending,
      };
    });
    commitServiceLines(nextLines);
  };

  const handleServiceFieldChange = <K extends keyof DealServiceLineDraft>(
    index: number,
    field: K,
    value: DealServiceLineDraft[K]
  ) => {
    const nextLines = serviceLines.map((line, i) =>
      i === index ? { ...line, [field]: value } : line
    );
    commitServiceLines(nextLines);
  };

  const handleAddServiceLine = () => {
    commitServiceLines([...serviceLines, createEmptyDealService()]);
  };

  const handleRemoveServiceLine = (index: number) => {
    if (serviceLines.length <= 1) return;
    commitServiceLines(serviceLines.filter((_, i) => i !== index));
  };

  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setIsUploadingScreenshot(true);
    try {
      const uploaded = await Promise.all(
        files.map(async (file) => {
          const formData = new FormData();
          formData.append("file", file);
          formData.append("folder", "deals");

          const res = await fetch("/api/upload", { method: "POST", body: formData });
          const data = await res.json();
          if (res.ok && data.success && data.url) {
            return {
              url: data.url as string,
              key: (data.key as string | undefined) || undefined,
              name: file.name,
            };
          }
          return null;
        })
      );

      const validUploads = uploaded.filter(
        (item): item is NonNullable<typeof item> => item !== null
      );

      if (validUploads.length > 0) {
        setUploadedScreenshots((prev) => {
          const seen = new Set(prev.map((p) => p.url));
          const merged = [
            ...prev,
            ...validUploads.filter((u) => !seen.has(u.url)),
          ];
          setValue("paymentScreenshotUrls", merged.map((m) => m.url));
          setValue("paymentScreenshotUrl", merged[0]?.url || "");
          setValue("paymentScreenshotKey", merged[0]?.key || "");
          return merged;
        });
        toast.success(
          `${validUploads.length} payment proof screenshot${validUploads.length > 1 ? "s" : ""} uploaded to Cloudflare R2!`
        );
      } else {
        toast.error("Failed to upload selected screenshot(s).");
      }
    } catch {
      toast.error("Network error during file upload.");
    } finally {
      setIsUploadingScreenshot(false);
      e.target.value = "";
    }
  };

  const handleRemoveScreenshot = (idxToRemove: number) => {
    setUploadedScreenshots((prev) => {
      const updated = prev.filter((_, idx) => idx !== idxToRemove);
      setValue("paymentScreenshotUrls", updated.map((m) => m.url));
      setValue("paymentScreenshotUrl", updated[0]?.url || "");
      setValue("paymentScreenshotKey", updated[0]?.key || "");
      return updated;
    });
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setIsUploadingDoc(true);
    setUploadProgressText(`Uploading 0 of ${files.length}...`);

    try {
      const newDocs: Array<{ title: string; docType: string; fileUrl: string; fileKey: string }> = [];
      let successCount = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgressText(`Uploading ${i + 1} of ${files.length} (${file.name})...`);

        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", "deals/documents");

        const res = await fetch("/api/upload", { method: "POST", body: formData });
        const data = await res.json();

        if (data.success && data.url) {
          const itemTitle =
            files.length === 1
              ? (docTitle.trim() || file.name)
              : (docTitle.trim() ? `${docTitle.trim()} - ${file.name}` : file.name);

          newDocs.push({
            title: itemTitle,
            docType,
            fileUrl: data.url,
            fileKey: data.key || data.url,
          });
          successCount++;
        } else {
          toast.error(`Failed to upload ${file.name}: ${data.error || "Upload error"}`);
        }
      }

      if (newDocs.length > 0) {
        const currentDocs = watch("documents") || [];
        setValue("documents", [...currentDocs, ...newDocs], { shouldDirty: true });
        toast.success(`Successfully uploaded ${successCount} file${successCount > 1 ? "s" : ""} to Cloudflare R2!`);
        setDocTitle("");
      }
    } catch {
      toast.error("Document upload failed.");
    } finally {
      setIsUploadingDoc(false);
      setUploadProgressText(null);
      e.target.value = "";
    }
  };

  // Gatekeeping verifications
  const clientNameVal = watch("clientName");
  const clientPhoneVal = watch("clientPhone");
  const companyNameVal = watch("companyName");
  const isGatekeepingComplete =
    Boolean(isEditing && deal?.id) &&
    Boolean(clientNameVal?.trim()) &&
    Boolean(clientPhoneVal?.trim()) &&
    Boolean(companyNameVal?.trim()) &&
    serviceLines.length > 0 &&
    commercialSummary.totalValue > 0;

  const handleSendToAccountsClick = async () => {
    if (!deal?.id || !onSendToAccounts) return;
    setIsSendingToAccounts(true);
    try {
      await onSendToAccounts(deal.id);
      setValue("accountsStatus", "PENDING_ACCOUNTS");
      toast.success("Deal dispatched to Accounts for payment verification!");
    } catch (err: any) {
      toast.error(err.message || "Failed to dispatch deal.");
    } finally {
      setIsSendingToAccounts(false);
    }
  };

  const handleSendToOperationClick = async () => {
    if (!deal?.id || !onSendToOperation) return;
    setIsSendingToOperation(true);
    try {
      await onSendToOperation(deal.id);
      setValue("accountsStatus", "SENT_TO_OPERATION");
      toast.success("Deal dispatched to Operations! Child execution files auto-spawned.");
    } catch (err: any) {
      toast.error(err.message || "Failed to dispatch deal to operations.");
    } finally {
      setIsSendingToOperation(false);
    }
  };

  const onFormError = (validationErrors: any) => {
    console.warn("[DealFormModal Validation Errors]:", validationErrors);
    const entries = Object.entries(validationErrors);
    if (entries.length > 0) {
      const [field, errObj]: [string, any] = entries[0];
      let nestedMsg: string | undefined = errObj?.message;
      if (!nestedMsg && Array.isArray(errObj)) {
        for (const item of errObj) {
          if (item && typeof item === "object") {
            const firstNested = Object.values(item).find(
              (v: any) => v && typeof v.message === "string"
            ) as { message?: string } | undefined;
            if (firstNested?.message) {
              nestedMsg = firstNested.message;
              break;
            }
          }
        }
      }
      const msg = nestedMsg || `Please check the "${field}" field.`;
      toast.error(`Validation Error: ${msg}`);
    } else {
      toast.error("Please check the form for invalid inputs.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-2xl rounded-2xl p-6">
        <DialogHeader className="border-b border-slate-100 pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#ACCAD5]/30 to-[#F0944D]/20 flex items-center justify-center text-slate-800">
                <Briefcase className="h-5 w-5 text-[#F0944D]" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold text-slate-900">
                  {isEditing ? `Edit Deal (${deal?.dealNumber})` : "Create New Engagement Deal"}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500">
                  Manage commercial scope, partner revenue split, client/company sync, legal contracts, and operations handover.
                </DialogDescription>
              </div>
            </div>

            {deal?.accountsStatus && (
              <Badge variant="outline" className="text-xs bg-slate-50 font-semibold">
                Status: {deal.accountsStatus.replace("_", " ")}
              </Badge>
            )}
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit as any, onFormError)} className="space-y-6 pt-3">
          {/* SECTION 1: CLIENT SECTION (SYNCED WITH MASTER CLIENTS) */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-3">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-[#F0944D]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  1. Client Details (Auto-updates Master Client Record) *
                </h4>
              </div>

              {liveClients.length > 0 && !isEditing && (
                <div className="flex items-center gap-2 relative" ref={clientComboboxRef}>
                  <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    Pick Existing:
                  </span>
                  <div className="relative w-64 sm:w-72">
                    <button
                      type="button"
                      onClick={() => setClientDropdownOpen((p) => !p)}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-xs flex items-center justify-between gap-2 hover:border-[#F0944D]/60 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20 cursor-pointer"
                    >
                      <span className="truncate text-left">
                        {selectedClientObj
                          ? `${selectedClientObj.name} (${selectedClientObj.phone})`
                          : `Select client... (${liveClients.length})`}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>

                    {clientDropdownOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-80 sm:w-96 rounded-xl bg-white border border-slate-200 shadow-xl z-50 overflow-hidden">
                        <div className="p-2 border-b border-slate-100 bg-[#FCFAF7] sticky top-0">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              ref={clientSearchInputRef}
                              type="text"
                              value={clientSearchQuery}
                              onChange={(e) => {
                                setClientSearchQuery(e.target.value);
                                setClientActiveIndex(0);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "ArrowDown") {
                                  e.preventDefault();
                                  setClientActiveIndex((prev) =>
                                    Math.min(prev + 1, Math.max(0, filteredClients.length - 1))
                                  );
                                } else if (e.key === "ArrowUp") {
                                  e.preventDefault();
                                  setClientActiveIndex((prev) => Math.max(0, prev - 1));
                                } else if (e.key === "Enter") {
                                  e.preventDefault();
                                  const target = filteredClients[clientActiveIndex];
                                  if (target) handleSelectClient(target.id);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setClientDropdownOpen(false);
                                }
                              }}
                              placeholder="Search by client name, phone, email, or CL-ID..."
                              className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/30"
                            />
                            {clientSearchQuery && (
                              <button
                                type="button"
                                onClick={() => setClientSearchQuery("")}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                          <button
                            type="button"
                            onClick={handleClearClient}
                            className="w-full px-3 py-2 text-left text-[11px] font-semibold text-[#C66318] bg-orange-50/40 hover:bg-orange-50 flex items-center justify-between cursor-pointer"
                          >
                            <span>+ Clear Selection / Create New Client</span>
                            {!selectedClientId && <Check className="w-3.5 h-3.5 text-[#F0944D]" />}
                          </button>

                          {filteredClients.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-slate-400">
                              No clients match &ldquo;{clientSearchQuery}&rdquo;.
                            </div>
                          ) : (
                            filteredClients.map((c, idx) => {
                              const isSelected = selectedClientId === c.id;
                              const isActive = idx === clientActiveIndex;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => handleSelectClient(c.id)}
                                  onMouseEnter={() => setClientActiveIndex(idx)}
                                  className={`w-full px-3 py-2 text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? "bg-orange-50/80"
                                      : isActive
                                      ? "bg-slate-50"
                                      : "hover:bg-slate-50"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-slate-900 truncate">
                                      {c.name}
                                    </span>
                                    {c.clientNumber && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                                        {c.clientNumber}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                    {[c.phone, c.email, c.companyName]
                                      .filter(Boolean)
                                      .join(" • ")}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-medium text-slate-700">Client Name *</Label>
                <Input
                  {...register("clientName")}
                  placeholder="e.g. Anand Mahindra"
                  className="mt-1 text-xs"
                />
                {errors.clientName && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.clientName.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Primary Phone *</Label>
                <Input
                  {...register("clientPhone")}
                  placeholder="e.g. 9825012345"
                  className="mt-1 text-xs"
                />
                {errors.clientPhone && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.clientPhone.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Email Address</Label>
                <Input
                  {...register("clientEmail")}
                  placeholder="e.g. anand@example.com"
                  className="mt-1 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Alternate Phone</Label>
                <Input
                  {...register("clientAlternatePhone")}
                  placeholder="Optional alternate"
                  className="mt-1 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Gender</Label>
                <select
                  {...register("clientGender")}
                  className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-xs"
                >
                  <option value="">Select gender...</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">City & State</Label>
                <div className="grid grid-cols-2 gap-1 mt-1">
                  <Input {...register("clientCity")} placeholder="City" className="text-xs" />
                  <Input {...register("clientState")} placeholder="State" className="text-xs" />
                </div>
              </div>

              <div className="md:col-span-3">
                <Label className="text-xs font-medium text-slate-700">
                  Client Address <span className="text-rose-500">*</span>
                </Label>
                <Input
                  {...register("clientAddress")}
                  placeholder="Full residential or commercial address"
                  className="mt-1 text-xs"
                />
                {errors.clientAddress && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.clientAddress.message}</p>
                )}
              </div>
            </div>
          </div>

          {/* SECTION 2: BASIC DETAILS & REVENUE SPLIT */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-3">
              <Users className="h-4 w-4 text-[#ACCAD5]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                2. Deal Basics & BDM Revenue Split
              </h4>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <Label className="text-xs font-medium text-slate-700">Deal Title / Engagement Name *</Label>
                <Input
                  {...register("title")}
                  placeholder="e.g. Apex Legal Solutions - Private Limited & Trademark"
                  className="mt-1 text-xs"
                />
                {errors.title && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.title.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Booking Date *</Label>
                <Input
                  type="date"
                  {...register("bookingDate")}
                  className="mt-1 text-xs"
                />
                {errors.bookingDate && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.bookingDate.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs font-medium text-slate-700">Primary BDM (Owner) *</Label>
                <select
                  {...register("assignedEmployeeId")}
                  className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-xs"
                >
                  <option value="" disabled>
                    Select primary BDM...
                  </option>
                  {masterData.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.department})
                    </option>
                  ))}
                </select>
                {errors.assignedEmployeeId && (
                  <p className="text-[10px] text-rose-500 mt-1">
                    {errors.assignedEmployeeId.message}
                  </p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">
                  Partner BDM (Optional 50% Split)
                </Label>
                <select
                  {...register("partnerBdmId")}
                  className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-xs"
                >
                  <option value="">No Partner BDM (100% to Primary)</option>
                  {masterData.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.department})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">
                  PAN Card Number <span className="text-rose-500">*</span>
                </Label>
                <Input
                  {...register("panNumber", {
                    onChange: (e) => {
                      e.target.value = e.target.value.toUpperCase();
                    },
                  })}
                  placeholder="e.g. ABCDE1234F"
                  maxLength={10}
                  className="mt-1 text-xs uppercase font-mono"
                />
                {errors.panNumber && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.panNumber.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">
                  GST Number
                </Label>
                <input
                  type="text"
                  {...register("gstNumber", {
                    onChange: (e) => {
                      e.target.value = e.target.value.toUpperCase().trim();
                    },
                  })}
                  placeholder="e.g. 24ABCDE1234F1Z5"
                  maxLength={20}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 uppercase font-mono placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
                {errors.gstNumber && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.gstNumber.message}</p>
                )}
              </div>

              {watchedPartnerBdmId && (
                <div className="md:col-span-2 lg:col-span-4 p-2.5 rounded-lg bg-amber-50/80 border border-amber-200/70 text-xs text-amber-800 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>50%–50% Revenue Split Active:</strong> Sales achievement (Excl. GST) splits equally —{" "}
                    <strong>
                      ₹{(commercialSummary.subTotal / 2).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </strong>{" "}
                    each between Primary BDM and Partner BDM.
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 3: COMPANY SECTION (SYNCED WITH MASTER COMPANIES) */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#ACCAD5]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  3. Company / Entity Details (Auto-syncs Companies Master) *
                </h4>
              </div>

              {masterData.companies.length > 0 && !isEditing && (
                <div className="flex items-center gap-2 relative" ref={companyComboboxRef}>
                  <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    Pick Company:
                  </span>
                  <div className="relative w-64 sm:w-72">
                    <button
                      type="button"
                      onClick={() => setCompanyDropdownOpen((p) => !p)}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 shadow-xs flex items-center justify-between gap-2 hover:border-[#F0944D]/60 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20 cursor-pointer"
                    >
                      <span className="truncate text-left">
                        {selectedCompanyObj
                          ? selectedCompanyObj.name
                          : `Select registered company... (${masterData.companies.length})`}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>

                    {companyDropdownOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-80 sm:w-96 rounded-xl bg-white border border-slate-200 shadow-xl z-50 overflow-hidden">
                        <div className="p-2 border-b border-slate-100 bg-[#FCFAF7] sticky top-0">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              ref={companySearchInputRef}
                              type="text"
                              value={companySearchQuery}
                              onChange={(e) => {
                                setCompanySearchQuery(e.target.value);
                                setCompanyActiveIndex(0);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "ArrowDown") {
                                  e.preventDefault();
                                  setCompanyActiveIndex((prev) =>
                                    Math.min(prev + 1, Math.max(0, filteredCompanies.length - 1))
                                  );
                                } else if (e.key === "ArrowUp") {
                                  e.preventDefault();
                                  setCompanyActiveIndex((prev) => Math.max(0, prev - 1));
                                } else if (e.key === "Enter") {
                                  e.preventDefault();
                                  const target = filteredCompanies[companyActiveIndex];
                                  if (target) handleSelectCompany(target.id);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setCompanyDropdownOpen(false);
                                }
                              }}
                              placeholder="Search company name or type..."
                              className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/30"
                            />
                            {companySearchQuery && (
                              <button
                                type="button"
                                onClick={() => setCompanySearchQuery("")}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                          <button
                            type="button"
                            onClick={handleClearCompany}
                            className="w-full px-3 py-2 text-left text-[11px] font-semibold text-[#C66318] bg-orange-50/40 hover:bg-orange-50 flex items-center justify-between cursor-pointer"
                          >
                            <span>+ Clear Selection / Enter New Company</span>
                            {!selectedCompanyId && <Check className="w-3.5 h-3.5 text-[#F0944D]" />}
                          </button>

                          {filteredCompanies.length === 0 ? (
                            <div className="px-3 py-6 text-center text-xs text-slate-400">
                              No companies match &ldquo;{companySearchQuery}&rdquo;.
                            </div>
                          ) : (
                            filteredCompanies.map((co, idx) => {
                              const isSelected = selectedCompanyId === co.id;
                              const isActive = idx === companyActiveIndex;
                              return (
                                <button
                                  key={co.id}
                                  type="button"
                                  onClick={() => handleSelectCompany(co.id)}
                                  onMouseEnter={() => setCompanyActiveIndex(idx)}
                                  className={`w-full px-3 py-2 text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? "bg-orange-50/80"
                                      : isActive
                                      ? "bg-slate-50"
                                      : "hover:bg-slate-50"
                                  }`}
                                >
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {co.name}
                                  </div>
                                  {co.companyType && (
                                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                      {co.companyType}
                                    </div>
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
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-medium text-slate-700">Company Name *</Label>
                <Input
                  {...register("companyName")}
                  placeholder="e.g. Apex Legal Technologies Pvt Ltd"
                  className="mt-1 text-xs"
                />
                {errors.companyName && (
                  <p className="text-[10px] text-rose-500 mt-1">{errors.companyName.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Company Type</Label>
                <select
                  {...register("companyType")}
                  className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-xs"
                >
                  <option value="Private Limited Company">Private Limited Company</option>
                  <option value="Limited Liability Partnership (LLP)">LLP</option>
                  <option value="One Person Company (OPC)">One Person Company (OPC)</option>
                  <option value="Sole Proprietorship">Sole Proprietorship</option>
                  <option value="Partnership Firm">Partnership Firm</option>
                  <option value="Public Limited Company">Public Limited Company</option>
                  <option value="Section 8 / NGO">Section 8 / NGO</option>
                </select>
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Incorporation Date</Label>
                <Input
                  type="date"
                  {...register("companyIncorporatedDate")}
                  className="mt-1 text-xs"
                />
              </div>

              <div className="md:col-span-3">
                <Label className="text-xs font-medium text-slate-700">Registered Premises Address</Label>
                <Input
                  {...register("companyAddress")}
                  placeholder="Corporate registered office address"
                  className="mt-1 text-xs"
                />
              </div>
            </div>
          </div>

          {/* SECTION 4: SERVICES SUBFORM (REPEATABLE ROWS WITH LEGAL CONFIG) */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/60 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#F0944D]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  4. Scope of Services & Collections Breakdown ({serviceLines.length})
                </h4>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddServiceLine}
                className="h-8 text-xs gap-1.5 border-[#F0944D]/30 text-[#F0944D] hover:bg-[#F0944D]/10"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Service Line
              </Button>
            </div>

            {serviceLines.map((line, index) => (
              <div
                key={line.uid || line.id || index}
                className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-3 relative group"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(220px,2.3fr)_minmax(100px,1fr)_minmax(100px,1fr)_minmax(100px,1fr)_minmax(96px,0.95fr)_36px] gap-2.5 items-start">
                  {/* Service selector + editable name (no overlapping underlined text above) */}
                  <div className="space-y-1.5 min-w-0">
                    <Label className="text-[11px] font-semibold text-slate-700 h-4 flex items-center whitespace-nowrap">
                      Service #{index + 1} *
                    </Label>
                    {masterData.services.length > 0 && (
                      <select
                        className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/25 truncate"
                        onChange={(e) => handleSelectService(index, e.target.value)}
                        value={line.serviceId || ""}
                      >
                        <option value="">
                          Select service from catalog...
                        </option>
                        {masterData.services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.remarks ? `${s.name} — ${s.remarks}` : s.name} (Min: ₹{s.minimumPrice})
                          </option>
                        ))}
                        <option value="OTHER">Other / Custom Service</option>
                      </select>
                    )}
                    {(masterData.services.length === 0 ||
                      line.serviceId === "OTHER" ||
                      line.serviceId === "CUSTOM" ||
                      (!line.serviceId && Boolean(line.serviceName?.trim()))) && (
                      <Input
                        value={line.serviceName}
                        onChange={(e) =>
                          handleServiceFieldChange(index, "serviceName", e.target.value)
                        }
                        placeholder="Select or type a service..."
                        className="text-xs h-8"
                      />
                    )}
                    {errors.services?.[index]?.serviceName && (
                      <p className="text-[10px] font-medium text-rose-500">
                        {errors.services[index]?.serviceName?.message}
                      </p>
                    )}
                  </div>

                  {/* Total Amount */}
                  <div className="space-y-1.5 min-w-0">
                    <Label className="text-[11px] font-semibold text-slate-700 h-4 flex items-center whitespace-nowrap">
                      Total (₹) *
                    </Label>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={line.totalAmount}
                      onChange={(e) => handleServiceTotalChange(index, e.target.value)}
                      className="text-xs h-8 font-semibold text-slate-900"
                    />
                    {errors.services?.[index]?.totalAmount && (
                      <p className="text-[10px] font-medium text-rose-500">
                        {errors.services[index]?.totalAmount?.message}
                      </p>
                    )}
                  </div>

                  {/* Without GST Amount */}
                  <div className="space-y-1.5 min-w-0">
                    <Label className="text-[11px] font-semibold text-slate-500 h-4 flex items-center whitespace-nowrap">
                      Excl. GST (₹)
                    </Label>
                    <Input
                      type="number"
                      step="any"
                      readOnly
                      value={line.withoutGstAmount}
                      className="text-xs h-8 bg-slate-50 text-slate-600"
                    />
                  </div>

                  {/* Received Amount */}
                  <div className="space-y-1.5 min-w-0">
                    <Label className="text-[11px] font-semibold text-emerald-700 h-4 flex items-center whitespace-nowrap">
                      Received (₹)
                    </Label>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={line.amountReceived}
                      onChange={(e) => handleServiceReceivedChange(index, e.target.value)}
                      className="text-xs h-8 font-semibold text-emerald-800 bg-emerald-50/50"
                    />
                  </div>

                  {/* Pending Amount */}
                  <div className="space-y-1.5 min-w-[96px]">
                    <Label className="text-[11px] font-semibold text-amber-700 h-4 flex items-center whitespace-nowrap">
                      Pending
                    </Label>
                    <Input
                      type="number"
                      readOnly
                      value={line.amountPending}
                      className="text-xs h-8 w-full min-w-[96px] bg-amber-50/60 font-semibold text-amber-800"
                    />
                  </div>

                  {/* Remove Button */}
                  <div className="flex items-start justify-center pt-5">
                    {serviceLines.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemoveServiceLine(index)}
                        className="h-8 w-8 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                        title="Remove service"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Remarks */}
                <div>
                  <Input
                    value={line.remarks}
                    onChange={(e) =>
                      handleServiceFieldChange(index, "remarks", e.target.value)
                    }
                    placeholder="Service deliverables, filing steps, or internal instructions"
                    className="text-[11px] h-7 bg-slate-50/70 border-dashed"
                  />
                </div>

                {/* Legal Configuration Per Service Row (Hidden for Sales, Read-Only for non-Legal, Editable for Legal & Super Admin) */}
                {canViewLegal && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 text-xs shadow-2xs">
                    <div>
                      <Label className="text-[10px] font-semibold text-slate-700">Internal Team Type</Label>
                      <select
                        value={line.teamType}
                        onChange={(e) =>
                          handleServiceFieldChange(index, "teamType", e.target.value)
                        }
                        disabled={!canEditLegal}
                        className={`w-full mt-1 h-8 rounded-lg border border-slate-200 px-2 text-[11px] font-medium ${!canEditLegal ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"
                          }`}
                      >
                        <option value="Incorporation">Incorporation</option>
                        <option value="Compliance">Compliance</option>
                        <option value="Funding">Funding</option>
                        <option value="Certification">Certification</option>
                        <option value="Digital Marketing">Digital Marketing</option>
                      </select>
                    </div>

                    <div>
                      <Label className="text-[10px] font-semibold text-slate-700">Internal Legal Status</Label>
                      <select
                        value={line.legalStatus}
                        onChange={(e) =>
                          handleServiceFieldChange(
                            index,
                            "legalStatus",
                            e.target.value as LegalStatus
                          )
                        }
                        disabled={!canEditLegal}
                        className={`w-full mt-1 h-8 rounded-lg border border-slate-200 px-2 text-[11px] font-medium ${!canEditLegal ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"
                          }`}
                      >
                        <option value={LegalStatus.PENDING}>Pending</option>
                        <option value={LegalStatus.IN_PROGRESS}>In-Progress</option>
                        <option value={LegalStatus.UNDER_REVIEW}>Under Review</option>
                        <option value={LegalStatus.DRAFTED}>Drafted</option>
                        <option value={LegalStatus.SENT}>Sent</option>
                        <option value={LegalStatus.RECEIVED}>Received</option>
                        <option value={LegalStatus.EXECUTED}>Executed</option>
                        <option value={LegalStatus.REJECTED}>Rejected</option>
                      </select>
                    </div>

                    <div>
                      <Label className="text-[10px] font-semibold text-slate-700">Types of Legal Documents</Label>
                      <select
                        value={line.legalDocType}
                        onChange={(e) =>
                          handleServiceFieldChange(index, "legalDocType", e.target.value)
                        }
                        disabled={!canEditLegal}
                        className={`w-full mt-1 h-8 rounded-lg border border-slate-200 px-2 text-[11px] font-medium ${!canEditLegal ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"
                          }`}
                      >
                        <option value="Service Agreement">Service Agreement</option>
                        <option value="Non-Disclosure Agreement (NDA)">NDA</option>
                        <option value="Undertaking (UT)">Undertaking (UT)</option>
                        <option value="Memorandum of Understanding (MOU)">MOU</option>
                        <option value="Power of Attorney (POA)">Power of Attorney (POA)</option>
                        <option value="Retainership Agreement">Retainership Agreement</option>
                        <option value="Board Resolution">Board Resolution</option>
                      </select>
                    </div>

                    <div>
                      <Label className="text-[10px] font-semibold text-slate-700">Agreement Terms</Label>
                      <Input
                        value={line.agreementTerms}
                        onChange={(e) =>
                          handleServiceFieldChange(index, "agreementTerms", e.target.value)
                        }
                        placeholder="Agreement terms or milestones"
                        disabled={!canEditLegal}
                        className={`text-[11px] h-8 mt-1 ${!canEditLegal ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"
                          }`}
                      />
                    </div>

                    <div>
                      <Label className="text-[10px] font-semibold text-slate-700">Legal Remarks</Label>
                      <Input
                        value={line.legalRemarks}
                        onChange={(e) =>
                          handleServiceFieldChange(index, "legalRemarks", e.target.value)
                        }
                        placeholder="Client signature, queries, notes"
                        disabled={!canEditLegal}
                        className={`text-[11px] h-8 mt-1 ${!canEditLegal ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"
                          }`}
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* SECTION 5: LEGAL TRACKING & DOCUMENT DISPATCH (Strictly Legal Dept & Super Admin Only) */}
          {canAccessLegalDocTracking && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200/60 pb-3">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-[#ACCAD5]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    5. Legal Department Tracking & Document Execution
                  </h4>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <Label className="text-[11px] font-medium text-slate-700">Legal Doc Sender Name</Label>
                  <select
                    {...register("legalDocSenderName")}
                    className="w-full mt-1 h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/30"
                  >
                    <option value="">Select Legal sender...</option>
                    {deal?.legalDocSenderName &&
                      !legalEmployees.some((e) => e.name === deal.legalDocSenderName) && (
                        <option value={deal.legalDocSenderName}>
                          {deal.legalDocSenderName} (Legacy)
                        </option>
                      )}
                    {legalEmployees.map((emp) => (
                      <option key={emp.id} value={emp.name}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-[11px] font-medium text-slate-700">Sender Dispatch Date</Label>
                  <Input
                    type="date"
                    {...register("legalDocSenderDate")}
                    className="mt-1 text-xs h-8 bg-white"
                  />
                </div>

                <div>
                  <Label className="text-[11px] font-medium text-slate-700">Legal Doc Receiver Name</Label>
                  <select
                    {...register("legalDocReceiverName")}
                    className="w-full mt-1 h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/30"
                  >
                    <option value="">Select Legal receiver...</option>
                    {deal?.legalDocReceiverName &&
                      !legalEmployees.some((e) => e.name === deal.legalDocReceiverName) && (
                        <option value={deal.legalDocReceiverName}>
                          {deal.legalDocReceiverName} (Legacy)
                        </option>
                      )}
                    {legalEmployees.map((emp) => (
                      <option key={emp.id} value={emp.name}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-[11px] font-medium text-slate-700">Receiver Signed Date</Label>
                  <Input
                    type="date"
                    {...register("legalDocReceiverDate")}
                    className="mt-1 text-xs h-8 bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION 6: LIVE SYNCD OPERATION STATUS SUBFORM (SALES READ-ONLY SYNC) */}
          {deal?.services && deal.services.some((s) => s.operation) && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-sky-200/80 pb-2">
                <div className="flex items-center gap-2">
                  <Cog className="h-4 w-4 text-sky-700" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-900">
                    Live Operational Execution Status (Sales Read-Only Sync)
                  </h4>
                </div>
                <Badge variant="outline" className="text-[10px] bg-white text-sky-700 border-sky-300">
                  Operations Synced
                </Badge>
              </div>

              <div className="divide-y divide-sky-100 rounded-lg border border-sky-200/80 bg-white overflow-hidden text-xs">
                {deal.services.map((s, idx) => {
                  const op = s.operation;
                  if (!op) return null;
                  return (
                    <div key={idx} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-800">
                            {op.operationNumber}
                          </span>
                          <span className="font-semibold text-slate-900">{s.serviceName}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {s.teamType}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Stage: <strong className="text-slate-800">{op.internalStage}</strong> ({op.stage})
                        </p>
                      </div>

                      <div className="text-left sm:text-right text-[11px] text-slate-600">
                        <p>
                          TL: <strong>{op.assignedTlName || "Pending Assign"}</strong>
                        </p>
                        <p>
                          TM: <strong>{op.assignedTmName || "Pending Assign"}</strong>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SECTION 7: ATTACHMENTS (PAYMENT SCREENSHOT + CLIENT DOCUMENTS) */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-3">
              <UploadCloud className="h-4 w-4 text-[#ACCAD5]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                7. Attachments & Contracts
              </h4>
            </div>

            {/* Payment Proofs / Screenshots (Multi-file Cloudflare R2) */}
            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Payment Proofs / Screenshots (Multi-file supported)
                </Label>
                {uploadedScreenshots.length > 0 && (
                  <span className="text-[11px] font-semibold text-[#F0944D]">
                    {uploadedScreenshots.length} screenshot{uploadedScreenshots.length !== 1 ? "s" : ""} attached
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="file"
                  multiple
                  accept="image/*,.pdf"
                  onChange={handleScreenshotUpload}
                  disabled={isUploadingScreenshot}
                  className="block w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
                />
                {isUploadingScreenshot && (
                  <Loader2 className="h-4 w-4 animate-spin text-[#F0944D] shrink-0" />
                )}
              </div>

              {uploadedScreenshots.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                  {uploadedScreenshots.map((item, idx) => {
                    const isPdf = /\.pdf($|\?)/i.test(item.url);
                    return (
                      <div
                        key={`${item.url}-${idx}`}
                        className="relative group rounded-xl border border-slate-200 bg-slate-50/70 p-2 flex items-center gap-2 shadow-2xs"
                      >
                        <div
                          className="h-11 w-11 rounded-lg bg-white overflow-hidden shrink-0 cursor-pointer flex items-center justify-center border border-slate-200"
                          onClick={() =>
                            openDocumentPreview(
                              item.url,
                              item.name || `Payment Proof ${idx + 1} of ${uploadedScreenshots.length}`,
                              isPdf ? "pdf" : "image"
                            )
                          }
                          title="Click to preview screenshot"
                        >
                          {isPdf ? (
                            <FileText className="h-5 w-5 text-red-500" />
                          ) : (
                            <img
                              src={item.url}
                              alt={item.name || `Slip ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 pr-5">
                          <p
                            className="text-[11px] font-semibold text-slate-800 truncate"
                            title={item.name}
                          >
                            {item.name || `Slip ${idx + 1}`}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              openDocumentPreview(
                                item.url,
                                item.name || `Payment Proof ${idx + 1} of ${uploadedScreenshots.length}`,
                                isPdf ? "pdf" : "image"
                              )
                            }
                            className="text-[10px] text-[#F0944D] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="h-2.5 w-2.5" />
                            Slip {idx + 1} of {uploadedScreenshots.length}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveScreenshot(idx)}
                          className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-white border border-slate-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer"
                          title="Remove screenshot"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Client KYC & Documents Upload (Multi-File Support to Cloudflare R2) */}
            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <Label className="text-xs font-semibold text-slate-700">
                  Agreements, NDAs, & KYC Documents ({watchedDocuments.length})
                </Label>
                {watchedDocuments.length > 0 && (
                  <span className="text-[11px] text-slate-500 font-medium">
                    {watchedDocuments.length} document{watchedDocuments.length !== 1 ? "s" : ""} attached
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  placeholder="Doc title prefix (optional for multi-file)"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="text-xs h-8"
                />
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
                >
                  <option value="CLIENT_KYC">Client KYC / ID Proof</option>
                  <option value="SERVICE_AGREEMENT">Service Agreement</option>
                  <option value="NON_DISCLOSURE_AGREEMENT">Non-Disclosure Agreement (NDA)</option>
                  <option value="POWER_OF_ATTORNEY">Power of Attorney</option>
                  <option value="TAX_INVOICE">Tax Invoice</option>
                  <option value="OTHER">Other Document</option>
                </select>

                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    multiple
                    onChange={handleDocumentUpload}
                    disabled={isUploadingDoc}
                    className="block w-full text-xs text-slate-500 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-xs file:bg-[#ACCAD5]/20 hover:file:bg-[#ACCAD5]/30 cursor-pointer disabled:opacity-50"
                  />
                  {isUploadingDoc && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#ACCAD5] font-medium shrink-0">
                      <Loader2 className="h-4 w-4 animate-spin text-[#ACCAD5]" />
                      <span>{uploadProgressText || "Uploading..."}</span>
                    </div>
                  )}
                </div>
              </div>

              {watchedDocuments.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden">
                  {watchedDocuments.map((doc, dIdx) => (
                    <div key={dIdx} className="p-2 flex items-center justify-between text-xs bg-slate-50/50 hover:bg-slate-50 transition-colors">
                      <div className="flex items-center gap-2">
                        <FileText className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span className="font-medium text-slate-800 break-all">{doc.title}</span>
                        <Badge variant="outline" className="text-[10px] bg-white border-slate-200 shrink-0">
                          {doc.docType.replace(/_/g, " ")}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            openDocumentPreview(
                              doc.fileUrl,
                              `${doc.title} (${doc.docType.replace(/_/g, " ")})`
                            )
                          }
                          className="text-sky-600 hover:text-sky-700 flex items-center gap-1 text-[11px] font-medium hover:underline cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          Preview Document
                        </button>
                        <button
                          type="button"
                          title="Remove document"
                          onClick={() => {
                            const updated = watchedDocuments.filter((_, i) => i !== dIdx);
                            setValue("documents", updated, { shouldDirty: true });
                          }}
                          className="text-rose-500 hover:text-rose-700 p-1 rounded hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* SECTION 8: COMMERCIAL SUMMARY & HANDOVER GATES */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-3">
              <Calculator className="h-4 w-4 text-[#ACCAD5]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                8. Commercial Summary & Operational Handover Gates
              </h4>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                  Taxable Subtotal
                </span>
                <p className="text-sm font-bold text-slate-800 mt-0.5">
                  ₹{commercialSummary.subTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                  GST 18% Total
                </span>
                <p className="text-sm font-bold text-slate-800 mt-0.5">
                  ₹{commercialSummary.gstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="text-[10px] text-emerald-700 uppercase tracking-wider font-semibold">
                  Amount Received
                </span>
                <p className="text-sm font-bold text-emerald-700 mt-0.5">
                  ₹{commercialSummary.amountReceived.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <span className="text-[10px] text-amber-700 uppercase tracking-wider font-semibold">
                  Pending Balance
                </span>
                <p className="text-sm font-bold text-amber-700 mt-0.5">
                  ₹{commercialSummary.amountPending.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            {/* Handover Gate Action Bars */}
            {isEditing && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xs">
                <div className="space-y-0.5 text-center sm:text-left">
                  <h5 className="text-xs font-bold text-slate-800 flex items-center justify-center sm:justify-start gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Deal Handover Stage: {watch("accountsStatus").replace("_", " ")}
                  </h5>
                  <p className="text-[11px] text-slate-500">
                    {watch("accountsStatus") === "DRAFT"
                      ? "Complete required fields and send to Accounts for payment verification."
                      : watch("accountsStatus") === "PENDING_ACCOUNTS"
                        ? "Under review by Accounts."
                        : watch("accountsStatus") === "ACCOUNTS_VERIFIED"
                          ? "Verified by Accounts. Ready for Legal drafting and handover."
                          : watch("accountsStatus") === "SENT_TO_LEGAL"
                            ? "Legal has prepared documentation. Ready to dispatch to Operations (auto-spawns execution child records)."
                            : watch("accountsStatus") === "SENT_TO_OPERATION"
                              ? "Child operational execution files are currently active under Operations."
                              : watch("accountsStatus") === "QUALITY"
                                ? "All child operations completed! Parent Deal is rolled up to Quality for final audit."
                                : "Deal active."}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {/* Gate 1: BDM sends to Accounts */}
                  {watch("accountsStatus") === "DRAFT" && (
                    <Button
                      type="button"
                      disabled={!isGatekeepingComplete || isSendingToAccounts}
                      onClick={handleSendToAccountsClick}
                      className="shrink-0 h-9 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs gap-1.5"
                    >
                      {isSendingToAccounts ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Send to Accounts for Verification
                    </Button>
                  )}

                  {/* Gate 2: Legal sends to Operations (Auto-Spawns Child Operations) */}
                  {(watch("accountsStatus") === "SENT_TO_LEGAL" || watch("accountsStatus") === "ACCOUNTS_VERIFIED") && onSendToOperation && (
                    <Button
                      type="button"
                      disabled={isSendingToOperation}
                      onClick={handleSendToOperationClick}
                      className="shrink-0 h-9 text-xs font-semibold bg-gradient-to-r from-emerald-600 to-sky-600 hover:opacity-95 text-white shadow-xs gap-1.5"
                    >
                      {isSendingToOperation ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Cog className="h-3.5 w-3.5" />
                      )}
                      Send to Operation (Auto-Spawn)
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="text-xs text-slate-600"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || isUploadingScreenshot || isUploadingDoc}
              className="text-xs bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 font-semibold shadow-xs hover:opacity-95"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  Saving Deal...
                </>
              ) : isEditing ? (
                "Save Deal Changes"
              ) : (
                "Create Deal"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

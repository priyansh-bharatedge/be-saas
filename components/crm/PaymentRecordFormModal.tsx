"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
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
import {
  IndianRupee,
  UploadCloud,
  CheckCircle2,
  Building2,
  User,
  Plus,
  Loader2,
  FileText,
  Search,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  X,
  AlertTriangle,
  Sparkles,
  Briefcase,
} from "lucide-react";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";
import {
  paymentRecordSchema,
  quickClientSchema,
  PaymentRecordFormData,
  QuickClientFormData,
  PaymentMasterData,
  PaymentDealOption,
  UnconvertedFirstPaymentOption,
  SerializedPaymentRecord,
} from "@/lib/validations/payment";
import {
  createQuickClientAction,
  createQuickDealForClientAction,
  convertPaymentToDraftDealAction,
} from "@/lib/actions/payments";
import {
  matchClientDealCriteria,
  formatLinkedDealOptionLabel,
  normalizePhoneLast10,
} from "@/lib/crm/phone-utils";
import { SalaryEntity, PaymentType, PaymentVerificationStatus } from "@prisma/client";
import { toast } from "sonner";

interface PaymentRecordFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  masterData: PaymentMasterData;
  onSubmit: (data: PaymentRecordFormData) => Promise<void>;
  onClientCreated?: (client: PaymentMasterData["clients"][number]) => void;
  onDealCreated?: (deal: PaymentDealOption) => void;
  isSubmitting?: boolean;
}

export default function PaymentRecordFormModal({
  open,
  onOpenChange,
  masterData,
  onSubmit,
  onClientCreated,
  onDealCreated,
  isSubmitting = false,
}: PaymentRecordFormModalProps) {
  // Quick client modal state
  const [isQuickClientOpen, setIsQuickClientOpen] = useState(false);
  const [quickClientName, setQuickClientName] = useState("");
  const [quickClientPhone, setQuickClientPhone] = useState("");
  const [quickClientEmail, setQuickClientEmail] = useState("");
  const [isCreatingQuickClient, setIsCreatingQuickClient] = useState(false);

  // Live matched deals + unconverted first payments for selected client
  const [liveMatchedDeals, setLiveMatchedDeals] = useState<PaymentDealOption[]>([]);
  const [unconvertedFirstPayments, setUnconvertedFirstPayments] = useState<
    UnconvertedFirstPaymentOption[]
  >([]);
  const [isLoadingClientDeals, setIsLoadingClientDeals] = useState(false);

  // Inline Quick Deal / Convert First Payment modal state (never clears parent form fields)
  const [isCreateDealModalOpen, setIsCreateDealModalOpen] = useState(false);
  const [quickDealTitle, setQuickDealTitle] = useState("");
  const [quickDealCompanyName, setQuickDealCompanyName] = useState("");
  const [quickDealTotalValue, setQuickDealTotalValue] = useState("");
  const [quickDealServiceName, setQuickDealServiceName] = useState("");
  const [quickDealBookingDate, setQuickDealBookingDate] = useState("");
  const [isCreatingQuickDeal, setIsCreatingQuickDeal] = useState(false);
  const [convertingPaymentId, setConvertingPaymentId] = useState<string | null>(null);

  // File upload state for screenshot(s)
  const [isUploadingScreenshot, setIsUploadingScreenshot] = useState(false);
  const [uploadedScreenshots, setUploadedScreenshots] = useState<{ url: string; key?: string; name: string }[]>([]);

  // Client search query
  const [clientSearchTerm, setClientSearchTerm] = useState("");
  const [globalClientResults, setGlobalClientResults] = useState<PaymentMasterData["clients"]>([]);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<PaymentRecordFormData>({
    resolver: zodResolver(paymentRecordSchema) as any,
    defaultValues: {
      clientId: "",
      clientName: "",
      clientPhone: "",
      clientEmail: "",
      dealId: "",
      amount: 10000,
      bankType: SalaryEntity.BSPL,
      paymentType: PaymentType.FIRST_PAYMENT,
      paymentMode: "BANK_TRANSFER",
      transactionRef: "",
      screenshotUrl: "",
      screenshotKey: "",
      screenshotUrls: [],
      paymentDate: new Date().toISOString().split("T")[0],
      remarks: "",
    },
  });

  const selectedPaymentType = watch("paymentType");
  const selectedClientId = watch("clientId");
  const selectedBankType = watch("bankType");
  const selectedDealId = watch("dealId");

  useEffect(() => {
    if (open) {
      reset({
        clientId: "",
        clientName: "",
        clientPhone: "",
        clientEmail: "",
        dealId: "",
        amount: 10000,
        bankType: SalaryEntity.BSPL,
        paymentType: PaymentType.FIRST_PAYMENT,
        paymentMode: "BANK_TRANSFER",
        transactionRef: "",
        screenshotUrl: "",
        screenshotKey: "",
        screenshotUrls: [],
        paymentDate: new Date().toISOString().split("T")[0],
        remarks: "",
      });
      setUploadedScreenshots([]);
      setClientSearchTerm("");
      setLiveMatchedDeals([]);
      setUnconvertedFirstPayments([]);
      setIsCreateDealModalOpen(false);
    }
  }, [open, reset]);

  const selectedClient = useMemo(
    () => masterData.clients.find((c) => c.id === selectedClientId) || null,
    [masterData.clients, selectedClientId]
  );

  // Filter clients by search (name, phone with normalized digits, email, companyName)
  // Live global client lookup fallback when searching across all CRM clients
  useEffect(() => {
    const q = clientSearchTerm.trim();
    if (!open || q.length < 3) {
      setGlobalClientResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/crm/clients/search?query=${encodeURIComponent(q)}&limit=15`);
        const json = await res.json();
        if (!cancelled && json?.success && Array.isArray(json.clients)) {
          setGlobalClientResults(
            json.clients.map((c: any) => ({
              id: c.id,
              name: c.name,
              phone: c.phone,
              email: c.email || null,
              companyId: c.companyId || null,
              companyName: c.companyName || c.company?.name || null,
            }))
          );
        }
      } catch {
        // Ignore network errors on optional global lookup
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, clientSearchTerm]);

  const filteredClients = useMemo(() => {
    const combinedMap = new Map<string, PaymentMasterData["clients"][number]>();
    for (const c of masterData.clients) combinedMap.set(c.id, c);
    for (const c of globalClientResults) {
      if (!combinedMap.has(c.id)) combinedMap.set(c.id, c);
    }
    const allClients = Array.from(combinedMap.values());
    if (!clientSearchTerm.trim()) return allClients;
    const q = clientSearchTerm.toLowerCase().trim();
    const qDigits = normalizePhoneLast10(clientSearchTerm);
    return allClients.filter((c) => {
      const phoneDigits = normalizePhoneLast10(c.phone);
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (qDigits.length >= 4 && phoneDigits.includes(qDigits)) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.companyName && c.companyName.toLowerCase().includes(q))
      );
    });
  }, [masterData.clients, globalClientResults, clientSearchTerm]);

  // Synchronous local OR match from masterData.deals + live PostgreSQL lookup results
  const clientDeals = useMemo(() => {
    const localMatches = selectedClient
      ? masterData.deals.filter((d) => matchClientDealCriteria(d, selectedClient))
      : [];

    const byId = new Map<string, PaymentDealOption>();
    for (const d of liveMatchedDeals) byId.set(d.id, d);
    for (const d of localMatches) {
      if (!byId.has(d.id)) byId.set(d.id, d);
    }
    return Array.from(byId.values());
  }, [masterData.deals, selectedClient, liveMatchedDeals]);

  // Live lookup against GET /api/crm/deals whenever selected client changes
  useEffect(() => {
    if (!open || !selectedClient) {
      setLiveMatchedDeals([]);
      setUnconvertedFirstPayments([]);
      setIsLoadingClientDeals(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const loadClientDeals = async () => {
      setIsLoadingClientDeals(true);
      try {
        const params = new URLSearchParams({
          matchClient: "true",
          clientId: selectedClient.id,
        });
        if (selectedClient.companyId) params.set("companyId", selectedClient.companyId);
        if (selectedClient.phone) params.set("phone", selectedClient.phone);
        if (selectedClient.email) params.set("email", selectedClient.email);
        if (selectedClient.companyName) params.set("companyName", selectedClient.companyName);

        const res = await fetch(`/api/crm/deals?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const json = await res.json();
        if (cancelled || !res.ok || !json.success || !json.data) return;

        const fetchedDeals: PaymentDealOption[] = Array.isArray(json.data.deals)
          ? json.data.deals
          : [];
        const firstPayments: UnconvertedFirstPaymentOption[] = Array.isArray(
          json.data.unconvertedFirstPayments
        )
          ? json.data.unconvertedFirstPayments
          : [];

        setLiveMatchedDeals(fetchedDeals);
        setUnconvertedFirstPayments(firstPayments);

        // Auto-select first matched deal if none selected yet
        if (fetchedDeals.length > 0) {
          const current = watch("dealId");
          const stillValid = fetchedDeals.some((d) => d.id === current);
          if (!current || !stillValid) {
            setValue("dealId", fetchedDeals[0].id);
          }
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name !== "AbortError") {
          console.warn("[Client Deals Lookup Warning]:", err);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingClientDeals(false);
        }
      }
    };

    loadClientDeals();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, selectedClient, setValue, watch]);

  // Ensure switching to Remaining Payment auto-selects the first matched deal if available
  useEffect(() => {
    if (
      open &&
      selectedPaymentType === PaymentType.REMAINING_PAYMENT &&
      clientDeals.length > 0 &&
      !clientDeals.some((d) => d.id === selectedDealId)
    ) {
      setValue("dealId", clientDeals[0].id);
    }
  }, [open, selectedPaymentType, clientDeals, selectedDealId, setValue]);

  const handleSelectClient = (clientId: string) => {
    const client = masterData.clients.find((c) => c.id === clientId);
    if (!client) return;

    setValue("clientId", client.id);
    setValue("clientName", client.name);
    setValue("clientPhone", client.phone);
    setValue("clientEmail", client.email || "");

    // Match immediately across all 5 OR criteria from masterData.deals
    const deals = masterData.deals.filter((d) => matchClientDealCriteria(d, client));
    if (deals.length > 0) {
      setValue("dealId", deals[0].id);
    } else {
      setValue("dealId", "");
    }
  };

  // Open nested Create Deal / Convert First Payment modal without clearing parent form fields
  const handleOpenCreateDealFallback = () => {
    if (!selectedClient) {
      toast.error("Please select a client first.");
      return;
    }
    const enteredAmount = Number(watch("amount")) || 10000;
    const enteredDate = watch("paymentDate") || new Date().toISOString().split("T")[0];
    const company = selectedClient.companyName || selectedClient.name;
    setQuickDealCompanyName(company);
    setQuickDealTitle(`${company} - Engagement Deal`);
    setQuickDealTotalValue(String(enteredAmount));
    setQuickDealServiceName("");
    setQuickDealBookingDate(enteredDate);
    setIsCreateDealModalOpen(true);
  };

  const handleQuickDealCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient || isCreatingQuickDeal) return;

    const totalNum = Number(quickDealTotalValue);
    if (!Number.isFinite(totalNum) || totalNum <= 0) {
      toast.error("Please enter a valid positive Total Deal Value (₹).");
      return;
    }

    setIsCreatingQuickDeal(true);
    try {
      const res = await createQuickDealForClientAction({
        clientId: selectedClient.id,
        title: quickDealTitle.trim() || `${selectedClient.name} - Engagement Deal`,
        companyName: quickDealCompanyName.trim() || selectedClient.name,
        totalValue: totalNum,
        bookingDate: quickDealBookingDate,
        bankEntity: selectedBankType,
        serviceName: quickDealServiceName.trim() || undefined,
      });

      if (res.success && res.data) {
        const newDeal = res.data;
        setLiveMatchedDeals((prev) => [newDeal, ...prev.filter((d) => d.id !== newDeal.id)]);
        onDealCreated?.(newDeal);
        setValue("dealId", newDeal.id);
        setIsCreateDealModalOpen(false);
        toast.success(`Deal ${newDeal.dealNumber || ""} created and linked! Your payment details are preserved.`);
      } else {
        toast.error(res.error || "Failed to create deal.");
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create deal.");
    } finally {
      setIsCreatingQuickDeal(false);
    }
  };

  const handleConvertFirstPaymentAndLink = async (firstPaymentId: string) => {
    if (convertingPaymentId) return;
    setConvertingPaymentId(firstPaymentId);
    try {
      const res = await convertPaymentToDraftDealAction(firstPaymentId);
      if (res.success && res.data?.dealId) {
        const dealOption: PaymentDealOption = res.data.deal || {
          id: res.data.dealId,
          dealNumber: res.data.dealNumber || null,
          title: `${selectedClient?.name || "Client"} - Engagement Deal`,
          clientId: selectedClient?.id || null,
          companyName: selectedClient?.companyName || selectedClient?.name || null,
          totalValue: 0,
          amountReceived: 0,
          amountPending: 0,
        };
        setLiveMatchedDeals((prev) => [dealOption, ...prev.filter((d) => d.id !== dealOption.id)]);
        setUnconvertedFirstPayments((prev) => prev.filter((p) => p.id !== firstPaymentId));
        onDealCreated?.(dealOption);
        setValue("dealId", dealOption.id);
        setIsCreateDealModalOpen(false);
        toast.success(
          `Converted to Deal ${dealOption.dealNumber || ""} and linked cleanly!`
        );
      } else {
        toast.error(res.error || "Could not convert First Payment to Deal.");
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to convert First Payment.");
    } finally {
      setConvertingPaymentId(null);
    }
  };

  const handleValidatedSubmit = async (data: PaymentRecordFormData) => {
    if (data.paymentType === PaymentType.REMAINING_PAYMENT && !data.dealId?.trim()) {
      toast.error(
        "Please select a Linked Client Deal or click '+ Create Deal / Convert First Payment' first."
      );
      return;
    }
    await onSubmit(data);
  };

  // Quick Client Creation handler
  const handleQuickClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!quickClientName.trim() || !quickClientPhone.trim()) {
      toast.error("Please provide client name and phone number.");
      return;
    }

    setIsCreatingQuickClient(true);
    try {
      const res = await createQuickClientAction({
        name: quickClientName.trim(),
        phone: quickClientPhone.trim(),
        email: quickClientEmail.trim() || undefined,
      });

      if (res.success && res.data) {
        toast.success(
          res.data.alreadyExisted
            ? `Existing client selected: ${res.data.name} (${res.data.phone})`
            : `Client ${res.data.name} created successfully!`
        );
        onClientCreated?.({
          id: res.data.id,
          name: res.data.name,
          phone: res.data.phone,
          email: res.data.email,
          companyId: res.data.companyId ?? null,
          companyName: res.data.companyName ?? null,
        });

        // Set as selected client
        setValue("clientId", res.data.id);
        setValue("clientName", res.data.name);
        setValue("clientPhone", res.data.phone);
        setValue("clientEmail", res.data.email || "");
        setValue("dealId", "");

        setIsQuickClientOpen(false);
        setQuickClientName("");
        setQuickClientPhone("");
        setQuickClientEmail("");
      } else {
        toast.error(res.error || "Failed to create client.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setIsCreatingQuickClient(false);
    }
  };

  // Upload screenshot(s) to Cloudflare R2
  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploadingScreenshot(true);
    try {
      const results = await Promise.all(
        Array.from(files).map(async (file) => {
          const formData = new FormData();
          formData.append("file", file);
          formData.append("folder", "payments");

          const res = await fetch("/api/upload", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (res.ok && data.success && data.url) {
            return {
              url: data.url as string,
              key: (data.key as string | undefined) ?? undefined,
              name: file.name,
            };
          }
          return null;
        })
      );

      const newUploads = results.filter(
        (item): item is NonNullable<typeof item> => item !== null
      );

      if (newUploads.length > 0) {
        setUploadedScreenshots((prev) => {
          const existingUrls = new Set(prev.map((s) => s.url));
          const merged = [
            ...prev,
            ...newUploads.filter((u) => !existingUrls.has(u.url)),
          ];
          setValue("screenshotUrls", merged.map((s) => s.url));
          setValue("screenshotUrl", merged[0]?.url || "");
          setValue("screenshotKey", merged[0]?.key || "");
          return merged;
        });
        toast.success(`${newUploads.length} payment screenshot(s) uploaded!`);
      } else {
        toast.error("Upload failed.");
      }
    } catch {
      toast.error("Network error during file upload.");
    } finally {
      setIsUploadingScreenshot(false);
      e.target.value = "";
    }
  };

  const handleRemoveScreenshot = (index: number) => {
    const updated = uploadedScreenshots.filter((_, i) => i !== index);
    setUploadedScreenshots(updated);
    setValue("screenshotUrls", updated.map((s) => s.url));
    setValue("screenshotUrl", updated[0]?.url || "");
    setValue("screenshotKey", updated[0]?.key || "");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-2xl rounded-2xl p-6">
        <DialogHeader className="border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#ACCAD5]/30 to-[#F0944D]/20 flex items-center justify-center text-slate-800">
              <IndianRupee className="h-5 w-5 text-[#F0944D]" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-900">
                Log Customer Payment Record
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Record advance or installment collections for BSPL/BSAPL bank accounts. Verification will be handled by the Accounts department.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit(handleValidatedSubmit as any)} className="space-y-5 pt-3">
          {/* SECTION 1: CLIENT SELECTION & QUICK CREATION */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-[#F0944D]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Client Information *
                </h4>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsQuickClientOpen(true)}
                className="h-7 text-[11px] gap-1 text-[#F0944D] border-[#F0944D]/30 hover:bg-[#F0944D]/10"
              >
                <Plus className="h-3 w-3" />
                New Client On Spot
              </Button>
            </div>

            {/* Client Search / Select */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  placeholder="Filter client list by name, phone, or email..."
                  value={clientSearchTerm}
                  onChange={(e) => setClientSearchTerm(e.target.value)}
                  className="pl-8 text-xs h-8 bg-white"
                />
              </div>

              <select
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
                value={selectedClientId}
                onChange={(e) => handleSelectClient(e.target.value)}
              >
                <option value="" disabled>
                  Select client ({filteredClients.length} matches)...
                </option>
                {filteredClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.phone} {c.companyName ? `(${c.companyName})` : ""}
                  </option>
                ))}
              </select>
              {errors.clientId && (
                <p className="text-[10px] text-rose-500">{errors.clientId.message}</p>
              )}
            </div>

            {/* Display Selected Client Details Summary */}
            {selectedClientId && (
              <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200/60 text-xs text-emerald-900 flex items-center justify-between">
                <div>
                  <span className="font-semibold">{watch("clientName")}</span>
                  <span className="text-emerald-700 text-[11px] ml-2">({watch("clientPhone")})</span>
                  {watch("clientEmail") && (
                    <span className="text-emerald-600 text-[11px] ml-2">| {watch("clientEmail")}</span>
                  )}
                </div>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
            )}
          </div>

          {/* SECTION 2: PAYMENT TYPE & DEAL LINKAGE */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-semibold text-slate-700">Payment Stage *</Label>
              <select
                {...register("paymentType")}
                className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
              >
                <option value={PaymentType.FIRST_PAYMENT}>First Payment (Advance Booking)</option>
                <option value={PaymentType.REMAINING_PAYMENT}>Remaining Payment (Installment)</option>
              </select>
              <p className="text-[10px] text-slate-400 mt-1">
                {selectedPaymentType === PaymentType.FIRST_PAYMENT
                  ? "First payments can be converted to an active Deal with 1 click."
                  : "Remaining payments must be linked to an active client deal."}
              </p>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Bank Entity Account *</Label>
              <select
                {...register("bankType")}
                className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
              >
                <option value={SalaryEntity.BSPL}>BSPL</option>
                <option value={SalaryEntity.BSAPL}>BSAPL</option>
              </select>
              <p className="text-[10px] text-slate-400 mt-1">
                Accounts department will verify the bank statement against this entity.
              </p>
            </div>
          </div>

          {/* If Remaining Payment, select existing Deal */}
          {selectedPaymentType === PaymentType.REMAINING_PAYMENT && (
            <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50/50 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-semibold text-sky-900">
                  Linked Client Deal (Required for Remaining Payment) *
                </Label>
                {selectedClientId && (
                  <button
                    type="button"
                    onClick={handleOpenCreateDealFallback}
                    className="text-[11px] font-semibold text-[#C66318] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Create / Link Deal
                  </button>
                )}
              </div>

              {!selectedClientId ? (
                <p className="text-xs text-slate-600">
                  Please select a client above first to view matching Client Deals.
                </p>
              ) : isLoadingClientDeals && clientDeals.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-sky-700 py-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Searching deals matching client, phone, email, and company...</span>
                </div>
              ) : clientDeals.length > 0 ? (
                <div className="space-y-1.5">
                  <select
                    {...register("dealId")}
                    value={selectedDealId || ""}
                    onChange={(e) => setValue("dealId", e.target.value)}
                    className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-sky-300"
                  >
                    <option value="" disabled>
                      Select client deal to credit...
                    </option>
                    {clientDeals.map((d) => (
                      <option key={d.id} value={d.id}>
                        {formatLinkedDealOptionLabel(d)}
                      </option>
                    ))}
                  </select>
                  {isLoadingClientDeals && (
                    <p className="text-[10px] text-sky-600 flex items-center gap-1">
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      Syncing full PostgreSQL deal registry...
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-amber-300/80 bg-amber-50/90 p-3 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-900">
                        No existing deals found for this client.
                      </p>
                      <p className="text-[11px] text-amber-800/90">
                        Create a Deal on the spot, convert an existing First Payment, or switch this entry to First Payment (Advance) without losing any entered details.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleOpenCreateDealFallback}
                      className="h-7 text-[11px] font-semibold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 hover:opacity-95 gap-1 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      Create Deal / Convert First Payment
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setValue("paymentType", PaymentType.FIRST_PAYMENT);
                        setValue("dealId", "");
                        toast.info("Switched to First Payment (Advance). All entered payment details kept intact.");
                      }}
                      className="h-7 text-[11px] font-medium border-amber-300 bg-white text-amber-900 hover:bg-amber-100/60 cursor-pointer"
                    >
                      Switch to First Payment (Advance)
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: AMOUNT, DATE & TRANSACTION */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs font-semibold text-slate-700">Received Amount (₹) *</Label>
              <Input
                type="number"
                step="any"
                {...register("amount", { valueAsNumber: true })}
                className="mt-1 text-sm font-bold text-slate-900 h-9"
                placeholder="10000"
              />
              {errors.amount && (
                <p className="text-[10px] text-rose-500 mt-1">{errors.amount.message}</p>
              )}
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Payment Date *</Label>
              <Input
                type="date"
                {...register("paymentDate")}
                className="mt-1 text-xs h-9"
              />
              {errors.paymentDate && (
                <p className="text-[10px] text-rose-500 mt-1">{errors.paymentDate.message}</p>
              )}
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Payment Mode</Label>
              <select
                {...register("paymentMode")}
                className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
              >
                <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS/IMPS)</option>
                <option value="UPI">UPI / QR Code</option>
                <option value="CHEQUE">Bank Cheque</option>
                <option value="CASH">Cash Deposit</option>
                <option value="PAYMENT_GATEWAY">Online Gateway / Card</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <Label className="text-xs font-semibold text-slate-700">
                Transaction Reference / UTR Number
              </Label>
              <Input
                {...register("transactionRef")}
                placeholder="e.g. UTR # 428919283719 or Cheque # 001928"
                className="mt-1 text-xs h-9"
              />
            </div>
          </div>

          {/* SECTION 4: PAYMENT SCREENSHOTS (CLOUDFLARE R2 UPLOAD & MULTI-RECEIPT SUPPORT) */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-slate-700">
                Payment Proof(s) / Screenshots (Cloudflare R2)
              </Label>
              {uploadedScreenshots.length > 0 && (
                <span className="text-[11px] font-semibold text-[#F0944D]">
                  {uploadedScreenshots.length} receipt{uploadedScreenshots.length > 1 ? "s" : ""} attached
                </span>
              )}
            </div>

            <div>
              <input
                type="file"
                multiple
                accept="image/*,application/pdf"
                onChange={handleScreenshotUpload}
                disabled={isUploadingScreenshot}
                className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-gradient-to-r file:from-[#ACCAD5]/20 file:to-[#F0944D]/20 file:text-slate-800 hover:file:opacity-90 cursor-pointer"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Upload one or multiple bank transaction receipts or UPI screenshots. AI Auditor will reconcile total against entered amount.
              </p>
            </div>

            {isUploadingScreenshot && (
              <div className="flex items-center gap-2 text-xs text-[#F0944D] bg-[#F0944D]/10 p-2.5 rounded-lg border border-[#F0944D]/20">
                <Loader2 className="h-4 w-4 animate-spin text-[#F0944D]" />
                <span>Uploading receipt(s) to R2 secure storage...</span>
              </div>
            )}

            {uploadedScreenshots.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
                {uploadedScreenshots.map((item, idx) => (
                  <div
                    key={idx}
                    className="relative group rounded-xl border border-slate-200 bg-white p-2 flex items-center gap-2 shadow-2xs hover:shadow-xs transition-shadow"
                  >
                    <div
                      className="h-10 w-10 rounded-lg bg-slate-100 overflow-hidden shrink-0 cursor-pointer flex items-center justify-center border border-slate-100"
                      onClick={() =>
                        openDocumentPreview(
                          item.url,
                          item.name || `Payment Proof #${idx + 1}`,
                          item.url.endsWith(".pdf") ? "pdf" : "image"
                        )
                      }
                      title="Click to preview"
                    >
                      {item.url.endsWith(".pdf") ? (
                        <FileText className="h-5 w-5 text-red-500" />
                      ) : (
                        <img
                          src={item.url}
                          alt={`Receipt ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 pr-5">
                      <p className="text-[11px] font-medium text-slate-800 truncate" title={item.name}>
                        {item.name || `Receipt #${idx + 1}`}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          openDocumentPreview(
                            item.url,
                            item.name || `Payment Proof #${idx + 1}`,
                            item.url.endsWith(".pdf") ? "pdf" : "image"
                          )
                        }
                        className="text-[10px] text-[#F0944D] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="h-2.5 w-2.5" />
                        Preview
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveScreenshot(idx)}
                      className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer"
                      title="Remove receipt"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Remarks */}
          <div>
            <Label className="text-xs font-semibold text-slate-700">Remarks / Staff Notes</Label>
            <Textarea
              {...register("remarks")}
              rows={2}
              placeholder="e.g. Received via Kotak netbanking for company registration advance."
              className="mt-1 text-xs"
            />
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
              disabled={isSubmitting || isUploadingScreenshot}
              className="text-xs bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 font-semibold shadow-xs hover:opacity-95"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  Saving Receipt...
                </>
              ) : (
                "Save Payment Record"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>

      {/* INLINE POPUP MODAL: CREATE CLIENT ON THE SPOT */}
      {isQuickClientOpen && (
        <Dialog open={isQuickClientOpen} onOpenChange={setIsQuickClientOpen}>
          <DialogContent className="max-w-md bg-white border border-slate-200 shadow-2xl rounded-2xl p-5">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-slate-900">
                Quick Create Client On The Spot
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Quickly add this contact to the CRM registry to attach their first payment.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleQuickClientSubmit} className="space-y-3 pt-2">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Client Name *</Label>
                <Input
                  required
                  placeholder="e.g. Ramesh Patel"
                  value={quickClientName}
                  onChange={(e) => setQuickClientName(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700">Phone Number *</Label>
                <Input
                  required
                  placeholder="e.g. 9825012345"
                  value={quickClientPhone}
                  onChange={(e) => setQuickClientPhone(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700">Email Address</Label>
                <Input
                  type="email"
                  placeholder="e.g. ramesh@example.com"
                  value={quickClientEmail}
                  onChange={(e) => setQuickClientEmail(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsQuickClientOpen(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isCreatingQuickClient}
                  className="text-xs bg-[#F0944D] text-white hover:bg-[#F0944D]/90"
                >
                  {isCreatingQuickClient ? (
                    <Loader2 className="h-3 w-3 animate-spin mr-1" />
                  ) : (
                    "Save & Select Client"
                  )}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* INLINE POPUP MODAL: CREATE DEAL OR CONVERT FIRST PAYMENT ON THE SPOT */}
      {isCreateDealModalOpen && selectedClient && (
        <Dialog open={isCreateDealModalOpen} onOpenChange={setIsCreateDealModalOpen}>
          <DialogContent className="max-w-lg bg-white border border-slate-200 shadow-2xl rounded-2xl p-5">
            <DialogHeader className="border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-[#ACCAD5]/30 to-[#F0944D]/25 flex items-center justify-center text-slate-800">
                  <Briefcase className="h-4 w-4 text-[#C66318]" />
                </div>
                <div>
                  <DialogTitle className="text-sm font-bold text-slate-900">
                    Create Deal or Convert First Payment
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    For {selectedClient.name} ({selectedClient.phone}). All entered payment details remain preserved.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4 pt-2 max-h-[75vh] overflow-y-auto">
              {unconvertedFirstPayments.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    Existing Unconverted First Payment Receipts
                  </div>
                  <div className="space-y-1.5">
                    {unconvertedFirstPayments.map((fp) => {
                      const isVerified = fp.status === PaymentVerificationStatus.VERIFIED;
                      return (
                        <div
                          key={fp.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-2.5 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-800">
                              {fp.receiptNumber} — ₹{fp.amount.toLocaleString("en-IN")} ({fp.bankType})
                            </p>
                            <p className="text-[10px] text-slate-500">
                              Date: {fp.paymentDate} •{" "}
                              {isVerified ? "Accounts Verified" : "Pending Accounts Verification"}
                            </p>
                          </div>
                          {isVerified ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={Boolean(convertingPaymentId)}
                              onClick={() => handleConvertFirstPaymentAndLink(fp.id)}
                              className="h-7 text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white"
                            >
                              {convertingPaymentId === fp.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                "Convert & Link"
                              )}
                            </Button>
                          ) : (
                            <span className="text-[10px] font-medium text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
                              Verify first
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <form onSubmit={handleQuickDealCreateSubmit} className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Quick Create New Deal & Link
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">Deal Title *</Label>
                  <Input
                    required
                    value={quickDealTitle}
                    onChange={(e) => setQuickDealTitle(e.target.value)}
                    placeholder="e.g. Company Registration - Engagement Deal"
                    className="mt-1 text-xs h-9"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Company / Entity Name *</Label>
                    <Input
                      required
                      value={quickDealCompanyName}
                      onChange={(e) => setQuickDealCompanyName(e.target.value)}
                      placeholder="Client company name"
                      className="mt-1 text-xs h-9"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Total Deal Value (₹) *</Label>
                    <Input
                      type="number"
                      step="any"
                      min={1}
                      required
                      value={quickDealTotalValue}
                      onChange={(e) => setQuickDealTotalValue(e.target.value)}
                      placeholder="10000"
                      className="mt-1 text-xs h-9 font-semibold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Primary Service (Optional)</Label>
                    <Input
                      value={quickDealServiceName}
                      onChange={(e) => setQuickDealServiceName(e.target.value)}
                      placeholder="e.g. GST / Incorporation"
                      className="mt-1 text-xs h-9"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Booking Date</Label>
                    <Input
                      type="date"
                      value={quickDealBookingDate}
                      onChange={(e) => setQuickDealBookingDate(e.target.value)}
                      className="mt-1 text-xs h-9"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsCreateDealModalOpen(false)}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isCreatingQuickDeal}
                    className="text-xs font-semibold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 hover:opacity-95"
                  >
                    {isCreatingQuickDeal ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        Creating Deal...
                      </>
                    ) : (
                      "Create Deal & Link"
                    )}
                  </Button>
                </div>
              </form>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}

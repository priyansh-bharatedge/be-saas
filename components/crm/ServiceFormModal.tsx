"use client";

import { useEffect } from "react";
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
import { Layers, Loader2, Calculator } from "lucide-react";
import { serviceSchema, ServiceFormData } from "@/lib/validations/crm";
import { SerializedService } from "@/lib/actions/crm";

interface ServiceFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service?: SerializedService | null;
  onSubmit: (data: ServiceFormData) => Promise<void>;
  isSubmitting?: boolean;
}

export default function ServiceFormModal({
  open,
  onOpenChange,
  service,
  onSubmit,
  isSubmitting = false,
}: ServiceFormModalProps) {
  const isEditing = Boolean(service);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ServiceFormData>({
    resolver: zodResolver(serviceSchema) as any,
    defaultValues: {
      name: "",
      code: "",
      remarks: "",
      description: "",
      minimumPrice: "" as unknown as number,
      govtFee: 0,
      profFee: 0,
      outsourceCost: 0,
      outsourcePrice: 0,
      sacCode: "",
      defaultGstRate: 18,
      isActive: true,
    },
  });

  const watchedGovtFee = watch("govtFee");
  const watchedProfFee = watch("profFee");

  const currentGovtFee = Number(watchedGovtFee) || 0;
  const currentProfFee = Number(watchedProfFee) || 0;
  const computedOutsourceCost = currentGovtFee + currentProfFee;

  useEffect(() => {
    setValue("outsourceCost", computedOutsourceCost);
    setValue("outsourcePrice", computedOutsourceCost);
  }, [computedOutsourceCost, setValue]);

  useEffect(() => {
    if (service) {
      const gFee = Number(service.govtFee ?? 0);
      const pFee = Number(service.profFee ?? 0);
      const oCost = Number(service.outsourceCost ?? service.outsourcePrice ?? (gFee + pFee));
      reset({
        name: service.name,
        code: service.code || "",
        remarks: service.remarks || "",
        description: service.description || "",
        minimumPrice: Number(service.minimumPrice),
        govtFee: gFee,
        profFee: pFee,
        outsourceCost: oCost,
        outsourcePrice: oCost,
        sacCode: service.sacCode || "",
        defaultGstRate: service.defaultGstRate ?? 18,
        isActive: service.isActive !== false,
      });
    } else {
      reset({
        name: "",
        code: "",
        remarks: "",
        description: "",
        minimumPrice: "" as unknown as number,
        govtFee: 0,
        profFee: 0,
        outsourceCost: 0,
        outsourcePrice: 0,
        sacCode: "",
        defaultGstRate: 18,
        isActive: true,
      });
    }
  }, [service, reset, open]);

  const handleFormSubmit = async (data: ServiceFormData) => {
    const gFee = Number(data.govtFee) || 0;
    const pFee = Number(data.profFee) || 0;
    const minPrice = Number.isFinite(Number(data.minimumPrice)) ? Math.max(0, Number(data.minimumPrice)) : 0;
    const autoCost = gFee + pFee;
    await onSubmit({
      ...data,
      minimumPrice: minPrice,
      govtFee: gFee,
      profFee: pFee,
      outsourceCost: autoCost,
      outsourcePrice: autoCost,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-hidden flex flex-col rounded-[28px] bg-white/95 backdrop-blur-2xl border border-white/80 p-6 sm:p-7 shadow-2xl">
        <DialogHeader className="shrink-0 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-amber-50 text-[#F0944D] flex items-center justify-center font-bold text-sm shadow-xs border border-amber-200">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900">
                {isEditing ? `Edit Service: ${service?.name}` : "Create New Enterprise Service"}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                Standardized pricing sheet fields: Particular, Min Price, Govt & Prof Fees, live auto-calculated Outsource Cost.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(handleFormSubmit)}
          className="flex-1 overflow-y-auto space-y-4 py-4 pr-1"
        >
          {/* Particular & Service Code */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Particular <span className="text-rose-500">*</span>
              </Label>
              <Input
                {...register("name")}
                placeholder="e.g. Private Limited / Section 8 Incorporation (Ultimate Plan)"
                className="h-9 text-xs rounded-xl"
              />
              {errors.name && (
                <p className="text-[11px] text-rose-500">{errors.name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Service Code</Label>
              <Input
                {...register("code")}
                placeholder="e.g. CORP-INC-01"
                className="h-9 text-xs rounded-xl font-mono"
              />
              {errors.code && (
                <p className="text-[11px] text-rose-500">{errors.code.message}</p>
              )}
            </div>
          </div>

          {/* Remarks (e.g. All State, MP, Rajasthan, Kerala, Punjab / Karnataka) */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">
              Remarks / State Variant
            </Label>
            <Input
              {...register("remarks")}
              placeholder="e.g. All State, MP, Rajasthan, Kerala, Punjab / Karnataka"
              className="h-9 text-xs rounded-xl"
            />
            {errors.remarks && (
              <p className="text-[11px] text-rose-500">{errors.remarks.message}</p>
            )}
            <p className="text-[10px] text-slate-400">
              Allows creating multiple price variants for the same Particular across different states or plans.
            </p>
          </div>

          {/* Fee Breakdown: Govt Fee, Prof Fee, Auto-Calculated Outsource Cost */}
          <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Calculator className="h-3.5 w-3.5 text-amber-600" />
                Cost & Outsource Breakdown
              </span>
              <span className="text-[10px] font-medium text-amber-700 bg-amber-100/70 border border-amber-200 px-2 py-0.5 rounded-full">
                Auto-calculated: Govt Fee + Prof Fee
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-700">Govt Fee (₹)</Label>
                <Input
                  type="number"
                  step="any"
                  {...register("govtFee", { valueAsNumber: true })}
                  placeholder="0"
                  className="h-9 text-xs rounded-xl bg-white font-medium"
                />
                {errors.govtFee && (
                  <p className="text-[11px] text-rose-500">{errors.govtFee.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-700">Prof Fee (₹)</Label>
                <Input
                  type="number"
                  step="any"
                  {...register("profFee", { valueAsNumber: true })}
                  placeholder="0"
                  className="h-9 text-xs rounded-xl bg-white font-medium"
                />
                {errors.profFee && (
                  <p className="text-[11px] text-rose-500">{errors.profFee.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-700">Outsource Cost (₹)</Label>
                <div className="h-9 px-3 rounded-xl border border-amber-200 bg-amber-50/50 flex items-center justify-between font-mono font-bold text-xs text-amber-900 shadow-xs">
                  <span>₹{computedOutsourceCost.toLocaleString("en-IN")}</span>
                  <span className="text-[9px] uppercase tracking-wide text-amber-600 font-sans font-semibold">Total</span>
                </div>
                <input type="hidden" {...register("outsourceCost", { valueAsNumber: true })} />
                <input type="hidden" {...register("outsourcePrice", { valueAsNumber: true })} />
              </div>
            </div>
          </div>

          {/* Pricing & Tax: Min Floor Price, SAC Code, GST Rate */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Min Price (₹)</Label>
              <Input
                type="number"
                step="any"
                placeholder="0"
                {...register("minimumPrice", { valueAsNumber: true })}
                className="h-9 text-xs rounded-xl font-medium"
              />
              {errors.minimumPrice && (
                <p className="text-[11px] text-rose-500">{errors.minimumPrice.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">SAC Code</Label>
              <Input
                {...register("sacCode")}
                placeholder="e.g. 998311"
                className="h-9 text-xs rounded-xl font-mono"
              />
              {errors.sacCode && (
                <p className="text-[11px] text-rose-500">{errors.sacCode.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Default GST (%)</Label>
              <Input
                type="number"
                step="any"
                {...register("defaultGstRate", { valueAsNumber: true })}
                className="h-9 text-xs rounded-xl font-medium"
              />
              {errors.defaultGstRate && (
                <p className="text-[11px] text-rose-500">{errors.defaultGstRate.message}</p>
              )}
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Deliverables & Scope</Label>
            <Textarea
              {...register("description")}
              placeholder="Outline deliverables, timelines, statutory inclusions, or client requirements..."
              rows={2}
              className="text-xs rounded-xl resize-none"
            />
            {errors.description && (
              <p className="text-[11px] text-rose-500">{errors.description.message}</p>
            )}
          </div>

          {/* Active Status */}
          <div className="pt-1 flex items-center gap-2.5">
            <input
              type="checkbox"
              id="serviceIsActive"
              {...register("isActive")}
              className="h-4 w-4 rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
            />
            <label htmlFor="serviceIsActive" className="text-xs font-medium text-slate-700 cursor-pointer">
              Service is active and available in Quotations and Deals pipelines
            </label>
          </div>

          {/* Modal Footer */}
          <div className="shrink-0 pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="rounded-full text-xs px-4"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="rounded-full text-xs font-semibold px-5 text-white bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] hover:opacity-95 shadow-xs cursor-pointer gap-2"
            >
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isSubmitting ? "Saving..." : isEditing ? "Update Service" : "Create Service"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

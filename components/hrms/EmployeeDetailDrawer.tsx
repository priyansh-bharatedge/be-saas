"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  User,
  Mail,
  Phone,
  MapPin,
  Briefcase,
  Building2,
  Calendar,
  CreditCard,
  FileText,
  ShieldCheck,
  Award,
  Globe,
  HeartPulse,
  ExternalLink,
  Eye,
  EyeOff,
  Copy,
  KeyRound,
  Download,
  FileCheck,
  Sliders,
} from "lucide-react";
import AdjustLeaveBalanceModal from "./AdjustLeaveBalanceModal";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";
import { toast } from "sonner";

interface EmployeeDetailDrawerProps {
  employee: any | null;
  isOpen: boolean;
  onClose: () => void;
  isSuperAdmin?: boolean;
  canEditHrFields?: boolean;
}

export function EmployeeDetailDrawer({
  employee,
  isOpen,
  onClose,
  isSuperAdmin = false,
  canEditHrFields = false,
}: EmployeeDetailDrawerProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [isAdjustLeaveOpen, setIsAdjustLeaveOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [locationRequired, setLocationRequired] = useState<boolean>(true);
  const [geoSettingSource, setGeoSettingSource] = useState<string>("DEFAULT");
  const [loadingGeoSetting, setLoadingGeoSetting] = useState<boolean>(false);
  const [savingGeoSetting, setSavingGeoSetting] = useState<boolean>(false);

  const canManageLocationControl =
    (isSuperAdmin || canEditHrFields) && employee?.systemRole !== "SUPER_ADMIN";

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen || !employee?.id || !canManageLocationControl) return;
    let active = true;
    setLoadingGeoSetting(true);
    fetch(`/api/hrms/employees/${employee.id}/geo-bypass`, { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json?.success && typeof json.locationVerificationRequired === "boolean") {
          setLocationRequired(json.locationVerificationRequired);
          setGeoSettingSource(json.source || "DEFAULT");
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingGeoSetting(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, employee?.id, canManageLocationControl]);

  const handleToggleLocationRequirement = async () => {
    if (!employee?.id || savingGeoSetting) return;
    const nextRequired = !locationRequired;
    setSavingGeoSetting(true);
    try {
      const res = await fetch(`/api/hrms/employees/${employee.id}/geo-bypass`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationVerificationRequired: nextRequired }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        toast.error(json?.error || "Failed to update location verification setting.");
        return;
      }
      setLocationRequired(Boolean(json.locationVerificationRequired));
      setGeoSettingSource(json.source || "USER_OVERRIDE");
      toast.success(
        nextRequired
          ? "Location Verification (GPS / Office IP) re-enabled for this employee."
          : "Location Exemption enabled — employee can punch without branch GPS / Office IP."
      );
    } catch {
      toast.error("Failed to update location verification setting.");
    } finally {
      setSavingGeoSetting(false);
    }
  };

  if (!mounted || !employee) return null;

  const handleCopyPassword = (pwd: string) => {
    navigator.clipboard.writeText(pwd);
    toast.success("Password copied to clipboard");
  };

  const formatDate = (dateVal: string | Date | null | undefined) => {
    if (!dateVal) return "N/A";
    return new Date(dateVal).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-[10000]"
          />

          {/* Drawer Card */}
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="fixed top-0 right-0 h-full w-full max-w-2xl bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200/80 dark:border-slate-800 z-[10000] overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="shrink-0 bg-white dark:bg-slate-900 px-6 py-5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center font-bold text-base shadow-sm">
                  {employee.firstName?.charAt(0)}
                  {employee.lastName?.charAt(0)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">
                      {employee.firstName} {employee.middleName ? `${employee.middleName} ` : ""}{employee.lastName}
                    </h2>
                    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      {employee.employeeId}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium">
                    {employee.designation} • {employee.department}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsAdjustLeaveOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#C66318] border border-orange-200/80 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Adjust employee leave balance with audit log"
                >
                  <Sliders className="h-3.5 w-3.5 text-[#F0944D]" />
                  <span>Adjust Leaves</span>
                </button>
                <button
                  onClick={onClose}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Content Body */}
            <div className="px-6 py-5 space-y-6 flex-1 min-h-0 overflow-y-auto text-xs">
              {/* Status Banner */}
              <div className="flex items-center justify-between p-4 rounded-2xl bg-[#FCFAF7] border border-slate-200/80">
                <div className="flex items-center gap-3">
                  <span className="h-3 w-3 rounded-full bg-emerald-500 animate-pulse" />
                  <div>
                    <p className="font-semibold text-slate-900">Employment Status: {employee.status || "ACTIVE"}</p>
                    <p className="text-slate-500 text-[11px]">Joined on {formatDate(employee.dateOfJoining)}</p>
                  </div>
                </div>
                <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {employee.systemRole?.replace("_", " ")}
                </span>
              </div>

              {/* HR / Super Admin Attendance Location Control Card */}
              {canManageLocationControl && (
                <div className="rounded-2xl border border-slate-200/80 p-4 bg-white/85 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <MapPin className="h-4 w-4 text-[#588594] shrink-0" />
                      <h3 className="font-bold text-slate-900 text-xs">
                        Location Verification Required (GPS / Office IP)
                      </h3>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          locationRequired
                            ? "bg-slate-100 text-slate-700 border-slate-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}
                      >
                        {locationRequired ? "Enforced (100m GPS / IP)" : "Exempt (Bypass Active)"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Turn OFF to allow {employee.firstName} to clock in/out without branch GPS or office Wi-Fi/IP verification (syncs with Permissions Manager • {geoSettingSource}).
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={locationRequired}
                    disabled={loadingGeoSetting || savingGeoSetting}
                    onClick={handleToggleLocationRequirement}
                    className={`relative inline-flex h-7 w-14 shrink-0 cursor-pointer items-center rounded-full border transition-colors px-1 disabled:opacity-50 ${
                      locationRequired
                        ? "bg-slate-900 border-slate-900"
                        : "bg-emerald-600 border-emerald-600"
                    }`}
                    title={
                      locationRequired
                        ? "Click to disable GPS/IP requirement (Enable Location Exemption)"
                        : "Click to enforce GPS/IP requirement"
                    }
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                        locationRequired ? "translate-x-7" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* Super Admin-Only Security & Credentials Card */}
              {isSuperAdmin && (
                <div className="rounded-2xl border border-amber-200/80 p-5 bg-gradient-to-br from-amber-50/50 to-orange-50/30 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-[#F0944D]" /> Login & Security Credentials
                    </h3>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                      SUPER ADMIN ONLY
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-white/90 border border-amber-200/60 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-0.5">
                        Enterprise Password
                      </span>
                      {employee.isPasswordSet && employee.visiblePassword ? (
                        <span className="font-mono text-sm font-semibold text-slate-900 select-all">
                          {showPassword ? employee.visiblePassword : "••••••••••••"}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            Not Set Yet
                          </span>
                          <span className="text-[11px] text-slate-500">
                            (Staff member must complete first-time OTP verification)
                          </span>
                        </div>
                      )}
                    </div>

                    {employee.isPasswordSet && employee.visiblePassword && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors flex items-center gap-1 cursor-pointer"
                          title={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              <span>Hide</span>
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              <span>Reveal</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyPassword(employee.visiblePassword)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#F0944D]/10 hover:bg-[#F0944D]/20 text-[#C66318] text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer border border-[#F0944D]/20"
                          title="Copy password"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Encrypted with AES-256-GCM in PostgreSQL. Strictly invisible to HODs, HR, and all non-Super Admin roles.
                  </p>
                </div>
              )}

              {/* Section 1: Contact & Personal Info */}
              <div className="rounded-2xl border border-slate-200/80 p-5 bg-white/70 shadow-2xs space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <User className="h-4 w-4 text-[#F0944D]" /> Personal Information
                </h3>
                <div className="grid grid-cols-2 gap-3 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Personal Email</span>
                    <span className="text-slate-800 font-medium break-all">{employee.personalEmail || "N/A"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Work Email</span>
                    <span className="text-slate-800 font-medium break-all">{employee.workEmail || "N/A"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Phone</span>
                    <span className="text-slate-800 font-medium">{employee.contactNumber || "N/A"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Date of Birth</span>
                    <span className="text-slate-800 font-medium">{formatDate(employee.dateOfBirth)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Gender & Marital Status</span>
                    <span className="text-slate-800 font-medium">{employee.gender} • {employee.maritalStatus}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Nationality</span>
                    <span className="text-slate-800 font-medium">{employee.nationality || "Indian"}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Current Address</span>
                    <span className="text-slate-800 font-medium">{employee.currentAddress || "N/A"}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Permanent Address</span>
                    <span className="text-slate-800 font-medium">{employee.permanentAddress || "N/A"}</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Education & Skills */}
              <div className="rounded-2xl border border-slate-200/80 p-5 bg-white/70 shadow-2xs space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <Award className="h-4 w-4 text-[#ACCAD5]" /> Education & Spoken Languages
                </h3>
                <div className="space-y-2 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Highest Qualification</span>
                    <span className="text-slate-800 font-medium">{employee.educationQualification || "N/A"}</span>
                  </div>
                  {employee.professionalCertifications && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">Certifications</span>
                      <span className="text-slate-800 font-medium">{employee.professionalCertifications}</span>
                    </div>
                  )}
                  {employee.keySkills && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">Key Skills</span>
                      <span className="text-slate-800 font-medium">{employee.keySkills}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-1">Languages Known</span>
                    <div className="flex gap-1.5 flex-wrap">
                      {employee.languagesKnown?.map((lang: string) => (
                        <span key={lang} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px]">
                          {lang}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 3: Hierarchy & Department */}
              <div className="rounded-2xl border border-slate-200/80 p-5 bg-white/70 shadow-2xs space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#C66318]" /> Department & Access Hierarchy
                </h3>
                <div className="grid grid-cols-2 gap-3 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Branch</span>
                    <span className="text-slate-800 font-medium">{employee.branch || "Headquarters"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Employment Type</span>
                    <span className="text-slate-800 font-medium">{employee.employmentType || "Full-Time"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Total Experience</span>
                    <span className="text-slate-800 font-medium">{employee.totalExperience || "N/A"}</span>
                  </div>
                  {employee.monthlyTarget && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">Monthly Target</span>
                      <span className="text-slate-800 font-medium">₹{Number(employee.monthlyTarget).toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  {employee.teamLeader && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">Team Leader</span>
                      <span className="text-slate-800 font-medium">{employee.teamLeader.firstName} {employee.teamLeader.lastName} ({employee.teamLeader.employeeId})</span>
                    </div>
                  )}
                  {employee.reportingManager && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">Reporting Manager</span>
                      <span className="text-slate-800 font-medium">{employee.reportingManager.firstName} {employee.reportingManager.lastName} ({employee.reportingManager.employeeId})</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Section 4: Emergency Contacts */}
              <div className="rounded-2xl border border-slate-200/80 p-5 bg-white/70 shadow-2xs space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <HeartPulse className="h-4 w-4 text-rose-500" /> Emergency Contact
                </h3>
                <div className="grid grid-cols-2 gap-3 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Contact Name</span>
                    <span className="text-slate-800 font-medium">{employee.emergencyFirstName} {employee.emergencyLastName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Relationship</span>
                    <span className="text-slate-800 font-medium">{employee.emergencyRelationship}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Emergency Number</span>
                    <span className="text-slate-800 font-medium">{employee.emergencyNumber}</span>
                  </div>
                </div>
              </div>

              {/* Section 5: Bank & Statutory */}
              <div className="rounded-2xl border border-slate-200/80 p-5 bg-white/70 shadow-2xs space-y-3">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-emerald-600" /> Bank & Statutory Details
                </h3>
                <div className="grid grid-cols-2 gap-3 text-slate-600">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Salary Entity</span>
                    <span className="text-slate-800 font-semibold">{employee.salaryEntity}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">PF Applicable</span>
                    <span className="text-slate-800 font-medium">{employee.pfApplicable ? "Yes (Deducted)" : "No"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Bank Name</span>
                    <span className="text-slate-800 font-medium">{employee.bankName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">IFSC Code</span>
                    <span className="text-slate-800 font-mono font-medium">{employee.ifscCode}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Bank Account No.</span>
                    <span className="text-slate-800 font-mono font-medium">{employee.bankAccountNumber}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">PAN Number</span>
                    <span className="text-slate-800 font-mono font-medium">{employee.panNumber}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block">Aadhaar Number</span>
                    <span className="text-slate-800 font-mono font-medium">{employee.aadhaarNumber}</span>
                  </div>
                  {(employee as any).pfNumber && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">PF Number</span>
                      <span className="text-slate-800 font-mono font-medium">{(employee as any).pfNumber}</span>
                    </div>
                  )}
                  {employee.uanNumber && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">UAN Number</span>
                      <span className="text-slate-800 font-mono font-medium">{employee.uanNumber}</span>
                    </div>
                  )}
                  {employee.esicNumber && (
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400 block">ESIC Number</span>
                      <span className="text-slate-800 font-mono font-medium">{employee.esicNumber}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Section 6: Onboarding & Statutory Documents */}
              <div className="rounded-2xl border border-slate-200/80 p-5 bg-white/70 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <FileText className="h-4 w-4 text-indigo-600" /> Onboarding & Verification Documents
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    {
                      [
                        employee.passbookChequeUrl,
                        employee.secondaryEduProofUrl,
                        employee.graduationMarkSheetsUrl,
                        employee.offerRelievingLettersUrl,
                        employee.panCardCopyUrl,
                        employee.addressAgeProofUrl,
                        employee.bankStatementUrl,
                        employee.salarySlipsUrl,
                        employee.passportPhotoUrl,
                      ].filter(Boolean).length
                    } / 9 Attached
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {[
                    { label: "Passbook / Cancelled Cheque", url: employee.passbookChequeUrl },
                    { label: "Secondary / Higher Secondary Proof", url: employee.secondaryEduProofUrl },
                    { label: "Graduation Mark Sheets", url: employee.graduationMarkSheetsUrl },
                    { label: "Offer / Relieving Letters", url: employee.offerRelievingLettersUrl },
                    { label: "PAN Card Copy", url: employee.panCardCopyUrl },
                    { label: "Address / Age Proof (Aadhaar)", url: employee.addressAgeProofUrl },
                    { label: "Last 3 Months Bank Statement", url: employee.bankStatementUrl },
                    { label: "Last 3 Months Salary Slips", url: employee.salarySlipsUrl },
                    { label: "Passport Size Photo", url: employee.passportPhotoUrl },
                  ].map((doc) => (
                    <div
                      key={doc.label}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs transition-colors ${
                        doc.url
                          ? "bg-slate-50/80 border-slate-200 hover:bg-slate-100/70"
                          : "bg-slate-50/30 border-dashed border-slate-200/70 opacity-60"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className={`h-3.5 w-3.5 shrink-0 ${doc.url ? "text-[#588594]" : "text-slate-300"}`} />
                        <div className="truncate">
                          <span className="font-medium text-slate-800 block truncate">{doc.label}</span>
                          <span className="text-[10px] text-slate-400 block">
                            {doc.url ? "Stored in Cloudflare R2" : "Not uploaded"}
                          </span>
                        </div>
                      </div>

                      {doc.url ? (
                        <button
                          type="button"
                          onClick={() =>
                            openDocumentPreview(
                              doc.url,
                              `${doc.label} — ${employee.user?.name || employee.user?.email || "Employee"}`
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#F0944D] hover:text-[#C66318] text-slate-700 text-[11px] font-semibold transition-all flex items-center gap-1 shrink-0 shadow-2xs cursor-pointer"
                        >
                          <span>View</span>
                          <Eye className="h-3 w-3" />
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-300 font-mono shrink-0">Missing</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="shrink-0 px-6 py-4 border-t border-slate-200/80 bg-white dark:bg-slate-900 flex justify-between items-center">
              <button
                onClick={() => setIsAdjustLeaveOpen(true)}
                className="px-3.5 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#C66318] border border-orange-200/80 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Sliders className="h-3.5 w-3.5 text-[#F0944D]" />
                <span>Adjust Leave Balance</span>
              </button>

              <button
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-slate-900 text-white font-semibold text-xs hover:bg-black transition-colors"
              >
                Close Profile
              </button>
            </div>

            <AdjustLeaveBalanceModal
              employee={employee}
              isOpen={isAdjustLeaveOpen}
              onClose={() => setIsAdjustLeaveOpen(false)}
            />
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}

export default EmployeeDetailDrawer;

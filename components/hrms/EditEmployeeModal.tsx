"use client";

import { useState, useEffect, useTransition } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateEmployeeAction, getHierarchyManagersAction } from "@/lib/actions/employee";
import { DEPARTMENTS } from "@/lib/constants/departments";
import { COMPANY_BRANCHES, standardizeBranchLabel } from "@/lib/constants/branches";
import { SystemRole, SalaryEntity } from "@prisma/client";
import { UserCheck, Edit, ShieldAlert, Lock } from "lucide-react";
import { toast } from "sonner";

interface EditEmployeeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: any;
  canEditHrFields?: boolean;
  isSelf?: boolean;
  onSuccess?: () => void;
}

function HrLockedBadge() {
  return (
    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 border border-slate-200">
      <Lock className="h-2.5 w-2.5" />
      Managed by HR
    </span>
  );
}

export default function EditEmployeeModal({
  open,
  onOpenChange,
  employee,
  canEditHrFields = true,
  isSelf = false,
  onSuccess,
}: EditEmployeeModalProps) {
  const isLockedSelfMode = !canEditHrFields;
  const [isPending, startTransition] = useTransition();
  const [leaders, setLeaders] = useState<any[]>([]);

  // Form State
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState("Male");
  const [contactNumber, setContactNumber] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [permanentAddress, setPermanentAddress] = useState("");
  const [currentAddress, setCurrentAddress] = useState("");
  const [emergencyFirstName, setEmergencyFirstName] = useState("");
  const [emergencyLastName, setEmergencyLastName] = useState("");
  const [emergencyNumber, setEmergencyNumber] = useState("");
  const [emergencyRelationship, setEmergencyRelationship] = useState("");

  const [employeeId, setEmployeeId] = useState("");
  const [dateOfJoining, setDateOfJoining] = useState("");
  const [department, setDepartment] = useState("Sales");
  const [designation, setDesignation] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [systemRole, setSystemRole] = useState<SystemRole>(SystemRole.TEAM_MEMBER);
  const [branchManagerId, setBranchManagerId] = useState("");
  const [teamLeaderId, setTeamLeaderId] = useState("");
  const [reportingManagerId, setReportingManagerId] = useState("");
  const [monthlyTarget, setMonthlyTarget] = useState<number | "">("");
  const [branch, setBranch] = useState("Ahmedabad (Head Office)");

  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankName, setBankName] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [panNumber, setPanNumber] = useState("");
  const [aadhaarNumber, setAadhaarNumber] = useState("");
  const [salaryEntity, setSalaryEntity] = useState<SalaryEntity>(SalaryEntity.BSPL);

  // Sync employee data when modal opens
  useEffect(() => {
    if (employee && open) {
      setFirstName(employee.firstName || "");
      setMiddleName(employee.middleName || "");
      setLastName(employee.lastName || "");
      setDateOfBirth(employee.dateOfBirth ? String(employee.dateOfBirth).split("T")[0] : "");
      setGender(employee.gender || "Male");
      setContactNumber(employee.contactNumber || "");
      setPersonalEmail(employee.personalEmail || "");
      setPermanentAddress(employee.permanentAddress || "");
      setCurrentAddress(employee.currentAddress || "");
      setEmergencyFirstName(employee.emergencyFirstName || "");
      setEmergencyLastName(employee.emergencyLastName || "");
      setEmergencyNumber(employee.emergencyNumber || "");
      setEmergencyRelationship(employee.emergencyRelationship || "");

      setEmployeeId(employee.employeeId || "");
      setDateOfJoining(employee.dateOfJoining ? String(employee.dateOfJoining).split("T")[0] : "");
      setDepartment(employee.department || "Sales");
      setDesignation(employee.designation || "");
      setWorkEmail(employee.workEmail || "");
      setSystemRole(employee.systemRole || SystemRole.TEAM_MEMBER);
      setBranchManagerId(employee.branchManagerId || "");
      setTeamLeaderId(employee.teamLeaderId || "");
      setReportingManagerId(employee.reportingManagerId || "");
      setMonthlyTarget(employee.monthlyTarget ?? "");
      setBranch(standardizeBranchLabel(employee.branch));

      setBankAccountNumber(employee.bankAccountNumber || "");
      setBankName(employee.bankName || "");
      ifscCode ? setIfscCode(employee.ifscCode) : setIfscCode(employee.ifscCode || "");
      setPanNumber(employee.panNumber || "");
      setAadhaarNumber(employee.aadhaarNumber || "");
      setSalaryEntity(employee.salaryEntity || SalaryEntity.BSPL);
    }
  }, [employee, open]);

  // Load hierarchy managers
  useEffect(() => {
    if (open) {
      getHierarchyManagersAction().then((res) => {
        if (res.success && res.data) {
          setLeaders(res.data);
        }
      });
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    startTransition(async () => {
      // Strictly send only self-editable personal fields in Self-Service Mode
      if (isLockedSelfMode) {
        try {
          const endpoint = isSelf ? "/api/hrms/profile" : `/api/hrms/employees/${employee.id}`;
          const res = await fetch(endpoint, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contactNumber,
              personalEmail,
              currentAddress,
              permanentAddress,
              emergencyFirstName,
              emergencyLastName,
              emergencyNumber,
              emergencyRelationship,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            toast.error(data.error || "Failed to update personal profile.");
            return;
          }
          toast.success(
            data.message ||
              (data.pendingApproval
                ? "Profile changes submitted for HR approval."
                : "Personal contact details updated successfully!")
          );
          onOpenChange(false);
          if (onSuccess) onSuccess();
        } catch {
          toast.error("Network error updating profile.");
        }
        return;
      }

      const payload: any = {
        firstName,
        middleName: middleName || undefined,
        lastName,
        dateOfBirth,
        gender,
        nationality: employee?.nationality || "Indian",
        maritalStatus: employee?.maritalStatus || "Single",
        contactNumber,
        personalEmail,
        permanentAddress,
        currentAddress,

        educationQualification: employee?.educationQualification || undefined,
        professionalCertifications: employee?.professionalCertifications || undefined,
        keySkills: employee?.keySkills || undefined,
        languagesKnown: employee?.languagesKnown || ["English", "Hindi"],

        emergencyFirstName: emergencyFirstName || employee?.emergencyFirstName || undefined,
        emergencyLastName: emergencyLastName || employee?.emergencyLastName || undefined,
        emergencyNumber: emergencyNumber || employee?.emergencyNumber || undefined,
        emergencyRelationship: emergencyRelationship || employee?.emergencyRelationship || undefined,

        employeeId,
        dateOfJoining,
        department,
        designation,
        workEmail,
        employmentType: employee?.employmentType || "Full-Time",
        previousEmployer: employee?.previousEmployer || undefined,
        totalExperience: employee?.totalExperience || undefined,
        branch: branch || standardizeBranchLabel(employee?.branch),
        systemRole,
        monthlyTarget: monthlyTarget !== "" ? Number(monthlyTarget) : undefined,
        branchManagerId: branchManagerId || undefined,
        teamLeaderId: teamLeaderId || undefined,
        reportingManagerId: reportingManagerId || undefined,

        bankAccountNumber,
        bankName,
        ifscCode,
        panNumber,
        aadhaarNumber,
        passportNumber: employee?.passportNumber || undefined,
        drivingLicenseNumber: employee?.drivingLicenseNumber || undefined,
        salaryEntity,
        pfApplicable: employee?.pfApplicable ?? true,
        pfNumber: (employee as any)?.pfNumber || undefined,
        esicNumber: employee?.esicNumber || undefined,
        uanNumber: employee?.uanNumber || undefined,
        medicalInsuranceNumber: employee?.medicalInsuranceNumber || undefined,
        passbookChequeUrl: employee?.passbookChequeUrl || undefined,
        secondaryEduProofUrl: employee?.secondaryEduProofUrl || undefined,
        graduationMarkSheetsUrl: employee?.graduationMarkSheetsUrl || undefined,
        offerRelievingLettersUrl: employee?.offerRelievingLettersUrl || undefined,
        panCardCopyUrl: employee?.panCardCopyUrl || undefined,
        addressAgeProofUrl: employee?.addressAgeProofUrl || undefined,
        bankStatementUrl: employee?.bankStatementUrl || undefined,
        salarySlipsUrl: employee?.salarySlipsUrl || undefined,
        passportPhotoUrl: employee?.passportPhotoUrl || undefined,
      };

      const res = await updateEmployeeAction(employee.id, payload);
      if (res.success) {
        toast.success(`Employee profile for ${res.data?.name} updated successfully!`);
        onOpenChange(false);
        if (onSuccess) onSuccess();
      } else {
        toast.error(res.error || "Failed to update employee.");
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-h-[88vh] overflow-y-auto rounded-[32px] bg-white/95 backdrop-blur-2xl border border-white/80 p-6 sm:p-8">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Edit className="h-5 w-5 text-[#588594]" />
            {isLockedSelfMode
              ? `My Personal Profile: ${employee?.firstName} ${employee?.lastName}`
              : `Edit Staff Record: ${employee?.firstName} ${employee?.lastName} (${employee?.employeeId})`}
          </DialogTitle>
          <p className="text-xs text-slate-500 mt-1">
            {isLockedSelfMode
              ? "You can update your personal contact number, personal email, addresses, and emergency contact. Employment & role fields are locked and managed by HR."
              : "Updates will persist directly to PostgreSQL and notify the staff member and HR administrators."}
          </p>
        </DialogHeader>

        {isLockedSelfMode && (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl bg-amber-50/80 border border-amber-200/80 px-4 py-3 text-xs text-amber-900">
            <Lock className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold">HR-Controlled Fields Locked:</span> Department, System Role, Designation, Branch, Employee ID, Work Email, Hierarchy, and Statutory/Bank details can only be updated by HR Administrators or Super Admin.
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 mt-4">
          {/* Section 1: Basic Information */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#588594] border-b border-slate-100 pb-1.5">
              Personal Information
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  First Name {!isLockedSelfMode && <span className="text-rose-500">*</span>}
                  {isLockedSelfMode && <HrLockedBadge />}
                </Label>
                <Input
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  required
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Middle Name {isLockedSelfMode && <HrLockedBadge />}
                </Label>
                <Input
                  value={middleName}
                  onChange={(e) => setMiddleName(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Last Name {!isLockedSelfMode && <span className="text-rose-500">*</span>}
                  {isLockedSelfMode && <HrLockedBadge />}
                </Label>
                <Input
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Contact Number</Label>
                <Input
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Personal Email</Label>
                <Input
                  type="email"
                  value={personalEmail}
                  onChange={(e) => setPersonalEmail(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Date of Birth {isLockedSelfMode && <HrLockedBadge />}
                </Label>
                <Input
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Current Address</Label>
                <Input
                  value={currentAddress}
                  onChange={(e) => setCurrentAddress(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Permanent Address</Label>
                <Input
                  value={permanentAddress}
                  onChange={(e) => setPermanentAddress(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Emergency First Name</Label>
                <Input
                  value={emergencyFirstName}
                  onChange={(e) => setEmergencyFirstName(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Emergency Last Name</Label>
                <Input
                  value={emergencyLastName}
                  onChange={(e) => setEmergencyLastName(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Emergency Number</Label>
                <Input
                  value={emergencyNumber}
                  onChange={(e) => setEmergencyNumber(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Relationship</Label>
                <Input
                  value={emergencyRelationship}
                  onChange={(e) => setEmergencyRelationship(e.target.value)}
                  className="mt-1 h-9 rounded-xl text-xs"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Department, Role & Access Hierarchy */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#588594] border-b border-slate-100 pb-1.5 flex items-center gap-2">
              <span>Department &amp; Access Hierarchy</span>
              {isLockedSelfMode && <HrLockedBadge />}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Employee ID {!isLockedSelfMode && <span className="text-rose-500">*</span>}
                </Label>
                <Input
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs font-mono font-bold disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  required
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Department</Label>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 font-semibold disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  {department && !DEPARTMENTS.includes(department as any) && (
                    <option value={department}>{department}</option>
                  )}
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept === "Executive Management"
                        ? "Executive Management (C-level / Super Admin only)"
                        : dept}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Designation</Label>
                <Input
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Work Email {!isLockedSelfMode && <span className="text-rose-500">*</span>}
                </Label>
                <Input
                  type="email"
                  value={workEmail}
                  onChange={(e) => setWorkEmail(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  required
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">System Role (RBAC)</Label>
                <select
                  value={systemRole}
                  onChange={(e) => setSystemRole(e.target.value as SystemRole)}
                  disabled={isLockedSelfMode}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 font-semibold disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <option value={SystemRole.TEAM_MEMBER}>TEAM_MEMBER</option>
                  <option value={SystemRole.TEAM_LEADER}>TEAM_LEADER</option>
                  <option value={SystemRole.BRANCH_MANAGER}>BRANCH_MANAGER (Branch Manager)</option>
                  <option value={SystemRole.HOD}>HOD</option>
                  <option value={SystemRole.HR_ADMIN}>HR_ADMIN</option>
                  <option value={SystemRole.ADMIN}>ADMIN</option>
                  <option value={SystemRole.SUPER_ADMIN}>SUPER_ADMIN</option>
                </select>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Date of Joining</Label>
                <Input
                  type="date"
                  value={dateOfJoining}
                  onChange={(e) => setDateOfJoining(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Branch Manager</Label>
                <select
                  value={branchManagerId}
                  onChange={(e) => setBranchManagerId(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <option value="">None / Self</option>
                  {leaders
                    .filter(
                      (l) =>
                        l.id !== employee?.id &&
                        (l.systemRole === SystemRole.BRANCH_MANAGER ||
                          l.systemRole === SystemRole.HOD ||
                          l.systemRole === SystemRole.ADMIN ||
                          l.systemRole === SystemRole.SUPER_ADMIN)
                    )
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.firstName} {l.lastName} ({l.designation || l.systemRole})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Team Leader</Label>
                <select
                  value={teamLeaderId}
                  onChange={(e) => {
                    const nextTlId = e.target.value;
                    setTeamLeaderId(nextTlId);
                    if (nextTlId) {
                      const matchedTl = leaders.find((l) => l.id === nextTlId);
                      if (matchedTl?.branchManagerId) {
                        setBranchManagerId(matchedTl.branchManagerId);
                      }
                    }
                  }}
                  disabled={isLockedSelfMode}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <option value="">None / Self</option>
                  {leaders
                    .filter((l) => l.id !== employee?.id)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.firstName} {l.lastName} ({l.designation})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Branch</Label>
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 font-semibold disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  {COMPANY_BRANCHES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Monthly Target (₹)</Label>
                <Input
                  type="number"
                  placeholder="e.g. 500000"
                  value={monthlyTarget}
                  onChange={(e) => setMonthlyTarget(e.target.value ? Number(e.target.value) : "")}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Bank & Statutory */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#588594] border-b border-slate-100 pb-1.5 flex items-center gap-2">
              <span>Bank &amp; Statutory Details</span>
              {isLockedSelfMode && <HrLockedBadge />}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Bank Name</Label>
                <Input
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Account Number</Label>
                <Input
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">IFSC Code</Label>
                <Input
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">PAN Number</Label>
                <Input
                  value={panNumber}
                  onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs font-mono uppercase disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Aadhaar Number</Label>
                <Input
                  value={aadhaarNumber}
                  onChange={(e) => setAadhaarNumber(e.target.value)}
                  disabled={isLockedSelfMode}
                  className="mt-1 h-9 rounded-xl text-xs font-mono disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Salary Entity</Label>
                <select
                  value={salaryEntity}
                  onChange={(e) => setSalaryEntity(e.target.value as SalaryEntity)}
                  disabled={isLockedSelfMode}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 font-semibold disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <option value={SalaryEntity.BSPL}>BSPL</option>
                  <option value={SalaryEntity.BSAPL}>BSAPL</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="rounded-full text-xs px-4"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isPending}
              className="bg-[#588594] hover:bg-[#466C78] text-white rounded-full text-xs font-semibold px-6 shadow-sm"
            >
              {isPending
                ? "Saving Changes..."
                : isLockedSelfMode
                  ? "Save Personal Contact Info"
                  : "Update Employee Record"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

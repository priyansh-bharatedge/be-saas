"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Camera,
  Check,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  Trash2,
  User,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

interface ProfileData {
  id: string;
  employeeId: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  workEmail: string;
  personalEmail?: string | null;
  phone?: string | null;
  contactNumber?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  currentAddress?: string | null;
  permanentAddress?: string | null;
  emergencyFirstName?: string | null;
  emergencyLastName?: string | null;
  emergencyNumber?: string | null;
  emergencyRelationship?: string | null;
  department: string;
  designation: string;
  branch?: string | null;
  systemRole: string;
  status: string;
  dateOfJoining?: string | null;
  avatarUrl?: string | null;
  reportingManager?: { firstName: string; lastName: string } | null;
  teamLeader?: { firstName: string; lastName: string } | null;
}

interface PendingProfileRequest {
  id: string;
  requestedChanges: Record<string, { oldValue?: string | null; newValue?: string | null }>;
  reason?: string | null;
  status: string;
  createdAt: string;
}

const FIELD_LABELS: Record<string, string> = {
  firstName: "First Name",
  middleName: "Middle Name",
  lastName: "Last Name",
  contactNumber: "Contact Number",
  phone: "Alternate Phone",
  personalEmail: "Personal Email",
  dateOfBirth: "Date of Birth",
  gender: "Gender",
  currentAddress: "Current Address",
  permanentAddress: "Permanent Address",
  emergencyFirstName: "Emergency Contact First Name",
  emergencyLastName: "Emergency Contact Last Name",
  emergencyNumber: "Emergency Contact Number",
  emergencyRelationship: "Emergency Relationship",
  avatarUrl: "Profile Photo",
  passportPhotoUrl: "Passport Photo",
};

interface MyProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (updated: { name: string; avatarUrl: string | null }) => void;
}

function formatDateDisplay(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export default function MyProfileModal({
  open,
  onOpenChange,
  onSaved,
}: MyProfileModalProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cancellingRequest, setCancellingRequest] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [pendingRequest, setPendingRequest] = useState<PendingProfileRequest | null>(null);

  // Editable personal fields
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState("Male");
  const [currentAddress, setCurrentAddress] = useState("");
  const [permanentAddress, setPermanentAddress] = useState("");
  const [emergencyFirstName, setEmergencyFirstName] = useState("");
  const [emergencyLastName, setEmergencyLastName] = useState("");
  const [emergencyRelationship, setEmergencyRelationship] = useState("");
  const [emergencyNumber, setEmergencyNumber] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  // Optional password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");

    let cancelled = false;
    setLoading(true);
    fetch("/api/hrms/profile", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success && data.profile) {
          const p: ProfileData = data.profile;
          setProfile(p);
          setPendingRequest(data.pendingRequest || null);
          setFirstName(p.firstName || "");
          setLastName(p.lastName || "");
          setContactNumber(p.contactNumber || "");
          setPhone(p.phone || "");
          setPersonalEmail(p.personalEmail || "");
          setDateOfBirth(p.dateOfBirth ? String(p.dateOfBirth).split("T")[0] : "");
          setGender(p.gender || "Male");
          setCurrentAddress(p.currentAddress || "");
          setPermanentAddress(p.permanentAddress || "");
          setEmergencyFirstName(p.emergencyFirstName || "");
          setEmergencyLastName(p.emergencyLastName || "");
          setEmergencyRelationship(p.emergencyRelationship || "");
          setEmergencyNumber(p.emergencyNumber || "");
          setAvatarUrl(p.avatarUrl || null);
        } else {
          toast.error(data?.error || "Failed to load your profile.");
        }
      })
      .catch(() => {
        if (!cancelled) toast.error("Network error loading profile.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image size exceeds 5 MB limit.");
      return;
    }

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/user/profile-photo", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to upload photo.");
        return;
      }
      setAvatarUrl(data.avatarUrl);
      if (profile?.id && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("be_avatar_updated", {
            detail: { employeeId: profile.id, avatarUrl: data.avatarUrl },
          })
        );
      }
      toast.success("Profile photo updated.");
    } catch {
      toast.error("Failed to upload photo.");
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemoveAvatar = async () => {
    setUploadingAvatar(true);
    try {
      const res = await fetch("/api/user/profile-photo", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to remove photo.");
        return;
      }
      setAvatarUrl(null);
      if (profile?.id && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("be_avatar_updated", {
            detail: { employeeId: profile.id, avatarUrl: null },
          })
        );
      }
      toast.success("Profile photo removed.");
    } catch {
      toast.error("Failed to remove photo.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      toast.error("First Name and Last Name are required.");
      return;
    }
    if (newPassword && newPassword !== confirmPassword) {
      toast.error("New Password and Confirm Password do not match.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/hrms/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          contactNumber: contactNumber.trim(),
          phone: phone.trim() || null,
          personalEmail: personalEmail.trim(),
          dateOfBirth: dateOfBirth || null,
          gender,
          currentAddress: currentAddress.trim(),
          permanentAddress: permanentAddress.trim(),
          emergencyFirstName: emergencyFirstName.trim(),
          emergencyLastName: emergencyLastName.trim(),
          emergencyRelationship: emergencyRelationship.trim(),
          emergencyNumber: emergencyNumber.trim(),
          ...(newPassword
            ? {
                currentPassword,
                newPassword,
                confirmPassword,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to save profile.");
        return;
      }

      const updatedName = `${firstName.trim()} ${lastName.trim()}`.trim();
      if (data.pendingApproval) {
        setPendingRequest(data.pendingRequest || null);
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        toast.success(data.message || "Profile changes submitted for HR approval.");
        router.refresh();
      } else {
        if (profile?.id && typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("be_profile_updated", {
              detail: { employeeId: profile.id, name: updatedName, avatarUrl },
            })
          );
        }
        toast.success(data.message || "Password updated successfully.");
        onSaved?.({ name: updatedName, avatarUrl });
        onOpenChange(false);
        router.refresh();
      }
    } catch {
      toast.error("Network error saving profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleWithdrawPending = async () => {
    setCancellingRequest(true);
    try {
      const res = await fetch("/api/hrms/profile", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to withdraw request.");
        return;
      }
      setPendingRequest(null);
      toast.success("Pending profile update request withdrawn.");
      router.refresh();
    } catch {
      toast.error("Network error withdrawing request.");
    } finally {
      setCancellingRequest(false);
    }
  };

  const managerName = profile?.reportingManager
    ? `${profile.reportingManager.firstName} ${profile.reportingManager.lastName}`.trim()
    : profile?.teamLeader
    ? `${profile.teamLeader.firstName} ${profile.teamLeader.lastName}`.trim()
    : "—";

  const initials = `${firstName.charAt(0) || "U"}${lastName.charAt(0) || ""}`.toUpperCase();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-0 border border-slate-200/80 shadow-2xl">
        <DialogHeader className="px-6 py-4 border-b border-slate-100 bg-[#FCFAF7] sticky top-0 z-10">
          <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
            <User className="h-4 w-4 text-[#F0944D]" />
            My Profile
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Update your personal contact details, emergency contact, and password. Organization fields are managed by HR.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#F0944D]" />
            Loading your profile...
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 space-y-6">
            {pendingRequest && (
              <div className="rounded-2xl border border-amber-300/80 bg-amber-50/90 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                      <Clock className="h-3 w-3" />
                      Pending HR Approval
                    </span>
                    <span className="text-[11px] text-amber-700 font-medium">
                      Submitted {formatDateDisplay(pendingRequest.createdAt)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={cancellingRequest}
                    onClick={handleWithdrawPending}
                    className="h-7 px-2.5 text-[11px] font-semibold text-rose-700 border-rose-200 bg-white hover:bg-rose-50 gap-1"
                  >
                    {cancellingRequest ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    Withdraw
                  </Button>
                </div>
                <p className="text-xs text-amber-900/90">
                  Your requested changes below are awaiting HR verification before updating your official record. Submitting again will update this pending request.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {Object.entries(pendingRequest.requestedChanges || {}).map(([field, diff]) => (
                    <div
                      key={field}
                      className="text-[11px] bg-white/80 border border-amber-200/70 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="font-semibold text-slate-700">
                        {FIELD_LABELS[field] || field}:
                      </span>{" "}
                      <span className="text-slate-400 line-through">
                        {diff?.oldValue || "—"}
                      </span>{" "}
                      <span className="text-amber-800 font-semibold">
                        → {diff?.newValue || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 1. Profile Photo / Avatar */}
            <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-[#FCFAF7] border border-slate-200/70">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white font-bold text-lg flex items-center justify-center overflow-hidden border-2 border-white shadow-sm shrink-0">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={`${firstName} ${lastName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initials
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-slate-900">
                  {firstName} {lastName}
                </div>
                <div className="text-xs text-slate-500">
                  {profile?.designation} • {profile?.department}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={uploadingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-7 px-2.5 text-[11px] font-semibold gap-1.5 bg-white"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Camera className="h-3 w-3 text-[#F0944D]" />
                    )}
                    Change Photo
                  </Button>
                  {avatarUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={uploadingAvatar}
                      onClick={handleRemoveAvatar}
                      className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 gap-1"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* 2. HR-Locked Employment Summary */}
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-slate-400" />
                  Employment Details
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200/70 text-slate-600">
                  Managed by HR
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[10px] text-slate-400 font-medium">Employee ID</div>
                  <div className="font-mono font-semibold text-slate-800 mt-0.5">
                    {profile?.employeeId || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-medium">Department</div>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {profile?.department || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-medium">Designation</div>
                  <div className="font-semibold text-slate-800 mt-0.5 truncate">
                    {profile?.designation || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-medium">System Role</div>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {profile?.systemRole?.replace("_", " ") || "—"}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-[10px] text-slate-400 font-medium">Work Email</div>
                  <div className="font-mono text-slate-800 mt-0.5 truncate">
                    {profile?.workEmail || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-medium">Joining Date</div>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {formatDateDisplay(profile?.dateOfJoining)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-medium">Status</div>
                  <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {profile?.status || "ACTIVE"}
                  </span>
                </div>
                <div className="col-span-2 sm:col-span-4">
                  <div className="text-[10px] text-slate-400 font-medium">
                    Reporting Manager / Team Leader
                  </div>
                  <div className="font-semibold text-slate-800 mt-0.5">{managerName}</div>
                </div>
              </div>
            </div>

            {/* 3. Personal & Contact Details (Editable) */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Personal &amp; Contact Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    First Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Last Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Personal Phone Number
                  </Label>
                  <Input
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    WhatsApp / Alternate Number
                  </Label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Optional alternate number"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">Personal Email</Label>
                  <Input
                    type="email"
                    value={personalEmail}
                    onChange={(e) => setPersonalEmail(e.target.value)}
                    placeholder="personal@email.com"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Date of Birth</Label>
                    <Input
                      type="date"
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Gender</Label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full h-9 px-2.5 mt-1 rounded-md border border-slate-200 bg-[#FCFAF7] text-xs text-slate-900"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700">Current Address</Label>
                  <Input
                    value={currentAddress}
                    onChange={(e) => setCurrentAddress(e.target.value)}
                    placeholder="Current residential address"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700">
                    Permanent Address
                  </Label>
                  <Input
                    value={permanentAddress}
                    onChange={(e) => setPermanentAddress(e.target.value)}
                    placeholder="Permanent residential address"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
              </div>
            </div>

            {/* 4. Emergency Contact */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Emergency Contact
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Contact First Name
                  </Label>
                  <Input
                    value={emergencyFirstName}
                    onChange={(e) => setEmergencyFirstName(e.target.value)}
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Contact Last Name
                  </Label>
                  <Input
                    value={emergencyLastName}
                    onChange={(e) => setEmergencyLastName(e.target.value)}
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700">Relationship</Label>
                  <Input
                    value={emergencyRelationship}
                    onChange={(e) => setEmergencyRelationship(e.target.value)}
                    placeholder="e.g., Parent, Spouse, Sibling"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Emergency Phone Number
                  </Label>
                  <Input
                    value={emergencyNumber}
                    onChange={(e) => setEmergencyNumber(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
              </div>
            </div>

            {/* 5. Optional Password Change */}
            <div className="space-y-3 rounded-2xl border border-slate-200/80 p-4 bg-[#FCFAF7]/60">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-[#F0944D]" />
                Change Password (Optional)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold text-slate-700">
                    Current Password
                  </Label>
                  <Input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="h-9 text-xs mt-1 bg-white"
                  />
                </div>
                <div>
                  <Label className="text-[11px] font-semibold text-slate-700">New Password</Label>
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="h-9 text-xs mt-1 bg-white"
                  />
                </div>
                <div>
                  <Label className="text-[11px] font-semibold text-slate-700">
                    Confirm New Password
                  </Label>
                  <Input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="h-9 text-xs mt-1 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold gap-1.5 px-4"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Submit for HR Approval
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

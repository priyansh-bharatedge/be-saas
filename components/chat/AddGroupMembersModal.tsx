"use client";

import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { UserPlus, X, Search, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

interface Colleague {
  id: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  avatarUrl?: string | null;
}

interface AddGroupMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversationId: string;
  conversationName: string;
  existingParticipantIds: string[];
  onMembersAdded: () => Promise<void> | void;
}

export function AddGroupMembersModal({
  isOpen,
  onClose,
  conversationId,
  conversationName,
  existingParticipantIds,
  onMembersAdded,
}: AddGroupMembersModalProps) {
  const [search, setSearch] = useState("");
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loadingColleagues, setLoadingColleagues] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSelectedIds(new Set());
    setSearch("");

    const fetchColleagues = async () => {
      setLoadingColleagues(true);
      try {
        const res = await fetch("/api/chat/search?q=");
        const data = await res.json();
        if (data.success && Array.isArray(data.employees)) {
          setColleagues(data.employees);
        }
      } catch (err) {
        console.error("Failed to fetch colleagues:", err);
      } finally {
        setLoadingColleagues(false);
      }
    };

    fetchColleagues();
  }, [isOpen]);

  const existingSet = useMemo(
    () => new Set(existingParticipantIds),
    [existingParticipantIds]
  );

  const availableColleagues = useMemo(
    () =>
      colleagues.filter(
        (c) =>
          !existingSet.has(c.id) &&
          !c.email?.toLowerCase().includes("bharatedge.ai") &&
          c.name?.toLowerCase() !== "bharatedge ai"
      ),
    [colleagues, existingSet]
  );

  const filteredColleagues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return availableColleagues;
    return availableColleagues.filter(
      (c) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.department || "").toLowerCase().includes(q) ||
        (c.designation || "").toLowerCase().includes(q)
    );
  }, [availableColleagues, search]);

  const selectedColleagues = useMemo(
    () => availableColleagues.filter((c) => selectedIds.has(c.id)),
    [availableColleagues, selectedIds]
  );

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleAdd = async () => {
    if (selectedIds.size === 0) {
      setError("Please select at least one employee to add.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/chat/conversations/${conversationId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberIds: Array.from(selectedIds) }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to add members");
      }

      toast.success(
        data.addedCount > 0
          ? `Added ${data.addedCount} member(s) to ${conversationName}`
          : "No new members added."
      );
      await onMembersAdded();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error adding members");
    } finally {
      setIsSubmitting(false);
    }
  };

  return typeof document !== "undefined"
    ? createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-[28px] bg-white border border-slate-200/80 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            {/* Header */}
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-[#FCFAF7] to-white">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#ACCAD5] to-[#7EA9B8] text-white flex items-center justify-center shadow-sm">
                  <UserPlus className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Add Group Members</h2>
                  <p className="text-xs text-slate-500 truncate max-w-[280px]">
                    Add colleagues to {conversationName}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8 rounded-full text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-600 font-medium">
                  {error}
                </div>
              )}

              {/* Selected Chips */}
              {selectedColleagues.length > 0 && (
                <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-orange-50/60 border border-orange-200/70">
                  {selectedColleagues.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-orange-200 text-xs font-semibold text-slate-800 shadow-2xs"
                    >
                      <span className="truncate max-w-[140px]">{c.name}</span>
                      <button
                        type="button"
                        onClick={() => toggleSelect(c.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        aria-label={`Remove ${c.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Select Employees
                  </label>
                  <span className="text-[11px] font-medium text-[#C66318]">
                    {selectedIds.size} selected
                  </span>
                </div>

                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name, role, or department..."
                    className="h-9 pl-8 text-xs rounded-xl bg-slate-50 border-slate-200"
                  />
                </div>

                {/* Employee List */}
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-100 mt-2">
                  {loadingColleagues ? (
                    <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#F0944D]" />
                      <span>Loading active HRMS employees...</span>
                    </div>
                  ) : filteredColleagues.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      {availableColleagues.length === 0
                        ? "All active HRMS employees are already in this group."
                        : "No matching employees found."}
                    </div>
                  ) : (
                    filteredColleagues.map((col) => {
                      const isSelected = selectedIds.has(col.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => toggleSelect(col.id)}
                          className={`w-full flex items-center justify-between p-2.5 text-left transition-colors cursor-pointer ${
                            isSelected ? "bg-orange-50/70" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
                              {col.avatarUrl ? (
                                <img
                                  src={col.avatarUrl}
                                  alt={col.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                col.name.charAt(0).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {col.name}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {col.designation} • {col.department}
                              </div>
                            </div>
                          </div>

                          <div
                            className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? "bg-[#F0944D] border-[#F0944D] text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
              <Button
                variant="ghost"
                onClick={onClose}
                className="text-xs text-slate-600 rounded-xl"
              >
                Cancel
              </Button>
              <Button
                onClick={handleAdd}
                disabled={isSubmitting || selectedIds.size === 0}
                className="text-xs bg-gradient-to-r from-[#F0944D] to-[#E0792C] hover:from-[#e68438] hover:to-[#d66c1f] text-white font-semibold rounded-xl px-5 shadow-sm shadow-[#F0944D]/25"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    Adding...
                  </>
                ) : (
                  `Add Selected (${selectedIds.size})`
                )}
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;
}

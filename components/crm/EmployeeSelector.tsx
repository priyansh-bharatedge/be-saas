"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, User, X } from "lucide-react";
import { EmployeeLookupItem } from "@/lib/validations/operation";

interface EmployeeSelectorProps {
  value?: string | null;
  onChange: (employeeId: string, employeeName?: string) => void;
  employees: EmployeeLookupItem[];
  placeholder?: string;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export function EmployeeSelector({
  value,
  onChange,
  employees = [],
  placeholder = "Select Employee...",
  disabled = false,
  label,
  className = "",
}: EmployeeSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, width: 260, openUpward: false });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const selectedEmp = useMemo(
    () => (value ? employees.find((e) => e.id === value) : undefined),
    [employees, value]
  );

  const filteredEmployees = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((emp) => {
      const hay = `${emp.name} ${emp.department || ""} ${emp.designation || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [employees, query]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 240 && rect.top > 240;
    setCoords({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - Math.max(rect.width, 260) - 8)),
      width: Math.max(rect.width, 260),
      openUpward,
    });
  };

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    updatePosition();
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleScrollOrResize = () => updatePosition();
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown, true);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  const handleSelect = (empId: string, empName?: string) => {
    onChange(empId, empName || "");
    setOpen(false);
    setQuery("");
  };

  const displayLabel = selectedEmp
    ? `${selectedEmp.name}${selectedEmp.designation ? ` (${selectedEmp.designation})` : ""}`
    : value
    ? `Assigned Staff`
    : placeholder;

  return (
    <div className={`space-y-1 ${className}`}>
      {label && (
        <label className="text-[11px] font-semibold text-slate-700 block">
          {label}
        </label>
      )}
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!disabled) setOpen((prev) => !prev);
          }}
          className={`w-full h-8 pl-8 pr-7 text-xs rounded-lg border flex items-center justify-between text-left transition-colors ${
            disabled
              ? "bg-slate-100/80 border-slate-200 text-slate-500 cursor-not-allowed"
              : "bg-white border-slate-200 hover:border-slate-300 text-slate-900 focus:outline-none focus:border-[#588594] cursor-pointer"
          }`}
        >
          <span
            className={`truncate ${
              selectedEmp || value ? "text-slate-900 font-medium" : "text-slate-400"
            }`}
          >
            {displayLabel}
          </span>
        </button>
        <User className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
        {value && !disabled ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelect("", "");
            }}
            aria-label="Clear selected employee"
            className="absolute right-2 top-2 h-4 w-4 flex items-center justify-center rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        ) : (
          <ChevronDown className="absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
        )}
      </div>

      {mounted &&
        open &&
        !disabled &&
        createPortal(
          <div
            ref={dropdownRef}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: coords.openUpward ? undefined : coords.top,
              bottom: coords.openUpward ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              width: coords.width,
            }}
            className="z-[10060] rounded-xl border border-slate-200 bg-white/98 backdrop-blur-xl shadow-2xl overflow-hidden text-xs"
          >
            <div className="p-2 border-b border-slate-100 bg-slate-50/70">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search employee name or dept..."
                  className="w-full h-7 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#588594]"
                />
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto py-1">
              {value && (
                <button
                  type="button"
                  onClick={() => handleSelect("", "")}
                  className="w-full px-3 py-1.5 text-left text-[11px] font-medium text-slate-500 hover:bg-slate-50 border-b border-slate-100 flex items-center justify-between cursor-pointer"
                >
                  <span>Unassigned ({placeholder})</span>
                  <X className="h-3 w-3 text-slate-400" />
                </button>
              )}

              {filteredEmployees.length === 0 ? (
                <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                  {employees.length === 0
                    ? "No active employees found"
                    : "No matching employees found"}
                </div>
              ) : (
                filteredEmployees.map((emp) => {
                  const isSelected = emp.id === value;
                  const meta = [emp.designation, emp.department].filter(Boolean).join(" • ");
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => handleSelect(emp.id, emp.name)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-orange-50/80 text-slate-900"
                          : "hover:bg-slate-50 text-slate-800"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{emp.name}</div>
                        {meta && (
                          <div className="text-[10px] text-slate-500 truncate">{meta}</div>
                        )}
                      </div>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-[#F0944D] shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

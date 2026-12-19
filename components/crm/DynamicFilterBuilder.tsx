"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  ChevronDown,
  Filter,
  Loader2,
  Lock,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  FilterCondition,
  FilterFieldDef,
  FilterFieldOption,
  FilterLogic,
  FilterModuleKey,
  OPERATORS_BY_TYPE,
  SavedFilterView,
  getDefaultOperator,
  getOperatorDef,
  isConditionActive,
} from "@/lib/crm/dynamic-filter";

interface DynamicFilterBuilderProps<T> {
  module: FilterModuleKey;
  fields: FilterFieldDef<T>[];
  rows: T[];
  logic: FilterLogic;
  conditions: FilterCondition[];
  onApply: (logic: FilterLogic, conditions: FilterCondition[], activeFilterId?: string | null) => void;
  activeSavedFilterId?: string | null;
  renderPinnedPills?: boolean;
}

function makeConditionId(): string {
  return `cond-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function FieldPickerDropdown<T>({
  fields,
  groupedFields,
  value,
  onChange,
}: {
  fields: FilterFieldDef<T>[];
  groupedFields: { label: string; items: FilterFieldDef<T>[] }[] | null;
  value: string;
  onChange: (nextKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedField = fields.find((f) => f.key === value) || fields[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    if (groupedFields) {
      return groupedFields
        .map((g) => ({
          label: g.label,
          items: q
            ? g.items.filter(
                (f) =>
                  f.label.toLowerCase().includes(q) ||
                  f.key.toLowerCase().includes(q) ||
                  g.label.toLowerCase().includes(q)
              )
            : g.items,
        }))
        .filter((g) => g.items.length > 0);
    }
    const items = q
      ? fields.filter(
          (f) => f.label.toLowerCase().includes(q) || f.key.toLowerCase().includes(q)
        )
      : fields;
    return items.length > 0 ? [{ label: "Fields", items }] : [];
  }, [groupedFields, fields, q]);

  return (
    <div ref={containerRef} className="relative min-w-[210px] max-w-[270px]">
      <button
        type="button"
        onClick={() => {
          setQuery("");
          setOpen((prev) => !prev);
        }}
        className="h-8 w-full px-2.5 rounded-lg border border-slate-200 bg-[#FCFAF7] hover:border-[#F0944D]/60 text-xs font-semibold text-slate-800 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
      >
        <span className="truncate">{selectedField?.label || "Select field..."}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 w-72 z-50 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50/80 sticky top-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search field (e.g. Sender Name, UTR)..."
                autoFocus
                className="w-full h-7 pl-7 pr-2 rounded-md border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#F0944D]"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-2">
            {filteredGroups.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-400">
                No matching fields found.
              </div>
            ) : (
              filteredGroups.map((grp) => (
                <div key={grp.label} className="space-y-0.5">
                  <div className="px-2 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {grp.label}
                  </div>
                  {grp.items.map((f) => {
                    const active = f.key === selectedField?.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => {
                          onChange(f.key);
                          setOpen(false);
                        }}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          active
                            ? "bg-[#F0944D]/15 text-[#C66318] font-semibold"
                            : "text-slate-700 hover:bg-slate-100/80"
                        }`}
                      >
                        <span className="truncate">{f.label}</span>
                        {active && <Check className="w-3.5 h-3.5 text-[#F0944D] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function DynamicFilterBuilder<T>({
  module,
  fields,
  rows,
  logic,
  conditions,
  onApply,
  activeSavedFilterId = null,
}: DynamicFilterBuilderProps<T>) {
  const [builderOpen, setBuilderOpen] = useState(false);
  const [savedDropdownOpen, setSavedDropdownOpen] = useState(false);
  const [savedFilters, setSavedFilters] = useState<SavedFilterView[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);

  // Draft state inside builder
  const [draftLogic, setDraftLogic] = useState<FilterLogic>(logic);
  const [draftConditions, setDraftConditions] = useState<FilterCondition[]>(conditions);

  // Save modal/inline form
  const [showSaveInline, setShowSaveInline] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [pinFilter, setPinFilter] = useState(false);
  const [savingFilter, setSavingFilter] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const savedDropdownRef = useRef<HTMLDivElement>(null);

  const fetchSavedFilters = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const res = await fetch(`/api/crm/saved-filters?module=${module}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.filters)) {
        setSavedFilters(data.filters);
      }
    } catch {
      // Ignore silent load error
    } finally {
      setLoadingSaved(false);
    }
  }, [module]);

  useEffect(() => {
    fetchSavedFilters();
  }, [fetchSavedFilters]);

  useEffect(() => {
    if (!savedDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        savedDropdownRef.current &&
        !savedDropdownRef.current.contains(e.target as Node)
      ) {
        setSavedDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSavedDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [savedDropdownOpen]);

  // Sync draft when opening builder
  const handleToggleBuilder = () => {
    if (!builderOpen) {
      setDraftLogic(logic);
      if (conditions.length > 0) {
        setDraftConditions(conditions);
      } else if (fields.length > 0) {
        setDraftConditions([
          {
            id: makeConditionId(),
            field: fields[0].key,
            operator: getDefaultOperator(fields[0].type),
            value: "",
          },
        ]);
      }
      setShowSaveInline(false);
    }
    setBuilderOpen((prev) => !prev);
  };

  // Derive dynamic lookup options for select fields from live module rows + static options
  const optionsByFieldKey = useMemo(() => {
    const map = new Map<string, FilterFieldOption[]>();
    for (const f of fields) {
      if (f.type !== "select") continue;
      const seen = new Map<string, string>();
      if (f.options) {
        for (const opt of f.options) {
          seen.set(opt.value.toLowerCase(), opt.label);
        }
      }
      for (const r of rows) {
        const raw = f.accessor(r);
        const vals = Array.isArray(raw) ? raw : [raw];
        for (const v of vals) {
          const s = v === null || v === undefined ? "" : String(v).trim();
          if (s && !seen.has(s.toLowerCase())) {
            seen.set(s.toLowerCase(), s);
          }
        }
      }
      const list: FilterFieldOption[] = [];
      seen.forEach((label, lower) => {
        // Preserve original case from static options or first row occurrence
        const staticMatch = f.options?.find((o) => o.value.toLowerCase() === lower);
        list.push({
          value: staticMatch ? staticMatch.value : label,
          label,
        });
      });
      map.set(f.key, list);
    }
    return map;
  }, [fields, rows]);

  const groupedFields = useMemo(() => {
    const hasGroups = fields.some((f) => Boolean(f.group));
    if (!hasGroups) return null;
    const groups: { label: string; items: FilterFieldDef<T>[] }[] = [];
    const indexByLabel = new Map<string, number>();
    for (const f of fields) {
      const label = f.group || "Other Fields";
      const existingIdx = indexByLabel.get(label);
      if (existingIdx !== undefined) {
        groups[existingIdx].items.push(f);
      } else {
        indexByLabel.set(label, groups.length);
        groups.push({ label, items: [f] });
      }
    }
    return groups;
  }, [fields]);

  const activeRuleCount = useMemo(
    () => conditions.filter((c) => isConditionActive(c, fields)).length,
    [conditions, fields]
  );

  const activeSavedFilter = useMemo(
    () => savedFilters.find((sf) => sf.id === activeSavedFilterId) || null,
    [savedFilters, activeSavedFilterId]
  );

  const pinnedFilters = useMemo(
    () => savedFilters.filter((sf) => sf.isPinned),
    [savedFilters]
  );

  const handleAddCondition = () => {
    if (fields.length === 0) return;
    setDraftConditions((prev) => [
      ...prev,
      {
        id: makeConditionId(),
        field: fields[0].key,
        operator: getDefaultOperator(fields[0].type),
        value: "",
      },
    ]);
  };

  const handleRemoveCondition = (id: string) => {
    setDraftConditions((prev) => prev.filter((c) => c.id !== id));
  };

  const handleFieldChange = (id: string, nextFieldKey: string) => {
    const def = fields.find((f) => f.key === nextFieldKey) || fields[0];
    if (!def) return;
    setDraftConditions((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              field: def.key,
              operator: getDefaultOperator(def.type),
              value: def.type === "select" ? "" : "",
              valueTo: "",
            }
          : c
      )
    );
  };

  const handleOperatorChange = (id: string, nextOp: string, fieldType: FilterFieldDef<T>["type"]) => {
    const opDef = getOperatorDef(fieldType, nextOp);
    setDraftConditions((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              operator: nextOp,
              value: opDef.isMulti
                ? Array.isArray(c.value)
                  ? c.value
                  : c.value
                  ? [String(c.value)]
                  : []
                : Array.isArray(c.value)
                ? c.value[0] || ""
                : c.value ?? "",
              valueTo: opDef.needsSecondValue ? c.valueTo ?? "" : "",
            }
          : c
      )
    );
  };

  const handleApplyDraft = () => {
    const valid = draftConditions.filter((c) => isConditionActive(c, fields));
    onApply(draftLogic, valid, null);
  };

  const handleClearAll = () => {
    setDraftConditions([]);
    setDraftLogic("AND");
    setShowSaveInline(false);
    onApply("AND", [], null);
  };

  const handleSavePersonalFilter = async () => {
    const valid = draftConditions.filter((c) => isConditionActive(c, fields));
    if (!filterName.trim()) {
      toast.error("Please enter a name for your saved filter.");
      return;
    }
    if (valid.length === 0) {
      toast.error("Please complete at least one filter condition before saving.");
      return;
    }

    setSavingFilter(true);
    try {
      const res = await fetch("/api/crm/saved-filters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module,
          name: filterName.trim(),
          logic: draftLogic,
          conditions: valid,
          isPinned: pinFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to save personal filter.");
        return;
      }
      toast.success(`Saved private filter "${filterName.trim()}"`);
      setFilterName("");
      setPinFilter(false);
      setShowSaveInline(false);
      await fetchSavedFilters();
      onApply(draftLogic, valid, data.filter.id);
    } catch {
      toast.error("Network error saving filter.");
    } finally {
      setSavingFilter(false);
    }
  };

  const handleSelectSavedFilter = (sf: SavedFilterView) => {
    const loadedConds = Array.isArray(sf.conditions) ? sf.conditions : [];
    const loadedLogic: FilterLogic = sf.logic === "OR" ? "OR" : "AND";
    setDraftLogic(loadedLogic);
    setDraftConditions(loadedConds);
    setSavedDropdownOpen(false);
    onApply(loadedLogic, loadedConds, sf.id);
  };

  const handleDeleteSavedFilter = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      const res = await fetch(`/api/crm/saved-filters/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Failed to delete saved filter.");
        return;
      }
      setSavedFilters((prev) => prev.filter((f) => f.id !== id));
      if (activeSavedFilterId === id) {
        onApply("AND", [], null);
      }
      toast.success("Saved filter removed.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Toolbar Controls Row: Filters Trigger + My Saved Filters Dropdown + Pinned Pills */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleToggleBuilder}
          className={`h-9 px-3 rounded-xl text-xs font-semibold gap-1.5 transition-all cursor-pointer ${
            builderOpen || activeRuleCount > 0
              ? "border-[#F0944D] bg-orange-50/70 text-[#C66318]"
              : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
          <span>Filters{activeRuleCount > 0 ? ` (${activeRuleCount})` : ""}</span>
        </Button>

        {/* My Saved Filters Dropdown */}
        <div className="relative" ref={savedDropdownRef}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSavedDropdownOpen((p) => !p)}
            className={`h-9 px-3 rounded-xl text-xs font-semibold gap-1.5 cursor-pointer ${
              activeSavedFilter
                ? "border-[#F0944D] bg-orange-50/70 text-[#C66318]"
                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="max-w-[160px] truncate">
              {activeSavedFilter ? activeSavedFilter.name : "My Saved Filters"}
            </span>
            <ChevronDown className="w-3.5 h-3.5 opacity-60" />
          </Button>

          {savedDropdownOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-72 rounded-2xl bg-white border border-slate-200 shadow-xl p-2 z-50">
              <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-slate-100 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  My Saved Filters
                </span>
                <span
                  className="inline-flex items-center gap-1 text-[10px] text-slate-400 font-medium"
                  title="Private — Only visible to you"
                >
                  <Lock className="w-3 h-3" />
                  Private
                </span>
              </div>

              {loadingSaved ? (
                <div className="py-5 text-center text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-1.5 text-[#F0944D]" />
                  Loading...
                </div>
              ) : savedFilters.length === 0 ? (
                <div className="py-5 px-3 text-center text-xs text-slate-400">
                  No saved filters yet. Build a filter and click &ldquo;Save as Personal Filter&rdquo;.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {savedFilters.map((sf) => {
                    const isSelected = sf.id === activeSavedFilterId;
                    return (
                      <div
                        key={sf.id}
                        onClick={() => handleSelectSavedFilter(sf)}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-orange-50 text-[#C66318] font-semibold"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Lock
                            className="w-3 h-3 text-slate-400 shrink-0"
                            aria-label="Private — Only visible to you"
                          />
                          <span className="truncate">{sf.name}</span>
                          {sf.isPinned && (
                            <Pin className="w-3 h-3 text-[#F0944D] shrink-0" />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteSavedFilter(e, sf.id)}
                          disabled={deletingId === sf.id}
                          className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                          title="Delete saved filter"
                        >
                          {deletingId === sf.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeRuleCount > 0 && (
                <div className="border-t border-slate-100 mt-1.5 pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSavedDropdownOpen(false);
                      handleClearAll();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Clear Active Filter
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pinned Quick Filter Pills */}
        {pinnedFilters.map((sf) => {
          const isSelected = sf.id === activeSavedFilterId;
          return (
            <button
              key={sf.id}
              type="button"
              onClick={() =>
                isSelected ? handleClearAll() : handleSelectSavedFilter(sf)
              }
              title="Private — Only visible to you"
              className={`h-8 px-3 rounded-full text-[11px] font-semibold border transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                isSelected
                  ? "bg-[#F0944D] text-white border-[#F0944D] shadow-xs"
                  : "bg-[#FCFAF7] text-slate-700 border-slate-200 hover:border-orange-300"
              }`}
            >
              <Lock className="w-2.5 h-2.5 opacity-75" />
              <span>{sf.name}</span>
            </button>
          );
        })}

        {activeRuleCount > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
            Reset Filters
          </button>
        )}
      </div>

      {/* Zoho-Style Dynamic Filter Builder Panel */}
      {builderOpen && (
        <div className="rounded-2xl bg-[#FCFAF7] border border-slate-200/90 p-4 shadow-xs space-y-3.5 animate-in fade-in duration-150">
          {/* Header: Match Logic Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-800">Match</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setDraftLogic("AND")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    draftLogic === "AND"
                      ? "bg-[#F0944D] text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  ALL (AND)
                </button>
                <button
                  type="button"
                  onClick={() => setDraftLogic("OR")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    draftLogic === "OR"
                      ? "bg-[#F0944D] text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  ANY (OR)
                </button>
              </div>
              <span className="text-slate-500">of the following conditions:</span>
            </div>

            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer"
              title="Close filter builder"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Condition Rows */}
          <div className="space-y-2">
            {draftConditions.length === 0 ? (
              <div className="text-xs text-slate-500 py-2">
                No conditions added. Click &ldquo;+ Add Condition&rdquo; below to start filtering.
              </div>
            ) : (
              draftConditions.map((cond, idx) => {
                const fieldDef =
                  fields.find((f) => f.key === cond.field) || fields[0];
                if (!fieldDef) return null;
                const operators = OPERATORS_BY_TYPE[fieldDef.type];
                const opDef = getOperatorDef(fieldDef.type, cond.operator);
                const selectOpts = optionsByFieldKey.get(fieldDef.key) || [];

                return (
                  <div
                    key={cond.id}
                    className="flex flex-wrap lg:flex-nowrap items-center gap-2 bg-white p-2 rounded-xl border border-slate-200/80"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 w-10 text-center shrink-0">
                      {idx === 0 ? "Where" : draftLogic}
                    </span>

                    {/* 1. Searchable Grouped Field Selector */}
                    <FieldPickerDropdown
                      fields={fields}
                      groupedFields={groupedFields}
                      value={fieldDef.key}
                      onChange={(nextKey) => handleFieldChange(cond.id, nextKey)}
                    />

                    {/* 2. Operator Selector */}
                    <select
                      value={opDef.value}
                      onChange={(e) =>
                        handleOperatorChange(cond.id, e.target.value, fieldDef.type)
                      }
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 min-w-[130px]"
                    >
                      {operators.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>

                    {/* 3. Type-Aware Value Input */}
                    {opDef.needsValue && (
                      <div className="flex-1 min-w-[180px] flex flex-wrap items-center gap-2">
                        {fieldDef.type === "select" && opDef.isMulti ? (
                          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border border-slate-200 bg-[#FCFAF7] w-full max-h-24 overflow-y-auto">
                            {selectOpts.length === 0 ? (
                              <span className="text-[11px] text-slate-400 px-2">
                                No options
                              </span>
                            ) : (
                              selectOpts.map((opt) => {
                                const selectedArr = Array.isArray(cond.value)
                                  ? cond.value
                                  : [];
                                const checked = selectedArr.some(
                                  (v) => v.toLowerCase() === opt.value.toLowerCase()
                                );
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                      const nextArr = checked
                                        ? selectedArr.filter(
                                            (v) =>
                                              v.toLowerCase() !== opt.value.toLowerCase()
                                          )
                                        : [...selectedArr, opt.value];
                                      setDraftConditions((prev) =>
                                        prev.map((c) =>
                                          c.id === cond.id ? { ...c, value: nextArr } : c
                                        )
                                      );
                                    }}
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                                      checked
                                        ? "bg-[#F0944D] text-white border-[#F0944D]"
                                        : "bg-white text-slate-700 border-slate-200 hover:border-orange-300"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        ) : fieldDef.type === "select" ? (
                          <select
                            value={typeof cond.value === "string" ? cond.value : ""}
                            onChange={(e) =>
                              setDraftConditions((prev) =>
                                prev.map((c) =>
                                  c.id === cond.id ? { ...c, value: e.target.value } : c
                                )
                              )
                            }
                            className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                          >
                            <option value="">Select value...</option>
                            {selectOpts.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : fieldDef.type === "number" ? (
                          <>
                            <Input
                              type="number"
                              value={cond.value ?? ""}
                              onChange={(e) =>
                                setDraftConditions((prev) =>
                                  prev.map((c) =>
                                    c.id === cond.id ? { ...c, value: e.target.value } : c
                                  )
                                )
                              }
                              placeholder={opDef.needsSecondValue ? "Min" : "Enter amount..."}
                              className="h-8 text-xs flex-1 min-w-[90px]"
                            />
                            {opDef.needsSecondValue && (
                              <>
                                <span className="text-[11px] text-slate-400">and</span>
                                <Input
                                  type="number"
                                  value={cond.valueTo ?? ""}
                                  onChange={(e) =>
                                    setDraftConditions((prev) =>
                                      prev.map((c) =>
                                        c.id === cond.id
                                          ? { ...c, valueTo: e.target.value }
                                          : c
                                      )
                                    )
                                  }
                                  placeholder="Max"
                                  className="h-8 text-xs flex-1 min-w-[90px]"
                                />
                              </>
                            )}
                          </>
                        ) : fieldDef.type === "date" ? (
                          <>
                            <Input
                              type="date"
                              value={typeof cond.value === "string" ? cond.value : ""}
                              onChange={(e) =>
                                setDraftConditions((prev) =>
                                  prev.map((c) =>
                                    c.id === cond.id ? { ...c, value: e.target.value } : c
                                  )
                                )
                              }
                              className="h-8 text-xs flex-1 min-w-[130px]"
                            />
                            {opDef.needsSecondValue && (
                              <>
                                <span className="text-[11px] text-slate-400">and</span>
                                <Input
                                  type="date"
                                  value={
                                    typeof cond.valueTo === "string" ? cond.valueTo : ""
                                  }
                                  onChange={(e) =>
                                    setDraftConditions((prev) =>
                                      prev.map((c) =>
                                        c.id === cond.id
                                          ? { ...c, valueTo: e.target.value }
                                          : c
                                      )
                                    )
                                  }
                                  className="h-8 text-xs flex-1 min-w-[130px]"
                                />
                              </>
                            )}
                          </>
                        ) : (
                          <Input
                            type="text"
                            value={typeof cond.value === "string" ? cond.value : ""}
                            onChange={(e) =>
                              setDraftConditions((prev) =>
                                prev.map((c) =>
                                  c.id === cond.id ? { ...c, value: e.target.value } : c
                                )
                              )
                            }
                            placeholder="Enter value..."
                            className="h-8 text-xs w-full"
                          />
                        )}
                      </div>
                    )}

                    {/* Remove Row */}
                    <button
                      type="button"
                      onClick={() => handleRemoveCondition(cond.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                      title="Remove condition"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Inline Save as Personal Filter Bar */}
          {showSaveInline && (
            <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-white border border-orange-200/80">
              <Lock
                className="w-3.5 h-3.5 text-[#F0944D] shrink-0"
                aria-label="Private — Only visible to you"
              />
              <Input
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
                placeholder="Filter view name (e.g., My BSPL Pending > 50K)"
                className="h-8 text-xs flex-1 min-w-[200px]"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinFilter}
                  onChange={(e) => setPinFilter(e.target.checked)}
                  className="accent-[#F0944D] rounded"
                />
                Pin as Quick Tab
              </label>
              <Button
                type="button"
                size="sm"
                disabled={savingFilter}
                onClick={handleSavePersonalFilter}
                className="h-8 px-3 bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold gap-1"
              >
                {savingFilter ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Check className="w-3 h-3" />
                )}
                Save Private Filter
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowSaveInline(false)}
                className="h-8 text-xs text-slate-500"
              >
                Cancel
              </Button>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddCondition}
              className="h-8 px-3 rounded-xl bg-white text-xs font-semibold text-slate-700 gap-1"
            >
              <Plus className="w-3.5 h-3.5 text-[#F0944D]" />
              Add Condition
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearAll}
                className="h-8 px-3 text-xs text-slate-500 hover:text-rose-600"
              >
                Clear All
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowSaveInline((p) => !p)}
                className="h-8 px-3 rounded-xl bg-white border-orange-200 text-[#C66318] text-xs font-semibold gap-1.5"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save as Personal Filter
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleApplyDraft}
                className="h-8 px-4 rounded-xl bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold shadow-xs"
              >
                Apply Filter
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

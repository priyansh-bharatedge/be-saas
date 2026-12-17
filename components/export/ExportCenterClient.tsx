"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  Database,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Layers,
  Loader2,
  Lock,
  Plus,
  Search,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import type { ExportDataType, ExportFieldDef } from "@/lib/export/registry";

interface PermittedModuleItem {
  key: string;
  label: string;
  product: "CRM" | "HRMS" | "SUPPORT";
  description: string;
  supportsChildExpansion: boolean;
  childRelationLabel: string | null;
  dataScope: string;
}

interface ConditionDraft {
  id: string;
  fieldKey: string;
  operator: string;
  value: string;
  valueTo: string;
}

interface SavedTemplate {
  id: string;
  name: string;
  moduleKey: string;
  scopeMode: "ALL" | "CONDITIONAL";
  conditionLogic: "AND" | "OR";
  conditions: any[];
  selectedFields: string[];
  rowExpansionMode: "SUMMARY" | "EXPAND_CHILDREN";
  fileFormat: "xlsx" | "csv" | "json" | "pdf";
  isShared: boolean;
  createdBy?: { firstName: string; lastName: string };
}

interface ExportAuditItem {
  id: string;
  moduleKey: string;
  fileFormat: string;
  rowCount: number;
  scopeApplied: string;
  fileName: string;
  createdAt: string;
  employee?: {
    firstName: string;
    lastName: string;
    workEmail: string;
    department: string;
  };
}

const OPERATORS_BY_DATA_TYPE: Record<
  ExportDataType,
  { value: string; label: string; needsValue: boolean; needsSecond?: boolean }[]
> = {
  text: [
    { value: "contains", label: "contains", needsValue: true },
    { value: "not_contains", label: "doesn't contain", needsValue: true },
    { value: "equals", label: "equals", needsValue: true },
    { value: "not_equals", label: "not equals", needsValue: true },
    { value: "starts_with", label: "starts with", needsValue: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  select: [
    { value: "is", label: "is", needsValue: true },
    { value: "is_not", label: "is not", needsValue: true },
    { value: "contains", label: "contains", needsValue: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  number: [
    { value: "eq", label: "=", needsValue: true },
    { value: "neq", label: "!=", needsValue: true },
    { value: "gt", label: ">", needsValue: true },
    { value: "gte", label: ">=", needsValue: true },
    { value: "lt", label: "<", needsValue: true },
    { value: "lte", label: "<=", needsValue: true },
    { value: "between", label: "between", needsValue: true, needsSecond: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  currency: [
    { value: "eq", label: "=", needsValue: true },
    { value: "neq", label: "!=", needsValue: true },
    { value: "gt", label: ">", needsValue: true },
    { value: "gte", label: ">=", needsValue: true },
    { value: "lt", label: "<", needsValue: true },
    { value: "lte", label: "<=", needsValue: true },
    { value: "between", label: "between", needsValue: true, needsSecond: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  date: [
    { value: "on_date", label: "on date", needsValue: true },
    { value: "before", label: "before", needsValue: true },
    { value: "after", label: "after", needsValue: true },
    { value: "between", label: "between", needsValue: true, needsSecond: true },
    { value: "today", label: "Today (IST)", needsValue: false },
    { value: "yesterday", label: "Yesterday (IST)", needsValue: false },
    { value: "this_week", label: "This Week", needsValue: false },
    { value: "this_month", label: "This Month", needsValue: false },
    { value: "last_month", label: "Last Month", needsValue: false },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  boolean: [
    { value: "is_true", label: "is Yes / True", needsValue: false },
    { value: "is_false", label: "is No / False", needsValue: false },
  ],
};

function makeCondId() {
  return `exp-cond-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface ExportCenterClientProps {
  initialModuleKey?: string;
  isSuperAdmin: boolean;
}

export function ExportCenterClient({
  initialModuleKey = "",
  isSuperAdmin,
}: ExportCenterClientProps) {
  const [activeTab, setActiveTab] = useState<"builder" | "history">("builder");
  const [modules, setModules] = useState<PermittedModuleItem[]>([]);
  const [loadingModules, setLoadingModules] = useState(true);

  const [selectedModuleKey, setSelectedModuleKey] = useState<string>(initialModuleKey);
  const [activeModuleMeta, setActiveModuleMeta] = useState<PermittedModuleItem | null>(null);
  const [fields, setFields] = useState<ExportFieldDef[]>([]);
  const [loadingSchema, setLoadingSchema] = useState(false);

  // Step 2: Scope & Conditions
  const [scopeMode, setScopeMode] = useState<"ALL" | "CONDITIONAL">("ALL");
  const [conditionLogic, setConditionLogic] = useState<"AND" | "OR">("AND");
  const [conditions, setConditions] = useState<ConditionDraft[]>([]);

  // Step 3: Columns & Expansion
  const [fieldSearch, setFieldSearch] = useState("");
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [rowExpansionMode, setRowExpansionMode] = useState<"SUMMARY" | "EXPAND_CHILDREN">("SUMMARY");

  // Step 4: Preview, Format & Templates
  const [fileFormat, setFileFormat] = useState<"xlsx" | "csv" | "json" | "pdf">("xlsx");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<{
    totalMatchingRows: number;
    appliedDataScope: string;
    truncated: boolean;
    columns: { key: string; label: string; dataType: string }[];
    previewRows: Record<string, unknown>[];
  } | null>(null);
  const [downloading, setDownloading] = useState(false);

  // Saved Templates (Strictly Personal)
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [activeTemplate, setActiveTemplate] = useState<SavedTemplate | null>(null);
  const [templateModuleOnly, setTemplateModuleOnly] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [updatingTemplate, setUpdatingTemplate] = useState(false);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const pendingTemplateRef = useRef<SavedTemplate | null>(null);

  // Export History
  const [historyLogs, setHistoryLogs] = useState<ExportAuditItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Load permitted modules
  useEffect(() => {
    setLoadingModules(true);
    fetch("/api/export/schema", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success && Array.isArray(json.modules)) {
          setModules(json.modules);
          if (initialModuleKey && json.modules.some((m: PermittedModuleItem) => m.key === initialModuleKey)) {
            setSelectedModuleKey(initialModuleKey);
          } else if (json.modules.length > 0 && !selectedModuleKey) {
            setSelectedModuleKey(json.modules[0].key);
          }
        }
      })
      .catch(() => toast.error("Failed to load permitted export modules."))
      .finally(() => setLoadingModules(false));
  }, [initialModuleKey]);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await fetch("/api/export/templates", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.success) {
        setTemplates(json.templates || []);
      }
    } catch {
      // Ignore silent load error
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/export/history", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.success) {
        setHistoryLogs(json.logs || []);
      }
    } catch {
      toast.error("Failed to load export history.");
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "history") {
      loadHistory();
    }
  }, [activeTab, loadHistory]);

  // Load schema when selectedModuleKey changes
  useEffect(() => {
    if (!selectedModuleKey) return;
    setLoadingSchema(true);
    setPreviewData(null);
    fetch(`/api/export/schema?module=${encodeURIComponent(selectedModuleKey)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        if (!json?.success) {
          toast.error(json?.error || "Failed to load module fields.");
          return;
        }
        setActiveModuleMeta(json.module);
        const flds: ExportFieldDef[] = json.fields || [];
        setFields(flds);

        const pending = pendingTemplateRef.current;
        if (pending && pending.moduleKey === selectedModuleKey) {
          pendingTemplateRef.current = null;
          setScopeMode(pending.scopeMode);
          setConditionLogic(pending.conditionLogic);
          setConditions(
            (pending.conditions || []).map((c: any) => ({
              id: makeCondId(),
              fieldKey: c.fieldKey || "",
              operator: c.operator || "contains",
              value: String(c.value ?? ""),
              valueTo: String(c.valueTo ?? ""),
            }))
          );
          const validKeySet = new Set(flds.map((x) => x.key));
          const validSavedFields = (pending.selectedFields || []).filter((k) => validKeySet.has(k));
          setSelectedFields(
            validSavedFields.length > 0
              ? validSavedFields
              : flds.filter((x) => x.defaultSelected).map((x) => x.key)
          );
          setRowExpansionMode(pending.rowExpansionMode || "SUMMARY");
          setFileFormat(pending.fileFormat || "xlsx");
          setActiveTemplate(pending);
          setTemplateNotice(`Loaded personal template: ${pending.name} — Ready to Preview or Export`);
        } else {
          const defaults = flds.filter((x) => x.defaultSelected).map((x) => x.key);
          setSelectedFields(defaults.length > 0 ? defaults : flds.slice(0, 6).map((x) => x.key));
          setConditions([]);
          setScopeMode("ALL");
          setRowExpansionMode("SUMMARY");
          setActiveTemplate(null);
          setTemplateNotice(null);
        }
      })
      .catch(() => toast.error("Failed to fetch module export schema."))
      .finally(() => setLoadingSchema(false));
  }, [selectedModuleKey]);

  const groupedFields = useMemo(() => {
    const q = fieldSearch.trim().toLowerCase();
    const groups: { label: string; items: ExportFieldDef[] }[] = [];
    const idxMap = new Map<string, number>();

    for (const fld of fields) {
      if (q && !fld.label.toLowerCase().includes(q) && !fld.group.toLowerCase().includes(q)) {
        continue;
      }
      const existing = idxMap.get(fld.group);
      if (existing !== undefined) {
        groups[existing].items.push(fld);
      } else {
        idxMap.set(fld.group, groups.length);
        groups.push({ label: fld.group, items: [fld] });
      }
    }
    return groups;
  }, [fields, fieldSearch]);

  const fieldMap = useMemo(() => new Map(fields.map((x) => [x.key, x])), [fields]);

  const hasManySelected = useMemo(
    () =>
      Boolean(activeModuleMeta?.supportsChildExpansion) &&
      selectedFields.some((k) => fieldMap.get(k)?.relationType === "hasMany"),
    [activeModuleMeta, selectedFields, fieldMap]
  );

  const handleAddCondition = () => {
    const first = fields.find((x) => x.filterable);
    if (!first) return;
    setConditions((prev) => [
      ...prev,
      {
        id: makeCondId(),
        fieldKey: first.key,
        operator: OPERATORS_BY_DATA_TYPE[first.dataType][0].value,
        value: "",
        valueTo: "",
      },
    ]);
  };

  const toggleFieldSelection = (key: string) => {
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const moveSelectedField = (idx: number, dir: -1 | 1) => {
    setSelectedFields((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const buildPayload = () => ({
    moduleKey: selectedModuleKey,
    scopeMode,
    conditionLogic,
    conditions:
      scopeMode === "CONDITIONAL"
        ? conditions.map((c) => ({
            fieldKey: c.fieldKey,
            operator: c.operator,
            value: c.value,
            valueTo: c.valueTo,
          }))
        : [],
    selectedFields,
    rowExpansionMode,
    fileFormat,
  });

  const handlePreview = async () => {
    if (!selectedModuleKey || selectedFields.length === 0) {
      toast.error("Select at least one column before previewing.");
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await fetch("/api/export/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Preview failed.");
        return;
      }
      setPreviewData(json);
    } catch {
      toast.error("Network error running export preview.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async () => {
    if (!selectedModuleKey || selectedFields.length === 0) {
      toast.error("Select at least one column to export.");
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch("/api/export/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast.error(json.error || "Failed to generate export file.");
        return;
      }

      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") || "";
      const match = disp.match(/filename="([^"]+)"/);
      const fileName = match?.[1] || `BE_${selectedModuleKey}_Export.${fileFormat}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Exported ${res.headers.get("X-Export-Row-Count") || ""} rows (${fileName})`);
    } catch {
      toast.error("Network error downloading export.");
    } finally {
      setDownloading(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateName.trim()) {
      toast.error("Enter a template name.");
      return;
    }
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/export/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: templateName.trim(),
          ...buildPayload(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to save template.");
        return;
      }
      toast.success(`Saved personal template "${templateName.trim()}"`);
      setTemplateName("");
      setShowSaveTemplate(false);
      if (json.template) {
        setActiveTemplate(json.template);
        setTemplateNotice(`Saved personal template: ${json.template.name}`);
      }
      loadTemplates();
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleUpdateTemplate = async () => {
    if (!activeTemplate) return;
    setUpdatingTemplate(true);
    try {
      const res = await fetch(`/api/export/templates/${activeTemplate.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to update template.");
        return;
      }
      toast.success(`Updated personal template "${activeTemplate.name}"`);
      setActiveTemplate(json.template);
      loadTemplates();
    } finally {
      setUpdatingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (e: React.MouseEvent, tpl: SavedTemplate) => {
    e.stopPropagation();
    setDeletingTemplateId(tpl.id);
    try {
      const res = await fetch(`/api/export/templates/${tpl.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to delete template.");
        return;
      }
      toast.success(`Deleted template "${tpl.name}"`);
      if (activeTemplate?.id === tpl.id) {
        setActiveTemplate(null);
        setTemplateNotice(null);
      }
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
    } finally {
      setDeletingTemplateId(null);
    }
  };

  const applyTemplate = (tpl: SavedTemplate) => {
    const isPermitted = modules.some((m) => m.key === tpl.moduleKey);
    if (!isPermitted) {
      setTemplateNotice(
        `Permission revoked: You no longer have export access for "${tpl.moduleKey.replace(/_/g, " ")}".`
      );
      toast.error(`Export permission for "${tpl.moduleKey}" is no longer enabled.`);
      return;
    }

    if (selectedModuleKey === tpl.moduleKey) {
      setScopeMode(tpl.scopeMode);
      setConditionLogic(tpl.conditionLogic);
      setConditions(
        (tpl.conditions || []).map((c: any) => ({
          id: makeCondId(),
          fieldKey: c.fieldKey || "",
          operator: c.operator || "contains",
          value: String(c.value ?? ""),
          valueTo: String(c.valueTo ?? ""),
        }))
      );
      const validKeySet = new Set(fields.map((x) => x.key));
      const validSavedFields = (tpl.selectedFields || []).filter((k) => validKeySet.has(k));
      if (validSavedFields.length > 0) {
        setSelectedFields(validSavedFields);
      }
      setRowExpansionMode(tpl.rowExpansionMode || "SUMMARY");
      setFileFormat(tpl.fileFormat || "xlsx");
      setActiveTemplate(tpl);
      setTemplateNotice(`Loaded personal template: ${tpl.name} — Ready to Preview or Export`);
      toast.success(`Loaded personal template: ${tpl.name}`);
      return;
    }

    pendingTemplateRef.current = tpl;
    setSelectedModuleKey(tpl.moduleKey);
    toast.success(`Loading personal template: ${tpl.name}`);
  };

  const visibleTemplates = useMemo(() => {
    if (!templateModuleOnly || !selectedModuleKey) return templates;
    return templates.filter((t) => t.moduleKey === selectedModuleKey);
  }, [templates, templateModuleOnly, selectedModuleKey]);

  const modulesByProduct = useMemo(() => {
    const map: Record<"CRM" | "HRMS" | "SUPPORT", PermittedModuleItem[]> = {
      CRM: [],
      HRMS: [],
      SUPPORT: [],
    };
    for (const m of modules) {
      map[m.product].push(m);
    }
    return map;
  }, [modules]);

  return (
    <div className="space-y-5">
      {/* Top Bar: Builder vs History + Saved Templates */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white/80 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("builder")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === "builder"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-[#FCFAF7] text-slate-600 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Custom Export Builder
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === "history"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-[#FCFAF7] text-slate-600 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Export History
          </button>
        </div>
      </div>

      {activeTab === "history" ? (
        <Card className="bg-white/85 dark:bg-slate-900/75 border-slate-200/80 shadow-xs">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isSuperAdmin ? "Organization Export Audit Log" : "My Export History"}
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadHistory}
                disabled={loadingHistory}
                className="h-8 text-xs rounded-xl"
              >
                {loadingHistory ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                Refresh
              </Button>
            </div>

            {loadingHistory ? (
              <div className="py-12 text-center text-xs text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#F0944D]" />
                Loading export audit logs...
              </div>
            ) : historyLogs.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                No exports recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Date &amp; Time (IST)</th>
                      <th className="py-2.5 px-3">Exported By</th>
                      <th className="py-2.5 px-3">Module</th>
                      <th className="py-2.5 px-3">Format</th>
                      <th className="py-2.5 px-3">Rows</th>
                      <th className="py-2.5 px-3">Scope</th>
                      <th className="py-2.5 px-3">Filename</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                          {new Date(log.createdAt).toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                          })}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          {log.employee
                            ? `${log.employee.firstName} ${log.employee.lastName}`
                            : "User"}
                        </td>
                        <td className="py-2.5 px-3 font-semibold uppercase text-slate-700">
                          {log.moduleKey.replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant="outline" className="uppercase text-[10px]">
                            .{log.fileFormat}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">
                          {log.rowCount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant="outline" className="text-[10px]">
                            {log.scopeApplied}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                          {log.fileName}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : loadingModules ? (
        <div className="py-16 text-center text-xs text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#F0944D]" />
          Loading permitted export modules...
        </div>
      ) : modules.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white border border-rose-200 text-center space-y-2">
          <p className="text-sm font-bold text-rose-700">No Exportable Modules Permitted</p>
          <p className="text-xs text-slate-500">
            You have Export Center access, but no individual module has canExport enabled for your account. Ask Super Admin to grant export permission on a module in Permissions Manager.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* MY SAVED PERSONAL TEMPLATES BAR */}
          <Card className="bg-white/85 dark:bg-slate-900/75 border-slate-200/80 shadow-xs">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bookmark className="w-4 h-4 text-[#F0944D]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white">
                    My Saved Templates ({templates.length})
                  </h3>
                  <span
                    title="Private — Only visible to you"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold"
                  >
                    <Lock className="w-2.5 h-2.5" />
                    Private — Only visible to you
                  </span>
                </div>

                {selectedModuleKey && templates.length > 0 && (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-[#FCFAF7] p-0.5">
                    <button
                      type="button"
                      onClick={() => setTemplateModuleOnly(false)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        !templateModuleOnly
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      All ({templates.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateModuleOnly(true)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        templateModuleOnly
                          ? "bg-[#F0944D] text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Current Module
                    </button>
                  </div>
                )}
              </div>

              {templateNotice && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-orange-50/80 border border-orange-200 text-xs text-[#C66318] font-medium">
                  <span>{templateNotice}</span>
                  <button
                    type="button"
                    onClick={() => setTemplateNotice(null)}
                    className="p-0.5 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {visibleTemplates.length === 0 ? (
                <p className="text-xs text-slate-400">
                  {templates.length === 0
                    ? 'No personal templates saved yet. Configure Steps 1–4 below and click "Save as Personal Template".'
                    : "No saved templates for the currently selected module."}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {visibleTemplates.map((tpl) => {
                    const isLoaded = activeTemplate?.id === tpl.id;
                    const modLabel =
                      modules.find((m) => m.key === tpl.moduleKey)?.label ||
                      tpl.moduleKey.replace(/_/g, " ");
                    return (
                      <div
                        key={tpl.id}
                        onClick={() => applyTemplate(tpl)}
                        className={`group inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs transition-all cursor-pointer ${
                          isLoaded
                            ? "border-[#F0944D] bg-orange-50/80 ring-1 ring-[#F0944D]/30"
                            : "border-slate-200 bg-[#FCFAF7] hover:border-[#F0944D]/60 hover:bg-white"
                        }`}
                      >
                        <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-slate-900">{tpl.name}</span>
                        <Badge variant="outline" className="text-[10px] bg-white">
                          {modLabel}
                        </Badge>
                        <span className="text-[10px] text-slate-500">
                          {tpl.selectedFields?.length || 0} cols
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] uppercase bg-slate-100 text-slate-700"
                        >
                          {tpl.fileFormat}
                        </Badge>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteTemplate(e, tpl)}
                          disabled={deletingTemplateId === tpl.id}
                          title="Delete personal template"
                          className="ml-0.5 p-1 rounded-md text-slate-400 opacity-70 group-hover:opacity-100 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          {deletingTemplateId === tpl.id ? (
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
            </CardContent>
          </Card>

          {/* STEP 1: SELECT MODULE */}
          <Card className="bg-white/85 dark:bg-slate-900/75 border-slate-200/80 shadow-xs">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#F0944D] text-white text-xs font-bold flex items-center justify-center">
                    1
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Select Module to Export
                  </h3>
                </div>
                {activeModuleMeta && (
                  <Badge variant="outline" className="text-[11px] gap-1 bg-[#EBF3F6] text-[#274854]">
                    <Shield className="w-3 h-3" />
                    Scope: {activeModuleMeta.dataScope}
                  </Badge>
                )}
              </div>

              {(["CRM", "HRMS", "SUPPORT"] as const).map((prod) => {
                const list = modulesByProduct[prod];
                if (list.length === 0) return null;
                return (
                  <div key={prod} className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {prod === "SUPPORT" ? "Support Desk" : prod}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {list.map((m) => {
                        const isSelected = m.key === selectedModuleKey;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => setSelectedModuleKey(m.key)}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? "border-[#F0944D] bg-orange-50/70 ring-1 ring-[#F0944D]/40"
                                : "border-slate-200/80 bg-[#FCFAF7] hover:border-slate-300"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">{m.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#F0944D]" />}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                              {m.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {loadingSchema ? (
            <div className="py-12 text-center text-xs text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#F0944D]" />
              Discovering primary, custom, and related fields...
            </div>
          ) : (
            <>
              {/* STEP 2: SCOPE & DYNAMIC CONDITIONS */}
              <Card className="bg-white/85 dark:bg-slate-900/75 border-slate-200/80 shadow-xs">
                <CardContent className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[#F0944D] text-white text-xs font-bold flex items-center justify-center">
                        2
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Export Scope &amp; Dynamic Conditions
                      </h3>
                    </div>

                    <div className="inline-flex rounded-xl border border-slate-200 bg-[#FCFAF7] p-1">
                      <button
                        type="button"
                        onClick={() => setScopeMode("ALL")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          scopeMode === "ALL"
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        All Accessible Records
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScopeMode("CONDITIONAL");
                          if (conditions.length === 0) handleAddCondition();
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          scopeMode === "CONDITIONAL"
                            ? "bg-[#F0944D] text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Filter Based on Conditions
                      </button>
                    </div>
                  </div>

                  {scopeMode === "CONDITIONAL" && (
                    <div className="rounded-xl bg-[#FCFAF7] border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-bold text-slate-700">Match</span>
                          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                            {(["AND", "OR"] as const).map((lg) => (
                              <button
                                key={lg}
                                type="button"
                                onClick={() => setConditionLogic(lg)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                                  conditionLogic === lg
                                    ? "bg-[#F0944D] text-white"
                                    : "text-slate-600"
                                }`}
                              >
                                {lg === "AND" ? "ALL (AND)" : "ANY (OR)"}
                              </button>
                            ))}
                          </div>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAddCondition}
                          className="h-8 text-xs gap-1 rounded-lg"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Condition
                        </Button>
                      </div>

                      <div className="space-y-2">
                        {conditions.map((cond, idx) => {
                          const fld = fieldMap.get(cond.fieldKey) || fields[0];
                          if (!fld) return null;
                          const ops = OPERATORS_BY_DATA_TYPE[fld.dataType];
                          const opDef = ops.find((o) => o.value === cond.operator) || ops[0];

                          return (
                            <div
                              key={cond.id}
                              className="flex flex-wrap lg:flex-nowrap items-center gap-2 bg-white p-2 rounded-xl border border-slate-200"
                            >
                              <span className="text-[10px] font-bold uppercase text-slate-400 w-12 text-center shrink-0">
                                {idx === 0 ? "Where" : conditionLogic}
                              </span>

                              <select
                                value={fld.key}
                                onChange={(e) => {
                                  const nextFld = fieldMap.get(e.target.value);
                                  if (!nextFld) return;
                                  setConditions((prev) =>
                                    prev.map((c) =>
                                      c.id === cond.id
                                        ? {
                                            ...c,
                                            fieldKey: nextFld.key,
                                            operator: OPERATORS_BY_DATA_TYPE[nextFld.dataType][0].value,
                                            value: "",
                                            valueTo: "",
                                          }
                                        : c
                                    )
                                  );
                                }}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-[#FCFAF7] text-xs font-semibold text-slate-800 min-w-[200px]"
                              >
                                {groupedFields.map((grp) => (
                                  <optgroup key={grp.label} label={grp.label}>
                                    {grp.items
                                      .filter((x) => x.filterable)
                                      .map((item) => (
                                        <option key={item.key} value={item.key}>
                                          {item.label}
                                        </option>
                                      ))}
                                  </optgroup>
                                ))}
                              </select>

                              <select
                                value={opDef.value}
                                onChange={(e) =>
                                  setConditions((prev) =>
                                    prev.map((c) =>
                                      c.id === cond.id ? { ...c, operator: e.target.value } : c
                                    )
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 min-w-[130px]"
                              >
                                {ops.map((op) => (
                                  <option key={op.value} value={op.value}>
                                    {op.label}
                                  </option>
                                ))}
                              </select>

                              {opDef.needsValue && (
                                <div className="flex-1 min-w-[180px] flex items-center gap-2">
                                  {fld.dataType === "select" && fld.options?.length ? (
                                    <select
                                      value={cond.value}
                                      onChange={(e) =>
                                        setConditions((prev) =>
                                          prev.map((c) =>
                                            c.id === cond.id ? { ...c, value: e.target.value } : c
                                          )
                                        )
                                      }
                                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                                    >
                                      <option value="">Select value...</option>
                                      {fld.options.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <>
                                      <Input
                                        type={
                                          fld.dataType === "date"
                                            ? "date"
                                            : fld.dataType === "number" || fld.dataType === "currency"
                                            ? "number"
                                            : "text"
                                        }
                                        value={cond.value}
                                        onChange={(e) =>
                                          setConditions((prev) =>
                                            prev.map((c) =>
                                              c.id === cond.id ? { ...c, value: e.target.value } : c
                                            )
                                          )
                                        }
                                        placeholder="Enter value..."
                                        className="h-8 text-xs"
                                      />
                                      {opDef.needsSecond && (
                                        <Input
                                          type={fld.dataType === "date" ? "date" : "number"}
                                          value={cond.valueTo}
                                          onChange={(e) =>
                                            setConditions((prev) =>
                                              prev.map((c) =>
                                                c.id === cond.id
                                                  ? { ...c, valueTo: e.target.value }
                                                  : c
                                              )
                                            )
                                          }
                                          placeholder="To..."
                                          className="h-8 text-xs"
                                        />
                                      )}
                                    </>
                                  )}
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  setConditions((prev) => prev.filter((c) => c.id !== cond.id))
                                }
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* STEP 3: SELECT & ORDER EXPORT COLUMNS */}
              <Card className="bg-white/85 dark:bg-slate-900/75 border-slate-200/80 shadow-xs">
                <CardContent className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[#F0944D] text-white text-xs font-bold flex items-center justify-center">
                        3
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Select &amp; Order Export Columns ({selectedFields.length} selected)
                      </h3>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative w-56">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <Input
                          value={fieldSearch}
                          onChange={(e) => setFieldSearch(e.target.value)}
                          placeholder="Search fields..."
                          className="h-8 pl-8 text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedFields([])}
                        className="h-8 text-xs"
                      >
                        Clear All
                      </Button>
                    </div>
                  </div>

                  {hasManySelected && (
                    <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-amber-900">
                        <span className="font-bold">1-to-Many Related Fields Selected:</span> Choose how{" "}
                        {activeModuleMeta?.childRelationLabel || "child rows"} should be exported.
                      </div>
                      <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() => setRowExpansionMode("SUMMARY")}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            rowExpansionMode === "SUMMARY"
                              ? "bg-[#F0944D] text-white"
                              : "text-slate-600"
                          }`}
                        >
                          One Row per Parent (Summary)
                        </button>
                        <button
                          type="button"
                          onClick={() => setRowExpansionMode("EXPAND_CHILDREN")}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            rowExpansionMode === "EXPAND_CHILDREN"
                              ? "bg-[#F0944D] text-white"
                              : "text-slate-600"
                          }`}
                        >
                          Expand Child Rows
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    {/* Left: Grouped Checkboxes */}
                    <div className="lg:col-span-8 max-h-80 overflow-y-auto pr-1 space-y-4">
                      {groupedFields.map((grp) => (
                        <div key={grp.label} className="space-y-2">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-1">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              {grp.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const keys = grp.items.map((i) => i.key);
                                setSelectedFields((prev) => Array.from(new Set([...prev, ...keys])));
                              }}
                              className="text-[11px] font-semibold text-[#C66318] hover:underline cursor-pointer"
                            >
                              Select All in Group
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                            {grp.items.map((fld) => {
                              const checked = selectedFields.includes(fld.key);
                              return (
                                <label
                                  key={fld.key}
                                  className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                    checked
                                      ? "border-[#F0944D]/60 bg-orange-50/50 text-slate-900 font-medium"
                                      : "border-slate-200/70 bg-white text-slate-700 hover:bg-slate-50"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleFieldSelection(fld.key)}
                                    className="rounded border-slate-300 text-[#F0944D]"
                                  />
                                  <span className="truncate">{fld.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Right: Selected Order */}
                    <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-[#FCFAF7] p-3 flex flex-col max-h-80">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                        Column Export Order
                      </span>
                      <div className="flex-1 overflow-y-auto space-y-1.5">
                        {selectedFields.length === 0 ? (
                          <p className="text-xs text-slate-400 py-8 text-center">
                            No columns selected.
                          </p>
                        ) : (
                          selectedFields.map((key, idx) => {
                            const fld = fieldMap.get(key);
                            return (
                              <div
                                key={key}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/80 text-xs"
                              >
                                <span className="truncate font-medium text-slate-800">
                                  {idx + 1}. {fld?.label || key}
                                </span>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => moveSelectedField(idx, -1)}
                                    disabled={idx === 0}
                                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveSelectedField(idx, 1)}
                                    disabled={idx === selectedFields.length - 1}
                                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleFieldSelection(key)}
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* STEP 4: LIVE PREVIEW, FORMAT & DOWNLOAD */}
              <Card className="bg-white/85 dark:bg-slate-900/75 border-slate-200/80 shadow-xs">
                <CardContent className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[#F0944D] text-white text-xs font-bold flex items-center justify-center">
                        4
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Live Preview, Format &amp; Download
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handlePreview}
                        disabled={previewLoading || selectedFields.length === 0}
                        className="h-9 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
                      >
                        {previewLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        Preview Matching Data
                      </Button>

                      {activeTemplate && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleUpdateTemplate}
                          disabled={updatingTemplate || selectedFields.length === 0}
                          className="h-9 text-xs font-semibold gap-1.5 rounded-xl border-[#F0944D] text-[#C66318] hover:bg-orange-50 cursor-pointer"
                        >
                          {updatingTemplate ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          Update Template
                        </Button>
                      )}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowSaveTemplate((p) => !p)}
                        className="h-9 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        {activeTemplate ? "Save as New" : "Save as Personal Template"}
                      </Button>

                      <Button
                        type="button"
                        onClick={handleDownload}
                        disabled={downloading || selectedFields.length === 0}
                        className="h-9 px-4 text-xs font-bold gap-1.5 rounded-xl bg-[#F0944D] hover:bg-[#d87c35] text-white cursor-pointer"
                      >
                        {downloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        Export &amp; Download (.{fileFormat})
                      </Button>
                    </div>
                  </div>

                  {showSaveTemplate && (
                    <div className="flex items-center gap-2 p-3 rounded-xl bg-[#FCFAF7] border border-slate-200">
                      <Input
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder="Template name (e.g., Monthly Gujarat MSME Deals)..."
                        className="h-8 text-xs max-w-sm"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSaveTemplate}
                        disabled={savingTemplate}
                        className="h-8 text-xs bg-slate-900 text-white"
                      >
                        {savingTemplate ? "Saving..." : "Save Template"}
                      </Button>
                    </div>
                  )}

                  {/* Format Selector Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      { key: "xlsx" as const, label: "Excel (.xlsx)", desc: "Styled sheets + metadata", Icon: FileSpreadsheet },
                      { key: "csv" as const, label: "CSV (.csv)", desc: "UTF-8 BOM for Excel", Icon: FileText },
                      { key: "json" as const, label: "JSON (.json)", desc: "Structured API array", Icon: FileJson },
                      { key: "pdf" as const, label: "PDF (.pdf)", desc: "Concise landscape (≤500 rows)", Icon: FileText },
                    ].map((fmt) => {
                      const active = fileFormat === fmt.key;
                      return (
                        <button
                          key={fmt.key}
                          type="button"
                          onClick={() => setFileFormat(fmt.key)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            active
                              ? "border-[#F0944D] bg-orange-50/70"
                              : "border-slate-200 bg-[#FCFAF7] hover:border-slate-300"
                          }`}
                        >
                          <fmt.Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#F0944D]" : "text-slate-500"}`} />
                          <div>
                            <div className="text-xs font-bold text-slate-900">{fmt.label}</div>
                            <div className="text-[10px] text-slate-500">{fmt.desc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {fileFormat === "pdf" && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                      PDF exports support up to 500 rows and 12 columns in landscape A4. Use Excel (.xlsx) or CSV (.csv) for full datasets.
                    </p>
                  )}

                  {/* Preview Table */}
                  {previewData && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                            {previewData.totalMatchingRows.toLocaleString("en-IN")} Matching Rows
                          </Badge>
                          <Badge variant="outline">Scope: {previewData.appliedDataScope}</Badge>
                          {previewData.truncated && (
                            <Badge variant="outline" className="text-amber-700 border-amber-300">
                              Capped at 25,000 rows
                            </Badge>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          Showing first {previewData.previewRows.length} rows
                        </span>
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                              {previewData.columns.map((c) => (
                                <th key={c.key} className="py-2 px-3 whitespace-nowrap">
                                  {c.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {previewData.previewRows.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={previewData.columns.length}
                                  className="py-8 text-center text-slate-400"
                                >
                                  No records match the selected conditions.
                                </td>
                              </tr>
                            ) : (
                              previewData.previewRows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-slate-50/60">
                                  {previewData.columns.map((c) => (
                                    <td key={c.key} className="py-2 px-3 whitespace-nowrap text-slate-700">
                                      {row[c.key] === null || row[c.key] === undefined || row[c.key] === ""
                                        ? "—"
                                        : c.dataType === "currency" && typeof row[c.key] === "number"
                                        ? `₹${Number(row[c.key]).toLocaleString("en-IN")}`
                                        : String(row[c.key])}
                                    </td>
                                  ))}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  );
}

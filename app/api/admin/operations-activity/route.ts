import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  buildExecutiveScopeFilters,
  requireDashboardAccess,
  resolveExecutiveScopeEmployeeIds,
} from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import {
  AGEING_BUCKETS,
  DAILY_REPORT_SUBSECTIONS,
  DailyReportDetailChip,
  DailyReportEntry,
  getAgeingBucketForDays,
  isStagePendingForTeam,
  normalizeOperationsTeamType,
  OperationsActivityPayload,
  OperationsTeamType,
  SerializedOpActivityRecord,
  TEAM_STAGES_MAP,
  WORKFLOW_SECTION_LABELS,
} from "@/lib/admin/operations-activity-config";

export const dynamic = "force-dynamic";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toIstDateStr(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function diffIstDays(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split("-").map(Number);
  const [ty, tm, td] = toDateStr.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.round((toUtc - fromUtc) / 86_400_000));
}

function teamTypeWhereValues(teamType: OperationsTeamType): string[] {
  if (teamType === "Certification") {
    return ["Certification", "Certificate"];
  }
  return [teamType];
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const access = await requireDashboardAccess(user, "super_admin_command");
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const scope = buildExecutiveScopeFilters(
      await resolveExecutiveScopeEmployeeIds(user, access.dataScope)
    );

    const { searchParams } = new URL(req.url);
    const teamType = normalizeOperationsTeamType(searchParams.get("teamType"));
    const employeeSearch = (searchParams.get("employeeSearch") || "").trim();
    const stageScope = searchParams.get("stageScope") === "active" ? "active" : "all";
    const stageFrom = (searchParams.get("stageFrom") || "").trim();
    const stageTo = (searchParams.get("stageTo") || "").trim();
    const ageingFrom = (searchParams.get("ageingFrom") || "").trim();
    const ageingTo = (searchParams.get("ageingTo") || "").trim();

    const teamVariants = teamTypeWhereValues(teamType);

    const rawOps = await db.internalOperation.findMany({
      where: scope
        ? {
            AND: [
              {
                OR: teamVariants.map((tv) => ({
                  teamType: { equals: tv, mode: "insensitive" as const },
                })),
              },
              scope.operation,
            ],
          }
        : {
            OR: teamVariants.map((tv) => ({
              teamType: { equals: tv, mode: "insensitive" as const },
            })),
          },
      select: {
        id: true,
        operationNumber: true,
        dealId: true,
        serviceName: true,
        teamType: true,
        stage: true,
        internalStage: true,
        status: true,
        projectAssignDate: true,
        workflowData: true,
        createdAt: true,
        updatedAt: true,
        deal: {
          select: {
            dealNumber: true,
            companyName: true,
            contactName: true,
          },
        },
        assignedTl: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
          },
        },
        assignedTm: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
          },
        },
      },
      orderBy: [{ projectAssignDate: "desc" }, { createdAt: "desc" }],
    });

    const todayIstStr = toIstDateStr(new Date());

    // Serialize all records for selected teamType
    const allTeamRecords: SerializedOpActivityRecord[] = rawOps.map((op) => {
      const assignRefDate = op.projectAssignDate || op.createdAt;
      const assignDateStr = toIstDateStr(assignRefDate);
      const ageingDays = diffIstDays(assignDateStr, todayIstStr);
      const ageingBucket = getAgeingBucketForDays(ageingDays);

      const operationStage = (op.internalStage || "").trim() || "Document pending from client";
      const isPending = isStagePendingForTeam(teamType, operationStage);
      const upperStatus = (op.status || "").toUpperCase();
      const isActiveCase =
        upperStatus !== "COMPLETED" &&
        upperStatus !== "CANCELLED";

      const tlName = op.assignedTl
        ? `${op.assignedTl.firstName} ${op.assignedTl.lastName}`.trim()
        : "Unassigned TL";
      const tmName = op.assignedTm
        ? `${op.assignedTm.firstName} ${op.assignedTm.lastName}`.trim()
        : "Unassigned TM";

      return {
        id: op.id,
        operationNumber: op.operationNumber,
        dealId: op.dealId,
        dealNumber: op.deal?.dealNumber || "",
        companyName: op.deal?.companyName || "Unknown Company",
        clientName: op.deal?.contactName || "",
        serviceName: op.serviceName || "Unassigned Scheme",
        teamType,
        operationStage,
        status: op.status,
        isPending,
        isActiveCase,
        tlId: op.assignedTl?.id || "__UNASSIGNED_TL__",
        tlName,
        tlEmployeeId: op.assignedTl?.employeeId || "",
        tmId: op.assignedTm?.id || "__UNASSIGNED_TM__",
        tmName,
        tmEmployeeId: op.assignedTm?.employeeId || "",
        projectAssignDate: assignDateStr,
        ageingDays,
        ageingBucketKey: ageingBucket.key,
      };
    });

    // Apply global Employee Search (TL or TM name / employeeId)
    const searchLower = employeeSearch.toLowerCase();
    const filteredRecords = searchLower
      ? allTeamRecords.filter(
          (r) =>
            r.tlName.toLowerCase().includes(searchLower) ||
            r.tmName.toLowerCase().includes(searchLower) ||
            r.tlEmployeeId.toLowerCase().includes(searchLower) ||
            r.tmEmployeeId.toLowerCase().includes(searchLower)
        )
      : allTeamRecords;

    // 1. Top 4 KPI Cards
    const distinctTls = new Set<string>();
    const distinctTms = new Set<string>();
    let totalActiveCases = 0;
    let totalPendingCases = 0;

    for (const r of filteredRecords) {
      if (r.isActiveCase) totalActiveCases++;
      if (r.isPending) totalPendingCases++;
      if (r.tlId !== "__UNASSIGNED_TL__") distinctTls.add(r.tlId);
      if (r.tmId !== "__UNASSIGNED_TM__") distinctTms.add(r.tmId);
    }

    // 2. Section 1: Stage-Wise Counts (filtered by stageScope + stageFrom/stageTo)
    const stageScopedRecords = filteredRecords.filter((r) => {
      if (stageScope === "active" && !r.isPending) return false;
      if (stageFrom && r.projectAssignDate < stageFrom) return false;
      if (stageTo && r.projectAssignDate > stageTo) return false;
      return true;
    });

    const canonicalStages = TEAM_STAGES_MAP[teamType];
    const canonicalLowerMap = new Map<string, string>(
      canonicalStages.map((s) => [s.toLowerCase(), s])
    );
    const stageCounter = new Map<string, number>(canonicalStages.map((s) => [s, 0]));

    for (const r of stageScopedRecords) {
      const matchedCanonical = canonicalLowerMap.get(r.operationStage.toLowerCase());
      const key = matchedCanonical || r.operationStage;
      stageCounter.set(key, (stageCounter.get(key) || 0) + 1);
    }

    const stageCounts = Array.from(stageCounter.entries()).map(([stage, count]) => ({
      stage,
      count,
      isPendingStage: isStagePendingForTeam(teamType, stage),
    }));

    // 3. Section 2: Ageing Counts (filtered by ageingFrom/ageingTo)
    const ageingScopedRecords = filteredRecords.filter((r) => {
      if (ageingFrom && r.projectAssignDate < ageingFrom) return false;
      if (ageingTo && r.projectAssignDate > ageingTo) return false;
      return true;
    });

    const ageingBucketCounter = new Map<string, number>(
      AGEING_BUCKETS.map((b) => [b.key, 0])
    );
    for (const r of ageingScopedRecords) {
      ageingBucketCounter.set(
        r.ageingBucketKey,
        (ageingBucketCounter.get(r.ageingBucketKey) || 0) + 1
      );
    }

    const ageingBuckets = AGEING_BUCKETS.map((b) => ({
      key: b.key,
      label: b.label,
      severity: b.severity,
      count: ageingBucketCounter.get(b.key) || 0,
    }));

    // 4. Section 3: Pending Cases by Employee (Hierarchical TL -> TM)
    const pendingRecords = filteredRecords.filter((r) => r.isPending);
    const tlGroupMap = new Map<
      string,
      {
        tlId: string;
        tlName: string;
        tlEmployeeId: string;
        pendingCount: number;
        tmMap: Map<string, { tmId: string; tmName: string; tmEmployeeId: string; pendingCount: number }>;
      }
    >();

    for (const r of pendingRecords) {
      let tlEntry = tlGroupMap.get(r.tlId);
      if (!tlEntry) {
        tlEntry = {
          tlId: r.tlId,
          tlName: r.tlName,
          tlEmployeeId: r.tlEmployeeId,
          pendingCount: 0,
          tmMap: new Map(),
        };
        tlGroupMap.set(r.tlId, tlEntry);
      }
      tlEntry.pendingCount++;

      let tmEntry = tlEntry.tmMap.get(r.tmId);
      if (!tmEntry) {
        tmEntry = {
          tmId: r.tmId,
          tmName: r.tmName,
          tmEmployeeId: r.tmEmployeeId,
          pendingCount: 0,
        };
        tlEntry.tmMap.set(r.tmId, tmEntry);
      }
      tmEntry.pendingCount++;
    }

    const pendingGroups = Array.from(tlGroupMap.values())
      .map((g) => ({
        tlId: g.tlId,
        tlName: g.tlName,
        tlEmployeeId: g.tlEmployeeId,
        pendingCount: g.pendingCount,
        teamMembers: Array.from(g.tmMap.values()).sort(
          (a, b) => b.pendingCount - a.pendingCount || a.tmName.localeCompare(b.tmName)
        ),
      }))
      .sort((a, b) => {
        if (a.tlId === "__UNASSIGNED_TL__") return -1;
        if (b.tlId === "__UNASSIGNED_TL__") return 1;
        return b.pendingCount - a.pendingCount || a.tlName.localeCompare(b.tlName);
      });

    // 5. Section 4: Ageing Count Team Member Wise Matrix (TL grouped with reporting TMs)
    const matrixTlMap = new Map<
      string,
      {
        tlId: string;
        tlName: string;
        tmMap: Map<string, { cellKey: string; tmId: string; tmName: string }>;
      }
    >();

    for (const r of ageingScopedRecords) {
      let tlGroup = matrixTlMap.get(r.tlId);
      if (!tlGroup) {
        tlGroup = {
          tlId: r.tlId,
          tlName: r.tlName,
          tmMap: new Map(),
        };
        matrixTlMap.set(r.tlId, tlGroup);
      }
      const cellKey = `${r.tlId}::${r.tmId}`;
      if (!tlGroup.tmMap.has(cellKey)) {
        tlGroup.tmMap.set(cellKey, {
          cellKey,
          tmId: r.tmId,
          tmName: r.tmName,
        });
      }
    }

    const matrixTlGroups = Array.from(matrixTlMap.values())
      .map((g) => ({
        tlId: g.tlId,
        tlName: g.tlName,
        teamMembers: Array.from(g.tmMap.values()).sort((a, b) =>
          a.tmName.localeCompare(b.tmName)
        ),
      }))
      .sort((a, b) => {
        if (a.tlId === "__UNASSIGNED_TL__") return -1;
        if (b.tlId === "__UNASSIGNED_TL__") return 1;
        return a.tlName.localeCompare(b.tlName);
      });

    const columnTotals: Record<string, number> = {};
    for (const g of matrixTlGroups) {
      for (const tm of g.teamMembers) {
        columnTotals[tm.cellKey] = 0;
      }
    }

    const matrixRows = AGEING_BUCKETS.map((b) => {
      const cells: Record<string, number> = {};
      let rowTotal = 0;
      for (const g of matrixTlGroups) {
        for (const tm of g.teamMembers) {
          cells[tm.cellKey] = 0;
        }
      }
      for (const r of ageingScopedRecords) {
        if (r.ageingBucketKey !== b.key) continue;
        const cellKey = `${r.tlId}::${r.tmId}`;
        cells[cellKey] = (cells[cellKey] || 0) + 1;
        columnTotals[cellKey] = (columnTotals[cellKey] || 0) + 1;
        rowTotal++;
      }
      return {
        bucketKey: b.key,
        label: b.label,
        severity: b.severity,
        cells,
        rowTotal,
      };
    });

    const grandTotal = matrixRows.reduce((acc, row) => acc + row.rowTotal, 0);

    // 6. Section 5: All-Over Pending Cases Scheme-Wise (Case-insensitive grouping + exact Stage rules)
    const schemeMap = new Map<
      string,
      {
        schemeKey: string;
        schemeName: string;
        completedCount: number;
        pendingCount: number;
        totalCount: number;
      }
    >();

    for (const r of filteredRecords) {
      const rawName = r.serviceName.trim().replace(/\s+/g, " ") || "Unassigned Scheme";
      const schemeKey = rawName.toUpperCase();
      let entry = schemeMap.get(schemeKey);
      if (!entry) {
        entry = {
          schemeKey,
          schemeName: rawName,
          completedCount: 0,
          pendingCount: 0,
          totalCount: 0,
        };
        schemeMap.set(schemeKey, entry);
      } else if (rawName === rawName.toUpperCase() && entry.schemeName !== rawName) {
        // Prefer canonical uppercase label (e.g., "CGSS" over "cgss")
        entry.schemeName = rawName;
      } else if (
        entry.schemeName === entry.schemeName.toLowerCase() &&
        rawName !== rawName.toLowerCase()
      ) {
        // Prefer title/mixed case over all-lowercase
        entry.schemeName = rawName;
      }
      if (r.isPending) {
        entry.pendingCount++;
      } else {
        entry.completedCount++;
      }
      entry.totalCount++;
    }

    const schemeSummary = Array.from(schemeMap.values()).sort(
      (a, b) => b.pendingCount - a.pendingCount || b.totalCount - a.totalCount
    );

    // 7. Daily Report: Extract fulfillment sub-task execution entries from workflowData
    const classifyTaskStatus = (
      rawStatus: string
    ): "APPROVED" | "IN_PROCESS" | "PENDING" => {
      const s = rawStatus.trim().toLowerCase();
      if (
        s.includes("approv") ||
        s.includes("complet") ||
        s.includes("filed") ||
        s.includes("receiv") ||
        s.includes("closed") ||
        s.includes("done")
      ) {
        return "APPROVED";
      }
      if (s.includes("process") || s.includes("progress")) {
        return "IN_PROCESS";
      }
      return "PENDING";
    };

    const normalizeWorkDate = (rawDate: unknown, fallbackDate: Date): string => {
      if (typeof rawDate === "string" && rawDate.trim()) {
        const trimmed = rawDate.trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
          return trimmed.slice(0, 10);
        }
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) {
          return toIstDateStr(parsed);
        }
      }
      return toIstDateStr(fallbackDate);
    };

    const rawTaskDrafts: Array<{
      op: (typeof rawOps)[number];
      sectionKey: string;
      sectionTitle: string;
      assigneeId: string;
      workDate: string;
      status: string;
      statusCategory: "APPROVED" | "IN_PROCESS" | "PENDING";
      details: DailyReportDetailChip[];
    }> = [];

    const workflowAssigneeIds = new Set<string>();

    const allowedSubsections = new Set(DAILY_REPORT_SUBSECTIONS[teamType]);

    for (const op of rawOps) {
      if (allowedSubsections.size === 0) break;

      const wf =
        op.workflowData && typeof op.workflowData === "object" && !Array.isArray(op.workflowData)
          ? (op.workflowData as Record<string, unknown>)
          : null;
      if (!wf) continue;

      for (const [sectionKey, rawSec] of Object.entries(wf)) {
        if (!allowedSubsections.has(sectionKey)) continue;
        if (!rawSec || typeof rawSec !== "object" || Array.isArray(rawSec)) continue;
        const sec = rawSec as Record<string, unknown>;

        const rawEmpId =
          (typeof sec.employeeId === "string" && sec.employeeId.trim()) ||
          (typeof sec.assigneeId === "string" && sec.assigneeId.trim()) ||
          (typeof sec.assignedTo === "string" && sec.assignedTo.trim()) ||
          "";

        const rawStatus =
          typeof sec.status === "string" && sec.status.trim() ? sec.status.trim() : "";

        // Strict rule: must have an assigned employee AND Status === "Approved" (case-insensitive)
        if (!rawEmpId || rawStatus.toLowerCase() !== "approved") continue;

        const rawDate = sec.date || sec.completedDate || sec.workDate;
        workflowAssigneeIds.add(rawEmpId);

        const sectionTitle =
          WORKFLOW_SECTION_LABELS[sectionKey] ||
          sectionKey
            .replace(/([A-Z])/g, " $1")
            .replace(/^./, (c) => c.toUpperCase())
            .trim();

        rawTaskDrafts.push({
          op,
          sectionKey,
          sectionTitle,
          assigneeId: rawEmpId,
          workDate: normalizeWorkDate(rawDate, op.updatedAt),
          status: "Approved",
          statusCategory: "APPROVED",
          details: [],
        });
      }
    }

    const assigneeLookup = new Map<
      string,
      { id: string; employeeId: string; name: string; roleDept: string }
    >();

    if (workflowAssigneeIds.size > 0) {
      const emps = await db.employee.findMany({
        where: { id: { in: Array.from(workflowAssigneeIds) } },
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          designation: true,
          department: true,
        },
      });
      for (const emp of emps) {
        assigneeLookup.set(emp.id, {
          id: emp.id,
          employeeId: emp.employeeId,
          name: `${emp.firstName} ${emp.lastName}`.trim(),
          roleDept: [emp.designation, emp.department].filter(Boolean).join(" • "),
        });
      }
    }

    let dailyReportEntries: DailyReportEntry[] = rawTaskDrafts.map((draft) => {
      const empInfo = assigneeLookup.get(draft.assigneeId);
      const fallbackName =
        draft.op.assignedTm && draft.assigneeId === draft.op.assignedTm.id
          ? `${draft.op.assignedTm.firstName} ${draft.op.assignedTm.lastName}`.trim()
          : draft.op.assignedTl && draft.assigneeId === draft.op.assignedTl.id
          ? `${draft.op.assignedTl.firstName} ${draft.op.assignedTl.lastName}`.trim()
          : "Unassigned";

      return {
        id: `${draft.op.id}::${draft.sectionKey}`,
        operationId: draft.op.id,
        operationNumber: draft.op.operationNumber,
        dealNumber: draft.op.deal?.dealNumber || "",
        companyName: draft.op.deal?.companyName || "Unknown Company",
        clientName: draft.op.deal?.contactName || "",
        serviceName: draft.op.serviceName || "Unassigned Scheme",
        teamType,
        sectionKey: draft.sectionKey,
        sectionTitle: draft.sectionTitle,
        assigneeId: draft.assigneeId,
        assigneeName: empInfo?.name || fallbackName,
        assigneeEmployeeId: empInfo?.employeeId || "",
        assigneeRoleDept: empInfo?.roleDept || teamType,
        workDate: draft.workDate,
        status: draft.status,
        statusCategory: draft.statusCategory,
        details: draft.details,
      };
    });

    if (searchLower) {
      dailyReportEntries = dailyReportEntries.filter(
        (e) =>
          e.assigneeName.toLowerCase().includes(searchLower) ||
          e.assigneeEmployeeId.toLowerCase().includes(searchLower) ||
          e.assigneeRoleDept.toLowerCase().includes(searchLower)
      );
    }

    dailyReportEntries.sort(
      (a, b) =>
        b.workDate.localeCompare(a.workDate) ||
        a.assigneeName.localeCompare(b.assigneeName) ||
        a.operationNumber.localeCompare(b.operationNumber)
    );

    const payload: OperationsActivityPayload = {
      teamType,
      employeeSearch,
      kpis: {
        totalActiveCases,
        totalPendingCases,
        teamLeadersCount: distinctTls.size,
        teamMembersCount: distinctTms.size,
      },
      stageCounts,
      ageingBuckets,
      pendingByTl: {
        tlCount: pendingGroups.length,
        totalPending: pendingRecords.length,
        groups: pendingGroups,
      },
      ageingMatrix: {
        tlGroups: matrixTlGroups,
        rows: matrixRows,
        columnTotals,
        grandTotal,
      },
      schemeSummary,
      dailyReportEntries,
      records: filteredRecords,
    };

    return NextResponse.json({ success: true, data: payload });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load operations activity.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import {
  buildFunnelDedupeKeys,
  canManageFunnelWorkspace,
  ensureSalesFunnelDefaultColumns,
  FunnelEntryStatus,
  getIstDateKey,
  getMissedEscalationTier,
  MissedEscalationTier,
  validateFunnelRowAgainstColumns,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

export interface FunnelPreviewRowResult {
  rowIndex: number;
  companyName: string;
  contactPersonName: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  cityState: string;
  serviceInquired: string;
  ticketSize: number;
  ticketTier: MissedEscalationTier;
  firstStatus: string;
  talkTimeMinutes: number;
  status: FunnelEntryStatus;
  followUpDate: string;
  remark: string;
  bdmEmail: string;
  customFields: Record<string, unknown>;
  matchedBdmId: string | null;
  matchedBdmName: string | null;
  sheetExists: boolean;
  action: "INSERT" | "UPDATE_CALL_STATS" | "ERROR";
  error?: string;
  rawRow: Record<string, unknown>;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });

    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden: Only Lead Handler, Marketing, Sales HOD, or Super Admin can import Sales Funnel sheets.",
        },
        { status: 403 }
      );
    }

    const body = await req.json();
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const autoCreateSheets = body?.autoCreateSheets !== false;

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for preview." },
        { status: 400 }
      );
    }

    await ensureSalesFunnelDefaultColumns(user.id);

    const [columns, allEmployees, allBdmSheets, openEntries] = await Promise.all([
      db.salesFunnelColumn.findMany({ orderBy: { sortOrder: "asc" } }),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          branch: true,
        },
      }),
      db.salesFunnelSheet.findMany({
        where: { sheetType: SalesFunnelSheetType.BDM_SHEET },
        select: { id: true, ownerBdmId: true, name: true },
      }),
      db.salesFunnelEntry.findMany({
        where: { status: { notIn: ["Converted", "Not Interested"] } },
        select: {
          id: true,
          bdmId: true,
          phone: true,
          email: true,
          contactPersonName: true,
          companyName: true,
          importedAt: true,
        },
      }),
    ]);

    const empByEmail = new Map(
      allEmployees.map((e) => [e.workEmail.trim().toLowerCase(), e])
    );
    const sheetByBdmId = new Map(
      allBdmSheets
        .filter((s) => Boolean(s.ownerBdmId))
        .map((s) => [s.ownerBdmId!, s])
    );

    const todayKey = getIstDateKey();
    const existingEntryKeys = new Set<string>();
    for (const entry of openEntries) {
      const entryDateKey = getIstDateKey(entry.importedAt);
      for (const k of buildFunnelDedupeKeys({
        bdmId: entry.bdmId,
        istDateKey: entryDateKey,
        phone: entry.phone,
        email: entry.email,
        contactPersonName: entry.contactPersonName,
        companyName: entry.companyName,
      })) {
        existingEntryKeys.add(k);
      }
    }

    const previewRows: FunnelPreviewRowResult[] = [];
    const groupedMap = new Map<
      string,
      {
        bdmId: string;
        bdmName: string;
        bdmEmail: string;
        sheetExists: boolean;
        insertCount: number;
        updateCount: number;
      }
    >();

    for (let i = 0; i < rawRows.length; i++) {
      const r = (rawRows[i] || {}) as Record<string, unknown>;
      const parsedTt = parseTalkTimeToMinutes(
        (r.talkTime ?? r.talkTimeMinutes ?? r.tt ?? 0) as string | number
      );
      const customFields =
        r.customFields && typeof r.customFields === "object" && !Array.isArray(r.customFields)
          ? (r.customFields as Record<string, unknown>)
          : {};

      const validation = validateFunnelRowAgainstColumns(
        {
          bdmEmail: r.bdmEmail as string | undefined,
          companyName: r.companyName as string | undefined,
          contactPersonName: r.contactPersonName as string | undefined,
          phone: r.phone !== undefined ? String(r.phone) : undefined,
          email: r.email !== undefined ? String(r.email) : undefined,
          city: r.city !== undefined ? String(r.city) : undefined,
          state: r.state !== undefined ? String(r.state) : undefined,
          cityState: r.cityState !== undefined ? String(r.cityState) : undefined,
          serviceInquired: r.serviceInquired !== undefined ? String(r.serviceInquired) : undefined,
          ticketSize: r.ticketSize,
          firstStatus: r.firstStatus !== undefined ? String(r.firstStatus) : undefined,
          talkTimeMinutes: parsedTt === null ? 0 : parsedTt,
          status: r.status !== undefined ? String(r.status) : undefined,
          followUpDate: r.followUpDate as string | number | Date | undefined,
          remark: r.remark !== undefined ? String(r.remark) : undefined,
          customFields,
        },
        columns,
        { requireBdmEmail: true }
      );

      const n = validation.normalized;
      const tierMeta = getMissedEscalationTier(n.ticketSize);
      const basePreviewRow = {
        rowIndex: i + 1,
        companyName: n.companyName || "",
        contactPersonName: n.contactPersonName || "",
        phone: n.phone || "",
        email: n.email || "",
        city: n.city || "",
        state: n.state || "",
        cityState: n.cityState || "",
        serviceInquired: n.serviceInquired || "",
        ticketSize: n.ticketSize,
        ticketTier: tierMeta.tier,
        firstStatus: n.firstStatus || "",
        talkTimeMinutes: n.talkTimeMinutes,
        status: n.status,
        followUpDate: n.followUpDateIso,
        remark: n.remark || "",
        bdmEmail: n.bdmEmail,
        customFields: n.customFields,
        rawRow: r,
      };

      if (!validation.valid) {
        previewRows.push({
          ...basePreviewRow,
          matchedBdmId: null,
          matchedBdmName: null,
          sheetExists: false,
          action: "ERROR",
          error: validation.firstError || "Invalid row fields",
        });
        continue;
      }

      const matchedEmp = empByEmail.get(n.bdmEmail);
      if (!matchedEmp) {
        previewRows.push({
          ...basePreviewRow,
          matchedBdmId: null,
          matchedBdmName: null,
          sheetExists: false,
          action: "ERROR",
          error: `Unmatched BDM Email: "${n.bdmEmail}" not found in employees`,
        });
        continue;
      }

      const sheetExists = sheetByBdmId.has(matchedEmp.id);
      if (!sheetExists && !autoCreateSheets) {
        previewRows.push({
          ...basePreviewRow,
          matchedBdmId: matchedEmp.id,
          matchedBdmName: `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim(),
          sheetExists: false,
          action: "ERROR",
          error: `BDM Sheet missing for ${matchedEmp.firstName} ${matchedEmp.lastName} (enable auto-create tab)`,
        });
        continue;
      }

      const dedupeKeys = buildFunnelDedupeKeys({
        bdmId: matchedEmp.id,
        istDateKey: todayKey,
        phone: n.phone,
        email: n.email,
        contactPersonName: n.contactPersonName,
        companyName: n.companyName,
      });

      const isDuplicate = dedupeKeys.some((k) => existingEntryKeys.has(k));
      const action: "INSERT" | "UPDATE_CALL_STATS" = isDuplicate
        ? "UPDATE_CALL_STATS"
        : "INSERT";

      for (const k of dedupeKeys) {
        existingEntryKeys.add(k);
      }

      const bdmName = `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim();
      const group = groupedMap.get(matchedEmp.id) || {
        bdmId: matchedEmp.id,
        bdmName,
        bdmEmail: matchedEmp.workEmail,
        sheetExists,
        insertCount: 0,
        updateCount: 0,
      };
      if (action === "INSERT") group.insertCount += 1;
      else group.updateCount += 1;
      groupedMap.set(matchedEmp.id, group);

      previewRows.push({
        ...basePreviewRow,
        matchedBdmId: matchedEmp.id,
        matchedBdmName: bdmName,
        sheetExists,
        action,
      });
    }

    const validRows = previewRows.filter((p) => p.action !== "ERROR");
    const errorRows = previewRows.filter((p) => p.action === "ERROR");

    return NextResponse.json({
      success: true,
      summary: {
        totalRows: previewRows.length,
        matchedRows: validRows.length,
        insertCount: previewRows.filter((p) => p.action === "INSERT").length,
        updateCount: previewRows.filter((p) => p.action === "UPDATE_CALL_STATS").length,
        errorCount: errorRows.length,
        groupedByBdm: Array.from(groupedMap.values()),
      },
      previewRows,
      errorRows,
    });
  } catch (err: unknown) {
    console.error("[Sales Funnel Preview Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Preview validation failed.",
      },
      { status: 500 }
    );
  }
}

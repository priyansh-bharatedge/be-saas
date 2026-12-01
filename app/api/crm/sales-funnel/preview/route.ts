import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import {
  canManageFunnelWorkspace,
  funnelImportRowSchema,
  normalizeFunnelPhoneKey,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

export interface FunnelPreviewRowResult {
  rowIndex: number;
  companyName: string;
  contactPersonName: string;
  phone: string;
  email: string;
  cityState: string;
  serviceInquired: string;
  ticketSize: number;
  firstStatus: string;
  talkTimeMinutes: number;
  bdmEmail: string;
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

    const [allEmployees, allBdmSheets, openEntries] = await Promise.all([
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
          serviceInquired: true,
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

    // Deduplication index: bdmId|phoneOrEmail|serviceInquired
    const existingEntryKeys = new Set<string>();
    for (const entry of openEntries) {
      const svc = entry.serviceInquired.trim().toLowerCase();
      const phoneKey = normalizeFunnelPhoneKey(entry.phone);
      const emailKey = (entry.email || "").trim().toLowerCase();
      if (phoneKey) existingEntryKeys.add(`${entry.bdmId}|P:${phoneKey}|${svc}`);
      if (emailKey) existingEntryKeys.add(`${entry.bdmId}|E:${emailKey}|${svc}`);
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
      const r = rawRows[i] || {};
      const parsedTt = parseTalkTimeToMinutes(r.talkTime ?? r.talkTimeMinutes ?? r.tt ?? 0);
      const parsedTicket = Number(
        String(r.ticketSize ?? 0).replace(/[^0-9.-]/g, "") || 0
      );

      const candidate = {
        companyName: r.companyName ?? "",
        contactPersonName: r.contactPersonName ?? "",
        phone: String(r.phone ?? ""),
        email: String(r.email ?? ""),
        cityState: String(r.cityState ?? ""),
        serviceInquired: r.serviceInquired ?? "",
        ticketSize: isNaN(parsedTicket) ? 0 : Math.max(0, parsedTicket),
        firstStatus: String(r.firstStatus ?? ""),
        talkTimeMinutes: parsedTt === null ? 0 : parsedTt,
        bdmEmail: String(r.bdmEmail ?? "").trim().toLowerCase(),
      };

      const validation = funnelImportRowSchema.safeParse(candidate);
      if (!validation.success) {
        previewRows.push({
          rowIndex: i + 1,
          ...candidate,
          matchedBdmId: null,
          matchedBdmName: null,
          sheetExists: false,
          action: "ERROR",
          error: validation.error.issues[0]?.message || "Invalid row fields",
          rawRow: r,
        });
        continue;
      }

      const valid = validation.data;
      const matchedEmp = empByEmail.get(valid.bdmEmail);
      if (!matchedEmp) {
        previewRows.push({
          rowIndex: i + 1,
          ...valid,
          matchedBdmId: null,
          matchedBdmName: null,
          sheetExists: false,
          action: "ERROR",
          error: `Unmatched BDM Email: "${valid.bdmEmail}" not found in employees`,
          rawRow: r,
        });
        continue;
      }

      const sheetExists = sheetByBdmId.has(matchedEmp.id);
      if (!sheetExists && !autoCreateSheets) {
        previewRows.push({
          rowIndex: i + 1,
          ...valid,
          matchedBdmId: matchedEmp.id,
          matchedBdmName: `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim(),
          sheetExists: false,
          action: "ERROR",
          error: `BDM Sheet missing for ${matchedEmp.firstName} ${matchedEmp.lastName} (enable auto-create tab)`,
          rawRow: r,
        });
        continue;
      }

      const svc = valid.serviceInquired.trim().toLowerCase();
      const phoneKey = normalizeFunnelPhoneKey(valid.phone);
      const emailKey = (valid.email || "").trim().toLowerCase();

      const isDuplicate =
        (phoneKey && existingEntryKeys.has(`${matchedEmp.id}|P:${phoneKey}|${svc}`)) ||
        (emailKey && existingEntryKeys.has(`${matchedEmp.id}|E:${emailKey}|${svc}`));

      const action: "INSERT" | "UPDATE_CALL_STATS" = isDuplicate
        ? "UPDATE_CALL_STATS"
        : "INSERT";

      // Register in-batch key so duplicate rows in same file also count cleanly
      if (phoneKey) existingEntryKeys.add(`${matchedEmp.id}|P:${phoneKey}|${svc}`);
      if (emailKey) existingEntryKeys.add(`${matchedEmp.id}|E:${emailKey}|${svc}`);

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
        rowIndex: i + 1,
        ...valid,
        matchedBdmId: matchedEmp.id,
        matchedBdmName: bdmName,
        sheetExists,
        action,
        rawRow: r,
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

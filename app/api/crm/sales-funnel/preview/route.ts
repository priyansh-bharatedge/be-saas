import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import {
  canApproveExtendedFollowUp,
  canManageFunnelWorkspace,
  ensureSalesFunnelDefaultColumns,
  FunnelEntryStatus,
  getMissedEscalationTier,
  isExtendedFollowUpDate,
  MissedEscalationTier,
  normalizeSalesFunnelPhone,
  validateFunnelRowAgainstColumns,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

export interface FunnelPreviewDuplicateDetail {
  rowIndex: number;
  phone: string;
  normalizedPhone: string;
  incomingBdmName: string;
  incomingBdmEmail: string;
  duplicateType: "CRM" | "FILE";
  alreadyExistsIn: string;
  existingStatus: string;
}

export interface FunnelPreviewRowResult {
  rowIndex: number;
  companyName: string;
  contactPersonName: string;
  phone: string;
  normalizedPhone: string | null;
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
  isExtendedFollowUp: boolean;
  remark: string;
  bdmEmail: string;
  customFields: Record<string, unknown>;
  matchedBdmId: string | null;
  matchedBdmName: string | null;
  sheetExists: boolean;
  action: "INSERT" | "DUPLICATE_IN_CRM" | "DUPLICATE_IN_FILE" | "ERROR";
  duplicateType?: "CRM" | "FILE";
  duplicateOwnerLabel?: string;
  duplicateExistingStatus?: string;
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
      select: { designation: true, department: true, jobTitle: true, systemRole: true },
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
    const rawRequiredFields = body?.requiredFields;
    const requiredFieldsOverride: Record<string, boolean> | undefined =
      rawRequiredFields &&
      typeof rawRequiredFields === "object" &&
      !Array.isArray(rawRequiredFields)
        ? {
            ...Object.fromEntries(
              Object.entries(rawRequiredFields as Record<string, unknown>).map(
                ([k, v]) => [k, Boolean(v)]
              )
            ),
            bdmEmail: true,
          }
        : undefined;

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for preview." },
        { status: 400 }
      );
    }

    await ensureSalesFunnelDefaultColumns(user.id);

    const [columns, allEmployees, allBdmSheets, existingEntries] = await Promise.all([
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
        select: {
          id: true,
          phone: true,
          normalizedPhone: true,
          status: true,
          isOpenPool: true,
          bdm: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
    ]);

    const canAutoApproveExtended = canApproveExtendedFollowUp(user, empRecord);
    const empByEmail = new Map(
      allEmployees.map((e) => [e.workEmail.trim().toLowerCase(), e])
    );
    const sheetByBdmId = new Map(
      allBdmSheets
        .filter((s) => Boolean(s.ownerBdmId))
        .map((s) => [s.ownerBdmId!, s])
    );

    const existingDbPhoneMap = new Map<
      string,
      { ownerLabel: string; status: string }
    >();
    for (const entry of existingEntries) {
      const norm = entry.normalizedPhone || normalizeSalesFunnelPhone(entry.phone);
      if (!norm) continue;
      if (!existingDbPhoneMap.has(norm)) {
        const bdmName = `${entry.bdm.firstName} ${entry.bdm.lastName}`.trim();
        existingDbPhoneMap.set(norm, {
          ownerLabel: entry.isOpenPool ? "Open Sheet" : `${bdmName}'s Sheet`,
          status: entry.status,
        });
      }
    }

    const seenInFileMap = new Map<
      string,
      { rowIndex: number; ownerLabel: string; status: string }
    >();

    const previewRows: FunnelPreviewRowResult[] = [];
    const duplicateRows: FunnelPreviewDuplicateDetail[] = [];
    const groupedMap = new Map<
      string,
      {
        bdmId: string;
        bdmName: string;
        bdmEmail: string;
        sheetExists: boolean;
        insertCount: number;
        updateCount: number;
        duplicateSkippedCount: number;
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
        {
          requireBdmEmail: true,
          defaultBlankStatus: true,
          requiredFieldsOverride,
        }
      );

      const n = validation.normalized;
      const normalizedPhone = normalizeSalesFunnelPhone(n.phone);
      const extFollowUp = isExtendedFollowUpDate(n.followUpDate);
      const tierMeta = getMissedEscalationTier(n.ticketSize);
      const basePreviewRow = {
        rowIndex: i + 1,
        companyName: n.companyName || "",
        contactPersonName: n.contactPersonName || "",
        phone: n.phone || "",
        normalizedPhone,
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
        isExtendedFollowUp: extFollowUp.isExtended,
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

      const bdmName = `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim();
      const sheetExists = sheetByBdmId.has(matchedEmp.id);
      if (!sheetExists && !autoCreateSheets) {
        previewRows.push({
          ...basePreviewRow,
          matchedBdmId: matchedEmp.id,
          matchedBdmName: bdmName,
          sheetExists: false,
          action: "ERROR",
          error: `BDM Sheet missing for ${bdmName} (enable auto-create tab)`,
        });
        continue;
      }

      const group = groupedMap.get(matchedEmp.id) || {
        bdmId: matchedEmp.id,
        bdmName,
        bdmEmail: matchedEmp.workEmail,
        sheetExists,
        insertCount: 0,
        updateCount: 0,
        duplicateSkippedCount: 0,
      };

      if (normalizedPhone) {
        const dbHit = existingDbPhoneMap.get(normalizedPhone);
        if (dbHit) {
          group.duplicateSkippedCount += 1;
          groupedMap.set(matchedEmp.id, group);
          duplicateRows.push({
            rowIndex: i + 1,
            phone: n.phone || normalizedPhone,
            normalizedPhone,
            incomingBdmName: bdmName,
            incomingBdmEmail: matchedEmp.workEmail,
            duplicateType: "CRM",
            alreadyExistsIn: dbHit.ownerLabel,
            existingStatus: dbHit.status,
          });
          previewRows.push({
            ...basePreviewRow,
            matchedBdmId: matchedEmp.id,
            matchedBdmName: bdmName,
            sheetExists,
            action: "DUPLICATE_IN_CRM",
            duplicateType: "CRM",
            duplicateOwnerLabel: dbHit.ownerLabel,
            duplicateExistingStatus: dbHit.status,
            error: `Skipped: Phone already exists in ${dbHit.ownerLabel} (${dbHit.status})`,
          });
          continue;
        }

        const fileHit = seenInFileMap.get(normalizedPhone);
        if (fileHit) {
          group.duplicateSkippedCount += 1;
          groupedMap.set(matchedEmp.id, group);
          duplicateRows.push({
            rowIndex: i + 1,
            phone: n.phone || normalizedPhone,
            normalizedPhone,
            incomingBdmName: bdmName,
            incomingBdmEmail: matchedEmp.workEmail,
            duplicateType: "FILE",
            alreadyExistsIn: `Same File (Row #${fileHit.rowIndex} → ${fileHit.ownerLabel})`,
            existingStatus: fileHit.status,
          });
          previewRows.push({
            ...basePreviewRow,
            matchedBdmId: matchedEmp.id,
            matchedBdmName: bdmName,
            sheetExists,
            action: "DUPLICATE_IN_FILE",
            duplicateType: "FILE",
            duplicateOwnerLabel: `Row #${fileHit.rowIndex} (${fileHit.ownerLabel})`,
            duplicateExistingStatus: fileHit.status,
            error: "Duplicate in File (Skipped)",
          });
          continue;
        }

        seenInFileMap.set(normalizedPhone, {
          rowIndex: i + 1,
          ownerLabel: `${bdmName}'s Sheet`,
          status: n.status,
        });
      }

      group.insertCount += 1;
      groupedMap.set(matchedEmp.id, group);

      previewRows.push({
        ...basePreviewRow,
        matchedBdmId: matchedEmp.id,
        matchedBdmName: bdmName,
        sheetExists,
        action: "INSERT",
      });
    }

    const validRows = previewRows.filter((p) => p.action === "INSERT");
    const duplicateCrmCount = previewRows.filter((p) => p.action === "DUPLICATE_IN_CRM").length;
    const duplicateFileCount = previewRows.filter((p) => p.action === "DUPLICATE_IN_FILE").length;
    const errorRows = previewRows.filter((p) => p.action === "ERROR");
    const extendedFollowUpCount = validRows.filter((p) => p.isExtendedFollowUp).length;

    return NextResponse.json({
      success: true,
      summary: {
        totalRows: previewRows.length,
        matchedRows: validRows.length,
        insertCount: validRows.length,
        updateCount: 0,
        duplicateCrmCount,
        duplicateFileCount,
        errorCount: errorRows.length,
        extendedFollowUpCount,
        canAutoApproveExtended,
        groupedByBdm: Array.from(groupedMap.values()),
      },
      previewRows,
      duplicateRows,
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

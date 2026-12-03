import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NotificationType, Prisma, SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import { checkPermission } from "@/lib/auth/rbac";
import {
  buildFunnelDedupeKeys,
  buildHighValueTierNotifications,
  canManageFunnelWorkspace,
  EmployeeEscalationCandidate,
  ensureCommonHighValueSheet,
  ensureSalesFunnelDefaultColumns,
  ensureSalesFunnelSheetForEmployee,
  getIstDateKey,
  getMissedEscalationTier,
  resolveEscalationRecipients,
  validateFunnelRowAgainstColumns,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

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

    const perm = await checkPermission(user, "CRM", "sales_funnel", "canImport");
    if (!canManageFunnelWorkspace(user, empRecord?.designation) && !perm.allowed) {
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
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    await ensureSalesFunnelDefaultColumns(user.id);
    const highValueSheet = await ensureCommonHighValueSheet(user.id);

    const [columns, allEmployees, existingSheets, openEntries] = await Promise.all([
      db.salesFunnelColumn.findMany({ orderBy: { sortOrder: "asc" } }),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          branch: true,
          department: true,
          designation: true,
          jobTitle: true,
          systemRole: true,
          teamLeaderId: true,
          reportingManagerId: true,
          branchManagerId: true,
        },
      }),
      db.salesFunnelSheet.findMany({
        where: { sheetType: SalesFunnelSheetType.BDM_SHEET },
        select: { id: true, ownerBdmId: true, name: true, sharedWithEmployeeIds: true },
      }),
      db.salesFunnelEntry.findMany({
        where: { status: { notIn: ["Converted", "Not Interested"] } },
        select: {
          id: true,
          bdmId: true,
          sheetId: true,
          phone: true,
          email: true,
          serviceInquired: true,
          companyName: true,
          contactPersonName: true,
          ticketSize: true,
          city: true,
          state: true,
          cityState: true,
          customFields: true,
          lastHighValueNotifiedTier: true,
          importedAt: true,
        },
      }),
    ]);

    const escalationCandidates: EmployeeEscalationCandidate[] = allEmployees;
    const empByEmail = new Map(
      allEmployees.map((e) => [e.workEmail.trim().toLowerCase(), e])
    );
    const sheetByBdmId = new Map(
      existingSheets
        .filter((s) => Boolean(s.ownerBdmId))
        .map((s) => [s.ownerBdmId!, s])
    );

    const todayKey = getIstDateKey();
    interface OpenEntryMeta {
      id: string;
      sheetId: string;
      companyName: string | null;
      contactPersonName: string | null;
      serviceInquired: string | null;
      ticketSize: number;
      city: string | null;
      state: string | null;
      cityState: string | null;
      customFields: unknown;
      lastHighValueNotifiedTier: string | null;
    }

    const openEntryByKey = new Map<string, OpenEntryMeta>();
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
        openEntryByKey.set(k, entry);
      }
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let sheetsCreatedCount = 0;
    let highValueRoutedCount = 0;

    const highValueNotifications: Array<{
      recipientId: string;
      title: string;
      message: string;
      type: NotificationType;
      actionUrl: string;
    }> = [];

    const routedCountsByBdm = new Map<
      string,
      { bdmId: string; sheetId: string; bdmName: string; inserted: number; updated: number }
    >();

    for (const rawItem of rawRows) {
      const r = (rawItem || {}) as Record<string, unknown>;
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

      if (!validation.valid) {
        skippedCount += 1;
        continue;
      }

      const n = validation.normalized;
      const matchedEmp = empByEmail.get(n.bdmEmail);
      if (!matchedEmp) {
        skippedCount += 1;
        continue;
      }

      const bdmName = `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim();
      let targetSheet = sheetByBdmId.get(matchedEmp.id);

      if (!targetSheet) {
        if (!autoCreateSheets) {
          skippedCount += 1;
          continue;
        }
        const createdSheet = await ensureSalesFunnelSheetForEmployee(matchedEmp.id, user.id);
        if (!createdSheet) {
          skippedCount += 1;
          continue;
        }
        targetSheet = {
          id: createdSheet.id,
          ownerBdmId: createdSheet.ownerBdmId,
          name: createdSheet.name,
          sharedWithEmployeeIds: createdSheet.sharedWithEmployeeIds,
        };
        sheetByBdmId.set(matchedEmp.id, targetSheet);
        sheetsCreatedCount += 1;
      }

      const dedupeKeys = buildFunnelDedupeKeys({
        bdmId: matchedEmp.id,
        istDateKey: todayKey,
        phone: n.phone,
        email: n.email,
        contactPersonName: n.contactPersonName,
        companyName: n.companyName,
      });

      let existingMatch: OpenEntryMeta | undefined;
      for (const k of dedupeKeys) {
        const hit = openEntryByKey.get(k);
        if (hit) {
          existingMatch = hit;
          break;
        }
      }

      const tracker = routedCountsByBdm.get(matchedEmp.id) || {
        bdmId: matchedEmp.id,
        sheetId: targetSheet.id,
        bdmName,
        inserted: 0,
        updated: 0,
      };

      if (existingMatch) {
        const effectiveTicketSize =
          n.ticketSize > 0 ? n.ticketSize : existingMatch.ticketSize;
        const tierPlan = await buildHighValueTierNotifications({
          entryId: existingMatch.id,
          companyName: existingMatch.companyName || n.companyName,
          contactPersonName: existingMatch.contactPersonName || n.contactPersonName,
          serviceInquired: n.serviceInquired || existingMatch.serviceInquired,
          ticketSize: effectiveTicketSize,
          bdm: matchedEmp,
          allEmployees: escalationCandidates,
          highValueSheetId: highValueSheet.id,
          previousNotifiedTier: existingMatch.lastHighValueNotifiedTier,
        });

        const existingCf =
          existingMatch.customFields &&
          typeof existingMatch.customFields === "object" &&
          !Array.isArray(existingMatch.customFields)
            ? (existingMatch.customFields as Record<string, unknown>)
            : {};
        const mergedCustomFields = {
          ...existingCf,
          ...n.customFields,
        };

        const mergedCity = n.city || existingMatch.city || null;
        const mergedState = n.state || existingMatch.state || null;
        const mergedCityState =
          [mergedCity, mergedState].filter(Boolean).join(", ") ||
          n.cityState ||
          existingMatch.cityState ||
          null;

        await db.salesFunnelEntry.update({
          where: { id: existingMatch.id },
          data: {
            ...(n.companyName && !existingMatch.companyName ? { companyName: n.companyName } : {}),
            ...(n.contactPersonName && !existingMatch.contactPersonName
              ? { contactPersonName: n.contactPersonName }
              : {}),
            ...(n.serviceInquired && !existingMatch.serviceInquired
              ? { serviceInquired: n.serviceInquired }
              : {}),
            firstStatus: n.firstStatus || undefined,
            talkTimeMinutes: n.talkTimeMinutes,
            ticketSize: effectiveTicketSize,
            ticketTier: tierPlan.tierMeta.tier,
            assignedTlId: tierPlan.assignedTlId,
            assignedBmId: tierPlan.assignedBmId,
            assignedHodId: tierPlan.assignedHodId,
            lastHighValueNotifiedTier: tierPlan.newLastHighValueNotifiedTier,
            city: mergedCity,
            state: mergedState,
            cityState: mergedCityState,
            customFields: mergedCustomFields as Prisma.InputJsonValue,
            importedAt: new Date(),
          },
        });

        if (tierPlan.notifications.length > 0) {
          highValueNotifications.push(...tierPlan.notifications);
          highValueRoutedCount += 1;
        }
        updatedCount += 1;
        tracker.updated += 1;
      } else {
        const tierMeta = getMissedEscalationTier(n.ticketSize);
        const recipients = resolveEscalationRecipients(
          matchedEmp,
          escalationCandidates,
          tierMeta.tier
        );
        const now = new Date();
        const initialRemarkLog = n.remark
          ? [
              {
                authorId: matchedEmp.id,
                authorName: bdmName,
                authorRole: "BDM",
                text: n.remark,
                updatedAt: now.toISOString(),
              },
            ]
          : [];

        const created = await db.salesFunnelEntry.create({
          data: {
            sheetId: targetSheet.id,
            bdmId: matchedEmp.id,
            bdmEmail: matchedEmp.workEmail,
            companyName: n.companyName,
            contactPersonName: n.contactPersonName,
            phone: n.phone,
            email: n.email,
            city: n.city,
            state: n.state,
            cityState: n.cityState,
            serviceInquired: n.serviceInquired,
            ticketSize: n.ticketSize,
            ticketTier: tierMeta.tier,
            assignedTlId: recipients.tlIds[0] || null,
            assignedBmId: recipients.bmIds[0] || null,
            assignedHodId: recipients.salesHodIds[0] || null,
            firstStatus: n.firstStatus,
            talkTimeMinutes: n.talkTimeMinutes,
            status: n.status,
            followUpDate: n.followUpDate,
            remark: n.remark,
            remarkUpdatedAt: n.remark ? now : null,
            remarkLog: initialRemarkLog as Prisma.InputJsonValue,
            customFields: n.customFields as Prisma.InputJsonValue,
            lastHighValueNotifiedTier: tierMeta.rank > 1 ? tierMeta.tier : null,
          },
        });

        const tierPlan = await buildHighValueTierNotifications({
          entryId: created.id,
          companyName: created.companyName,
          contactPersonName: created.contactPersonName,
          serviceInquired: created.serviceInquired,
          ticketSize: created.ticketSize,
          bdm: matchedEmp,
          allEmployees: escalationCandidates,
          highValueSheetId: highValueSheet.id,
          previousNotifiedTier: null,
        });

        if (tierPlan.notifications.length > 0) {
          highValueNotifications.push(...tierPlan.notifications);
          highValueRoutedCount += 1;
        }

        const entryMeta: OpenEntryMeta = {
          id: created.id,
          sheetId: targetSheet.id,
          companyName: created.companyName,
          contactPersonName: created.contactPersonName,
          serviceInquired: created.serviceInquired,
          ticketSize: n.ticketSize,
          city: n.city,
          state: n.state,
          cityState: n.cityState,
          customFields: n.customFields,
          lastHighValueNotifiedTier: created.lastHighValueNotifiedTier,
        };
        for (const k of dedupeKeys) {
          openEntryByKey.set(k, entryMeta);
        }

        insertedCount += 1;
        tracker.inserted += 1;
      }

      routedCountsByBdm.set(matchedEmp.id, tracker);
    }

    const routingSummary = Array.from(routedCountsByBdm.values());
    const combinedNotifications = [
      ...routingSummary.map((item) => ({
        recipientId: item.bdmId,
        title: "New Sales Funnel Leads Routed",
        message: `${item.inserted} new and ${item.updated} updated funnel prospects have been imported into your Sales Funnel sheet (${item.bdmName}).`,
        type: NotificationType.INFO,
        actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(item.sheetId)}`,
      })),
      ...highValueNotifications,
    ];

    if (combinedNotifications.length > 0) {
      await db.notification.createMany({
        data: combinedNotifications,
      });
    }

    revalidatePath("/crm/sales-funnel");

    return NextResponse.json({
      success: true,
      insertedCount,
      updatedCount,
      skippedCount,
      sheetsCreatedCount,
      highValueRoutedCount,
      routingSummary,
    });
  } catch (err: unknown) {
    console.error("[Sales Funnel Import Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to import Sales Funnel rows.",
      },
      { status: 500 }
    );
  }
}

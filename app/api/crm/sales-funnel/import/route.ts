import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NotificationType, SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import { checkPermission } from "@/lib/auth/rbac";
import {
  buildHighValueTierNotifications,
  canManageFunnelWorkspace,
  EmployeeEscalationCandidate,
  ensureCommonHighValueSheet,
  ensureSalesFunnelDefaultColumns,
  ensureSalesFunnelSheetForEmployee,
  FUNNEL_ENTRY_STATUSES,
  FunnelEntryStatus,
  funnelImportRowSchema,
  getMissedEscalationTier,
  normalizeFunnelPhoneKey,
  parseFollowUpDateInput,
  resolveEscalationRecipients,
  splitCityAndState,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

function normalizeFunnelStatusInput(raw: unknown): FunnelEntryStatus {
  const clean = String(raw ?? "").trim().toLowerCase();
  if (!clean) return "Pending";
  const matched = FUNNEL_ENTRY_STATUSES.find((s) => s.toLowerCase() === clean);
  if (matched) return matched;
  if (clean.includes("follow")) return "Follow-Up";
  if (clean.includes("not") && clean.includes("interest")) return "Not Interested";
  if (clean.includes("interest")) return "Interested";
  if (clean.includes("proposal")) return "Proposal Sent";
  if (clean.includes("convert") || clean.includes("won")) return "Converted";
  return "Pending";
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

    const [allEmployees, existingSheets, openEntries] = await Promise.all([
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

    const openEntryByKey = new Map<
      string,
      {
        id: string;
        sheetId: string;
        companyName: string;
        contactPersonName: string;
        ticketSize: number;
        city: string | null;
        state: string | null;
        cityState: string | null;
        customFields: unknown;
        lastHighValueNotifiedTier: string | null;
      }
    >();
    for (const entry of openEntries) {
      const svc = entry.serviceInquired.trim().toLowerCase();
      const phoneKey = normalizeFunnelPhoneKey(entry.phone);
      const emailKey = (entry.email || "").trim().toLowerCase();
      if (phoneKey) {
        openEntryByKey.set(`${entry.bdmId}|P:${phoneKey}|${svc}`, entry);
      }
      if (emailKey) {
        openEntryByKey.set(`${entry.bdmId}|E:${emailKey}|${svc}`, entry);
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

    for (const r of rawRows) {
      const parsedTt = parseTalkTimeToMinutes(r?.talkTime ?? r?.talkTimeMinutes ?? r?.tt ?? 0);
      const parsedTicket = Number(
        String(r?.ticketSize ?? 0).replace(/[^0-9.-]/g, "") || 0
      );
      const splitLoc = splitCityAndState(
        typeof r?.city === "string" ? r.city : String(r?.city ?? ""),
        typeof r?.state === "string" ? r.state : String(r?.state ?? ""),
        typeof r?.cityState === "string" ? r.cityState : String(r?.cityState ?? "")
      );
      const parsedFollowUp = parseFollowUpDateInput(r?.followUpDate);
      const followUpIso = parsedFollowUp ? parsedFollowUp.toISOString().slice(0, 10) : "";
      const customFields =
        r?.customFields && typeof r.customFields === "object" && !Array.isArray(r.customFields)
          ? (r.customFields as Record<string, unknown>)
          : {};

      const candidate = {
        companyName: String(r?.companyName ?? ""),
        contactPersonName: String(r?.contactPersonName ?? ""),
        phone: String(r?.phone ?? ""),
        email: String(r?.email ?? ""),
        city: splitLoc.city || "",
        state: splitLoc.state || "",
        cityState: splitLoc.cityState || "",
        serviceInquired: String(r?.serviceInquired ?? ""),
        ticketSize: isNaN(parsedTicket) ? 0 : Math.max(0, parsedTicket),
        firstStatus: String(r?.firstStatus ?? ""),
        talkTimeMinutes: parsedTt === null ? 0 : parsedTt,
        status: normalizeFunnelStatusInput(r?.status),
        followUpDate: followUpIso,
        remark: String(r?.remark ?? ""),
        bdmEmail: String(r?.bdmEmail ?? "").trim().toLowerCase(),
        customFields,
      };

      const validation = funnelImportRowSchema.safeParse(candidate);
      if (!validation.success) {
        skippedCount += 1;
        continue;
      }

      const valid = validation.data;
      const matchedEmp = empByEmail.get(valid.bdmEmail);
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

      const svc = valid.serviceInquired.trim().toLowerCase();
      const phoneKey = normalizeFunnelPhoneKey(valid.phone);
      const emailKey = (valid.email || "").trim().toLowerCase();

      const existingMatch =
        (phoneKey ? openEntryByKey.get(`${matchedEmp.id}|P:${phoneKey}|${svc}`) : undefined) ||
        (emailKey ? openEntryByKey.get(`${matchedEmp.id}|E:${emailKey}|${svc}`) : undefined);

      const tracker = routedCountsByBdm.get(matchedEmp.id) || {
        bdmId: matchedEmp.id,
        sheetId: targetSheet.id,
        bdmName,
        inserted: 0,
        updated: 0,
      };

      if (existingMatch) {
        const effectiveTicketSize =
          valid.ticketSize > 0 ? valid.ticketSize : existingMatch.ticketSize;
        const tierPlan = await buildHighValueTierNotifications({
          entryId: existingMatch.id,
          companyName: existingMatch.companyName || valid.companyName,
          contactPersonName: existingMatch.contactPersonName || valid.contactPersonName,
          serviceInquired: valid.serviceInquired,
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
          ...(valid.customFields || {}),
        };

        const mergedCity = valid.city || existingMatch.city || null;
        const mergedState = valid.state || existingMatch.state || null;
        const mergedCityState =
          [mergedCity, mergedState].filter(Boolean).join(", ") ||
          valid.cityState ||
          existingMatch.cityState ||
          null;

        // Safe Re-Import Deduplication: update dialer/talk-time stats & dynamic metadata WITHOUT overwriting BDM status, follow-up date, or remarks
        await db.salesFunnelEntry.update({
          where: { id: existingMatch.id },
          data: {
            firstStatus: valid.firstStatus || undefined,
            talkTimeMinutes: valid.talkTimeMinutes,
            ticketSize: effectiveTicketSize,
            ticketTier: tierPlan.tierMeta.tier,
            assignedTlId: tierPlan.assignedTlId,
            assignedBmId: tierPlan.assignedBmId,
            assignedHodId: tierPlan.assignedHodId,
            lastHighValueNotifiedTier: tierPlan.newLastHighValueNotifiedTier,
            city: mergedCity,
            state: mergedState,
            cityState: mergedCityState,
            customFields: mergedCustomFields as object,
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
        const tierMeta = getMissedEscalationTier(valid.ticketSize);
        const recipients = resolveEscalationRecipients(
          matchedEmp,
          escalationCandidates,
          tierMeta.tier
        );
        const cleanRemark = valid.remark.trim();
        const now = new Date();
        const initialRemarkLog = cleanRemark
          ? [
            {
              authorId: matchedEmp.id,
              authorName: bdmName,
              authorRole: "BDM",
              text: cleanRemark,
              updatedAt: now.toISOString(),
            },
          ]
          : [];

        const created = await db.salesFunnelEntry.create({
          data: {
            sheetId: targetSheet.id,
            bdmId: matchedEmp.id,
            bdmEmail: matchedEmp.workEmail,
            companyName: valid.companyName,
            contactPersonName: valid.contactPersonName,
            phone: valid.phone,
            email: valid.email || null,
            city: splitLoc.city,
            state: splitLoc.state,
            cityState: splitLoc.cityState,
            serviceInquired: valid.serviceInquired,
            ticketSize: valid.ticketSize,
            ticketTier: tierMeta.tier,
            assignedTlId: recipients.tlIds[0] || null,
            assignedBmId: recipients.bmIds[0] || null,
            assignedHodId: recipients.salesHodIds[0] || null,
            firstStatus: valid.firstStatus || null,
            talkTimeMinutes: valid.talkTimeMinutes,
            status: valid.status || "Pending",
            followUpDate: parsedFollowUp,
            remark: cleanRemark || null,
            remarkUpdatedAt: cleanRemark ? now : null,
            remarkLog: initialRemarkLog as object[],
            customFields: (valid.customFields || {}) as object,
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

        const entryMeta = {
          id: created.id,
          sheetId: targetSheet.id,
          companyName: created.companyName,
          contactPersonName: created.contactPersonName,
          ticketSize: valid.ticketSize,
          city: splitLoc.city,
          state: splitLoc.state,
          cityState: splitLoc.cityState,
          customFields: valid.customFields || {},
          lastHighValueNotifiedTier: created.lastHighValueNotifiedTier,
        };
        if (phoneKey) {
          openEntryByKey.set(`${matchedEmp.id}|P:${phoneKey}|${svc}`, entryMeta);
        }
        if (emailKey) {
          openEntryByKey.set(`${matchedEmp.id}|E:${emailKey}|${svc}`, entryMeta);
        }

        insertedCount += 1;
        tracker.inserted += 1;
      }

      routedCountsByBdm.set(matchedEmp.id, tracker);
    }

    // Notify each BDM whose sheet received new or refreshed leads AND notify tier managers on high-value leads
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

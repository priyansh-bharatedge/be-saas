import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NotificationType, SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import { checkPermission } from "@/lib/auth/rbac";
import {
  canManageFunnelWorkspace,
  funnelImportRowSchema,
  normalizeFunnelPhoneKey,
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

    const [allEmployees, existingSheets, openEntries] = await Promise.all([
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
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
          ticketSize: true,
          cityState: true,
        },
      }),
    ]);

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
        ticketSize: number;
        cityState: string | null;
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

    const routedCountsByBdm = new Map<
      string,
      { bdmId: string; sheetId: string; bdmName: string; inserted: number; updated: number }
    >();

    for (const r of rawRows) {
      const parsedTt = parseTalkTimeToMinutes(r?.talkTime ?? r?.talkTimeMinutes ?? r?.tt ?? 0);
      const parsedTicket = Number(
        String(r?.ticketSize ?? 0).replace(/[^0-9.-]/g, "") || 0
      );

      const candidate = {
        companyName: r?.companyName ?? "",
        contactPersonName: r?.contactPersonName ?? "",
        phone: String(r?.phone ?? ""),
        email: String(r?.email ?? ""),
        cityState: String(r?.cityState ?? ""),
        serviceInquired: r?.serviceInquired ?? "",
        ticketSize: isNaN(parsedTicket) ? 0 : Math.max(0, parsedTicket),
        firstStatus: String(r?.firstStatus ?? ""),
        talkTimeMinutes: parsedTt === null ? 0 : parsedTt,
        bdmEmail: String(r?.bdmEmail ?? "").trim().toLowerCase(),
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
        const createdSheet = await db.salesFunnelSheet.create({
          data: {
            name: bdmName,
            sheetType: SalesFunnelSheetType.BDM_SHEET,
            ownerBdmId: matchedEmp.id,
            createdById: user.id,
            sharedWithEmployeeIds: [matchedEmp.id],
          },
          select: {
            id: true,
            ownerBdmId: true,
            name: true,
            sharedWithEmployeeIds: true,
          },
        });
        targetSheet = createdSheet;
        sheetByBdmId.set(matchedEmp.id, createdSheet);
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
        // Safe Re-Import Deduplication: update dialer/talk-time stats WITHOUT overwriting BDM status, follow-up date, or remarks
        await db.salesFunnelEntry.update({
          where: { id: existingMatch.id },
          data: {
            firstStatus: valid.firstStatus || undefined,
            talkTimeMinutes: valid.talkTimeMinutes,
            ...(valid.ticketSize > 0 ? { ticketSize: valid.ticketSize } : {}),
            ...(valid.cityState ? { cityState: valid.cityState } : {}),
            importedAt: new Date(),
          },
        });
        updatedCount += 1;
        tracker.updated += 1;
      } else {
        const created = await db.salesFunnelEntry.create({
          data: {
            sheetId: targetSheet.id,
            bdmId: matchedEmp.id,
            companyName: valid.companyName,
            contactPersonName: valid.contactPersonName,
            phone: valid.phone,
            email: valid.email || null,
            cityState: valid.cityState || null,
            serviceInquired: valid.serviceInquired,
            ticketSize: valid.ticketSize,
            firstStatus: valid.firstStatus || null,
            talkTimeMinutes: valid.talkTimeMinutes,
            status: "Pending",
          },
        });

        const entryMeta = {
          id: created.id,
          sheetId: targetSheet.id,
          ticketSize: valid.ticketSize,
          cityState: valid.cityState || null,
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

    // Notify each BDM whose sheet received new or refreshed leads
    const routingSummary = Array.from(routedCountsByBdm.values());
    if (routingSummary.length > 0) {
      await db.notification.createMany({
        data: routingSummary.map((item) => ({
          recipientId: item.bdmId,
          title: "New Sales Funnel Leads Routed",
          message: `${item.inserted} new and ${item.updated} updated funnel prospects have been imported into your Sales Funnel sheet (${item.bdmName}).`,
          type: NotificationType.INFO,
          actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(item.sheetId)}`,
        })),
      });
    }

    revalidatePath("/crm/sales-funnel");

    return NextResponse.json({
      success: true,
      insertedCount,
      updatedCount,
      skippedCount,
      sheetsCreatedCount,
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

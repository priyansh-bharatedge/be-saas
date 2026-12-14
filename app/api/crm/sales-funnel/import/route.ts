import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NotificationType, Prisma, SalesFunnelSheetType } from "@prisma/client";
import { parseTalkTimeToMinutes } from "@/lib/hrms/sales-reports";
import { checkPermission } from "@/lib/auth/rbac";
import {
  buildExtendedFollowUpHodNotifications,
  buildHighValueTierNotifications,
  canApproveExtendedFollowUp,
  canManageFunnelWorkspace,
  computeFollowUpApprovalTransition,
  EmployeeEscalationCandidate,
  ensureCommonHighValueSheet,
  ensureSalesFunnelDefaultColumns,
  ensureSalesFunnelSheetForEmployee,
  getMissedEscalationTier,
  normalizeSalesFunnelPhone,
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
      select: { designation: true, department: true, jobTitle: true, systemRole: true },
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
    const fileName =
      typeof body?.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim().slice(0, 200)
        : "Sales_Funnel_Import.xlsx";

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    await ensureSalesFunnelDefaultColumns(user.id);
    const highValueSheet = await ensureCommonHighValueSheet(user.id);

    const [columns, allEmployees, existingSheets, existingEntries] = await Promise.all([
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

    const escalationCandidates: EmployeeEscalationCandidate[] = allEmployees;
    const canAutoApproveExtended = canApproveExtendedFollowUp(user, empRecord);
    const empByEmail = new Map(
      allEmployees.map((e) => [e.workEmail.trim().toLowerCase(), e])
    );
    const sheetByBdmId = new Map(
      existingSheets
        .filter((s) => Boolean(s.ownerBdmId))
        .map((s) => [s.ownerBdmId!, s])
    );

    const existingDbPhoneMap = new Map<string, { ownerLabel: string; status: string }>();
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
    const seenInFileMap = new Map<string, { rowIndex: number; ownerLabel: string; status: string }>();

    let insertedCount = 0;
    const updatedCount = 0;
    let skippedCount = 0;
    let duplicateCrmSkippedCount = 0;
    let duplicateFileSkippedCount = 0;
    let sheetsCreatedCount = 0;
    let highValueRoutedCount = 0;
    let extendedFollowUpPendingCount = 0;
    let extendedFollowUpApprovedCount = 0;

    const skippedDuplicates: Array<{
      rowIndex: number;
      phone: string;
      incomingBdmName: string;
      duplicateType: "CRM" | "FILE";
      alreadyExistsIn: string;
      existingStatus: string;
    }> = [];

    const extraNotifications: Array<{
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

    const validItems: Array<{
      rowIndex: number;
      matchedEmp: (typeof allEmployees)[number];
      targetSheet: {
        id: string;
        ownerBdmId: string | null;
        name: string;
        sharedWithEmployeeIds: string[];
      };
      n: ReturnType<typeof validateFunnelRowAgainstColumns>["normalized"];
      normalizedPhone: string | null;
    }> = [];

    for (let idx = 0; idx < rawRows.length; idx++) {
      const r = (rawRows[idx] || {}) as Record<string, unknown>;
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
      const normalizedPhone = normalizeSalesFunnelPhone(n.phone);

      if (normalizedPhone) {
        const dbHit = existingDbPhoneMap.get(normalizedPhone);
        if (dbHit) {
          skippedCount += 1;
          duplicateCrmSkippedCount += 1;
          skippedDuplicates.push({
            rowIndex: idx + 1,
            phone: n.phone || normalizedPhone,
            incomingBdmName: bdmName,
            duplicateType: "CRM",
            alreadyExistsIn: dbHit.ownerLabel,
            existingStatus: dbHit.status,
          });
          continue;
        }

        const fileHit = seenInFileMap.get(normalizedPhone);
        if (fileHit) {
          skippedCount += 1;
          duplicateFileSkippedCount += 1;
          skippedDuplicates.push({
            rowIndex: idx + 1,
            phone: n.phone || normalizedPhone,
            incomingBdmName: bdmName,
            duplicateType: "FILE",
            alreadyExistsIn: `Same File (Row #${fileHit.rowIndex} → ${fileHit.ownerLabel})`,
            existingStatus: fileHit.status,
          });
          continue;
        }

        seenInFileMap.set(normalizedPhone, {
          rowIndex: idx + 1,
          ownerLabel: `${bdmName}'s Sheet`,
          status: n.status,
        });
      }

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

      validItems.push({ rowIndex: idx + 1, matchedEmp, targetSheet, n, normalizedPhone });
    }

    const txResult = await db.$transaction(
      async (tx) => {
        const importBatch =
          validItems.length > 0
            ? await tx.salesFunnelImportBatch.create({
                data: {
                  fileName,
                  importedById: user.id,
                  totalRows: 0,
                  affectedBdmCount: 0,
                  status: "ACTIVE",
                },
              })
            : null;

        for (const item of validItems) {
          const { rowIndex, matchedEmp, targetSheet, n, normalizedPhone } = item;
          const bdmName = `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim();

          const tracker = routedCountsByBdm.get(matchedEmp.id) || {
            bdmId: matchedEmp.id,
            sheetId: targetSheet.id,
            bdmName,
            inserted: 0,
            updated: 0,
          };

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

          const approvalPlan = computeFollowUpApprovalTransition({
            followUpDate: n.followUpDate,
            canAutoApprove: canAutoApproveExtended,
            actorId: user.id,
            now,
          });

          try {
            const created = await tx.salesFunnelEntry.create({
              data: {
                sheetId: targetSheet.id,
                bdmId: matchedEmp.id,
                bdmEmail: matchedEmp.workEmail,
                importBatchId: importBatch ? importBatch.id : null,
                source: "IMPORT",
                companyName: n.companyName,
                contactPersonName: n.contactPersonName,
                phone: n.phone,
                normalizedPhone,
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
                followUpApprovalStatus: approvalPlan.fields.followUpApprovalStatus,
                requestedFollowUpDate: approvalPlan.fields.requestedFollowUpDate,
                approvedFollowUpDate: approvalPlan.fields.approvedFollowUpDate,
                followUpApprovalRequestedAt: approvalPlan.fields.followUpApprovalRequestedAt,
                followUpApprovalRequestedById: approvalPlan.fields.followUpApprovalRequestedById,
                followUpReviewedById: approvalPlan.fields.followUpReviewedById,
                followUpReviewedAt: approvalPlan.fields.followUpReviewedAt,
                followUpReviewNote: approvalPlan.fields.followUpReviewNote,
                remark: n.remark,
                remarkUpdatedAt: n.remark ? now : null,
                remarkLog: initialRemarkLog as Prisma.InputJsonValue,
                customFields: n.customFields as Prisma.InputJsonValue,
                lastHighValueNotifiedTier: tierMeta.rank > 1 ? tierMeta.tier : null,
              },
            });

            if (approvalPlan.isExtended) {
              if (approvalPlan.fields.followUpApprovalStatus === "PENDING_HOD") {
                extendedFollowUpPendingCount += 1;
                if (approvalPlan.requiresHodNotification && n.followUpDate) {
                  extraNotifications.push(
                    ...buildExtendedFollowUpHodNotifications({
                      entryId: created.id,
                      sheetId: targetSheet.id,
                      bdmName,
                      companyName: created.companyName,
                      contactPersonName: created.contactPersonName,
                      phone: created.phone,
                      requestedFollowUpDate: n.followUpDate,
                      daysOut: approvalPlan.daysOut,
                      allEmployees: escalationCandidates,
                      excludeRecipientId: user.id,
                    })
                  );
                }
              } else if (approvalPlan.fields.followUpApprovalStatus === "APPROVED") {
                extendedFollowUpApprovedCount += 1;
              }
            }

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
              extraNotifications.push(...tierPlan.notifications);
              highValueRoutedCount += 1;
            }

            insertedCount += 1;
            tracker.inserted += 1;
            routedCountsByBdm.set(matchedEmp.id, tracker);
          } catch (createErr: unknown) {
            if (
              createErr instanceof Prisma.PrismaClientKnownRequestError &&
              createErr.code === "P2002"
            ) {
              skippedCount += 1;
              duplicateCrmSkippedCount += 1;
              skippedDuplicates.push({
                rowIndex,
                phone: n.phone || normalizedPhone || "",
                incomingBdmName: bdmName,
                duplicateType: "CRM",
                alreadyExistsIn: "Existing Sales Funnel Entry",
                existingStatus: "Concurrent Duplicate",
              });
              continue;
            }
            throw createErr;
          }
        }

        const routingSummary = Array.from(routedCountsByBdm.values()).filter(
          (r) => r.inserted > 0
        );
        let finalBatchId: string | null = null;

        if (importBatch) {
          if (insertedCount > 0) {
            const affectedBdmCount = routingSummary.length;
            await tx.salesFunnelImportBatch.update({
              where: { id: importBatch.id },
              data: {
                totalRows: insertedCount,
                affectedBdmCount,
                metadata: {
                  insertedCount,
                  updatedCount,
                  skippedCount,
                  duplicateCrmSkippedCount,
                  duplicateFileSkippedCount,
                  sheetsCreatedCount,
                  routingSummary,
                } as Prisma.InputJsonValue,
              },
            });
            finalBatchId = importBatch.id;
          } else {
            await tx.salesFunnelImportBatch.delete({
              where: { id: importBatch.id },
            });
          }
        }

        const combinedNotifications = [
          ...routingSummary.map((item) => ({
            recipientId: item.bdmId,
            title: "New Sales Funnel Leads Routed",
            message: `${item.inserted} new funnel prospects have been imported into your Sales Funnel sheet (${item.bdmName}).`,
            type: NotificationType.INFO,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(item.sheetId)}`,
          })),
          ...extraNotifications,
        ];

        if (combinedNotifications.length > 0) {
          await tx.notification.createMany({
            data: combinedNotifications,
          });
        }

        return {
          routingSummary,
          importBatchId: finalBatchId,
        };
      },
      { maxWait: 10000, timeout: 60000 }
    );

    revalidatePath("/crm/sales-funnel");

    return NextResponse.json({
      success: true,
      importBatchId: txResult.importBatchId,
      insertedCount,
      updatedCount,
      skippedCount,
      duplicateCrmSkippedCount,
      duplicateFileSkippedCount,
      skippedDuplicates,
      sheetsCreatedCount,
      highValueRoutedCount,
      extendedFollowUpPendingCount,
      extendedFollowUpApprovedCount,
      routingSummary: txResult.routingSummary,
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

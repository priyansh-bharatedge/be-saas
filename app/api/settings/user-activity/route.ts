import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/rbac";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export interface TimelineEventItem {
  id: string;
  actorId: string | null;
  actorName: string;
  actorDepartment: string | null;
  actorRole: string | null;
  suite: "CRM" | "HRMS" | "CHAT" | "AUTH" | string;
  module: string;
  action: string;
  entityId: string | null;
  entityRef: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  source: "LIVE_LOG" | "HISTORICAL";
}

function toIstDateKey(dt: Date | string): string {
  const d = dt instanceof Date ? dt : new Date(dt);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }
    if (!isSuperAdminUser(user)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Strictly accessible to SUPER_ADMIN only." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const rawTargetId =
      searchParams.get("userId")?.trim() ||
      searchParams.get("employeeId")?.trim() ||
      "";
    const isAll = !rawTargetId || rawTargetId.toUpperCase() === "ALL";
    const targetId = isAll ? "" : rawTargetId;

    const suiteFilter = (searchParams.get("suite")?.trim() || "ALL").toUpperCase();
    const moduleFilter = (searchParams.get("module")?.trim() || "ALL").toUpperCase();
    const fromDate = searchParams.get("from")?.trim() || "";
    const toDate = searchParams.get("to")?.trim() || "";
    const search = searchParams.get("search")?.trim().toLowerCase() || "";

    const allEmps = await db.employee.findMany({
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        department: true,
        designation: true,
        systemRole: true,
        status: true,
      },
    });

    const empMap = new Map(
      allEmps.map((e) => [
        e.id,
        {
          id: e.id,
          employeeId: e.employeeId,
          name: `${e.firstName} ${e.lastName}`.trim(),
          workEmail: e.workEmail,
          department: e.department,
          designation: e.designation,
          systemRole: e.systemRole,
          status: e.status,
        },
      ])
    );

    const selectedEmp = !isAll ? empMap.get(targetId) || null : null;
    if (!isAll && !selectedEmp) {
      return NextResponse.json(
        { success: false, error: "Employee not found." },
        { status: 404 }
      );
    }

    const resolveActor = (empId?: string | null, fallbackName?: string | null) => {
      const found = empId ? empMap.get(empId) : undefined;
      return {
        actorId: empId ?? found?.id ?? null,
        actorName: found?.name || fallbackName || "System User",
        actorDepartment: found?.department || null,
        actorRole: found?.designation || null,
      };
    };

    const anyDb = db as unknown as Record<
      string,
      { findMany?: (args: any) => Promise<any[]> } | undefined
    >;

    const safeFindMany = async <T>(
      modelName: string,
      fn: () => Promise<T[]>
    ): Promise<T[]> => {
      try {
        if (!anyDb[modelName]?.findMany) return [];
        return await fn();
      } catch (e) {
        console.warn(`[user-activity] Skipping ${modelName}:`, e);
        return [];
      }
    };

    const loadLiveLogs = async () => {
      if (anyDb.userActivityLog?.findMany) {
        return db.userActivityLog.findMany({
          ...(isAll
            ? {}
            : { where: { OR: [{ userId: targetId }, { employeeId: targetId }] } }),
          orderBy: { createdAt: "desc" },
          take: isAll ? 250 : 400,
        });
      }
      try {
        if (isAll) {
          return await db.$queryRaw<
            Array<{
              id: string;
              userId: string;
              employeeId: string | null;
              actorName: string;
              suite: string;
              module: string;
              action: string;
              entityId: string | null;
              entityRef: string | null;
              summary: string;
              metadata: unknown;
              createdAt: Date;
            }>
          >`
            SELECT "id", "userId", "employeeId", "actorName", "suite", "module", "action", "entityId", "entityRef", "summary", "metadata", "createdAt"
            FROM "user_activity_logs"
            ORDER BY "createdAt" DESC
            LIMIT 250
          `;
        }
        return await db.$queryRaw<
          Array<{
            id: string;
            userId: string;
            employeeId: string | null;
            actorName: string;
            suite: string;
            module: string;
            action: string;
            entityId: string | null;
            entityRef: string | null;
            summary: string;
            metadata: unknown;
            createdAt: Date;
          }>
        >`
          SELECT "id", "userId", "employeeId", "actorName", "suite", "module", "action", "entityId", "entityRef", "summary", "metadata", "createdAt"
          FROM "user_activity_logs"
          WHERE "userId" = ${targetId} OR "employeeId" = ${targetId}
          ORDER BY "createdAt" DESC
          LIMIT 400
        `;
      } catch {
        return [];
      }
    };

    const lim = (single: number, all: number) => (isAll ? all : single);

    const [
      liveLogs,
      deals,
      leads,
      prospects,
      funnelEntries,
      quotations,
      payments,
      operations,
      tasks,
      clients,
      companies,
      attendances,
      leaveRequests,
      reimbursements,
      helpdesks,
      resignations,
      chatMessages,
    ] = await Promise.all([
      loadLiveLogs(),
      safeFindMany("deal", () =>
        db.deal.findMany({
          ...(isAll
            ? {}
            : { where: { OR: [{ assignedEmployeeId: targetId }, { partnerBdmId: targetId }] } }),
          select: {
            id: true,
            dealNumber: true,
            title: true,
            companyName: true,
            totalValue: true,
            value: true,
            accountsStatus: true,
            assignedEmployeeId: true,
            partnerBdmId: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(150, 60),
        })
      ),
      safeFindMany("lead", () =>
        db.lead.findMany({
          ...(isAll
            ? {}
            : { where: { OR: [{ assignedEmployeeId: targetId }, { createdById: targetId }] } }),
          select: {
            id: true,
            leadNumber: true,
            name: true,
            companyName: true,
            status: true,
            createdById: true,
            assignedEmployeeId: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(120, 45),
        })
      ),
      safeFindMany("prospectRow", () =>
        db.prospectRow.findMany({
          ...(isAll ? {} : { where: { assignedBdmId: targetId } }),
          select: { id: true, data: true, assignedBdmId: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: lim(100, 35),
        })
      ),
      safeFindMany("salesFunnelEntry", () =>
        db.salesFunnelEntry.findMany({
          ...(isAll ? {} : { where: { bdmId: targetId } }),
          select: {
            id: true,
            companyName: true,
            contactPersonName: true,
            phone: true,
            status: true,
            ticketSize: true,
            bdmId: true,
            importedAt: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: "desc" },
          take: lim(120, 45),
        })
      ),
      safeFindMany("quotation", () =>
        db.quotation.findMany({
          ...(isAll ? {} : { where: { preparedById: targetId } }),
          select: {
            id: true,
            quotationNumber: true,
            clientName: true,
            companyName: true,
            grandTotal: true,
            status: true,
            preparedById: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(100, 40),
        })
      ),
      safeFindMany("paymentRecord", () =>
        db.paymentRecord.findMany({
          ...(isAll
            ? {}
            : { where: { OR: [{ recordedById: targetId }, { verifiedById: targetId }] } }),
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            status: true,
            bankType: true,
            recordedById: true,
            verifiedById: true,
            verifiedAt: true,
            createdAt: true,
            client: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: lim(150, 60),
        })
      ),
      safeFindMany("internalOperation", () =>
        db.internalOperation.findMany({
          ...(isAll
            ? {}
            : {
                where: {
                  OR: [
                    { assignedTlId: targetId },
                    { assignedTmId: targetId },
                    { caCs1Id: targetId },
                    { caCs2Id: targetId },
                  ],
                },
              }),
          select: {
            id: true,
            operationNumber: true,
            serviceName: true,
            internalStage: true,
            stage: true,
            assignedTlId: true,
            assignedTmId: true,
            caCs1Id: true,
            caCs2Id: true,
            createdAt: true,
            updatedAt: true,
            deal: { select: { companyName: true, dealNumber: true } },
          },
          orderBy: { updatedAt: "desc" },
          take: lim(150, 55),
        })
      ),
      safeFindMany("crmTask", () =>
        db.crmTask.findMany({
          ...(isAll
            ? {}
            : { where: { OR: [{ assignedById: targetId }, { assignedToId: targetId }] } }),
          select: {
            id: true,
            title: true,
            priority: true,
            status: true,
            assignedById: true,
            assignedToId: true,
            startedAt: true,
            endedAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(120, 45),
        })
      ),
      safeFindMany("client", () =>
        db.client.findMany({
          ...(isAll
            ? {}
            : { where: { OR: [{ createdById: targetId }, { assignedEmployeeId: targetId }] } }),
          select: {
            id: true,
            clientNumber: true,
            name: true,
            companyName: true,
            createdById: true,
            assignedEmployeeId: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(100, 35),
        })
      ),
      safeFindMany("company", () =>
        db.company.findMany({
          ...(isAll ? {} : { where: { createdById: targetId } }),
          select: { id: true, name: true, companyType: true, createdById: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: lim(100, 35),
        })
      ),
      safeFindMany("attendance", () =>
        db.attendance.findMany({
          ...(isAll ? {} : { where: { employeeId: targetId } }),
          select: {
            id: true,
            employeeId: true,
            date: true,
            clockInTime: true,
            clockOutTime: true,
            status: true,
            totalActiveHours: true,
            createdAt: true,
          },
          orderBy: { date: "desc" },
          take: lim(90, 50),
        })
      ),
      safeFindMany("leaveRequest", () =>
        db.leaveRequest.findMany({
          ...(isAll ? {} : { where: { employeeId: targetId } }),
          select: {
            id: true,
            employeeId: true,
            leaveType: true,
            startDate: true,
            endDate: true,
            totalDays: true,
            finalStatus: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(60, 30),
        })
      ),
      safeFindMany("reimbursement", () =>
        db.reimbursement.findMany({
          ...(isAll ? {} : { where: { employeeId: targetId } }),
          select: {
            id: true,
            employeeId: true,
            title: true,
            amount: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(60, 30),
        })
      ),
      safeFindMany("hrmsHelpdesk", () =>
        db.hrmsHelpdesk.findMany({
          ...(isAll ? {} : { where: { employeeId: targetId } }),
          select: {
            id: true,
            employeeId: true,
            ticketNumber: true,
            subject: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(60, 30),
        })
      ),
      safeFindMany("resignation", () =>
        db.resignation.findMany({
          ...(isAll ? {} : { where: { employeeId: targetId } }),
          select: {
            id: true,
            employeeId: true,
            status: true,
            resignationDate: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: lim(20, 15),
        })
      ),
      safeFindMany("chatMessage", () =>
        db.chatMessage.findMany({
          where: isAll ? { isDeleted: false } : { senderId: targetId, isDeleted: false },
          select: {
            id: true,
            senderId: true,
            content: true,
            conversationId: true,
            createdAt: true,
            conversation: { select: { name: true, isGroup: true } },
          },
          orderBy: { createdAt: "desc" },
          take: lim(60, 30),
        })
      ),
    ]);

    const merged: TimelineEventItem[] = [];
    const seenKeys = new Set<string>();

    const pushEvent = (evt: TimelineEventItem) => {
      if (evt.entityId) {
        const dedupKey = `${evt.module}:${evt.action}:${evt.entityId}:${evt.actorId || ""}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);
      }
      merged.push(evt);
    };

    // 1. Live UserActivityLog entries take priority
    for (const log of liveLogs) {
      const actor = resolveActor(log.employeeId || log.userId, log.actorName);
      pushEvent({
        id: `log-${log.id}`,
        ...actor,
        suite: log.suite,
        module: log.module,
        action: log.action,
        entityId: log.entityId,
        entityRef: log.entityRef,
        summary: log.summary,
        metadata: (log.metadata as Record<string, unknown> | null) ?? null,
        createdAt: new Date(log.createdAt).toISOString(),
        source: "LIVE_LOG",
      });
    }

    // 2. Historical CRM & HRMS records
    for (const d of deals) {
      const val = Number(d.totalValue || d.value || 0).toLocaleString("en-IN");
      const ref = `${d.dealNumber || "Deal"} • ${d.companyName}`;
      const actor = resolveActor(d.assignedEmployeeId || d.partnerBdmId);
      pushEvent({
        id: `hist-deal-${d.id}`,
        ...actor,
        suite: "CRM",
        module: "DEALS",
        action: "CREATED",
        entityId: d.id,
        entityRef: ref,
        summary: `Deal ${d.dealNumber || ""} (₹${val}) for ${d.companyName} — ${d.accountsStatus}`.trim(),
        metadata: { amount: Number(d.totalValue || d.value || 0), href: `/crm/deals?dealId=${d.id}` },
        createdAt: d.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const l of leads) {
      const ref = `${l.leadNumber} • ${l.companyName || l.name}`;
      const actor = resolveActor(l.createdById || l.assignedEmployeeId);
      pushEvent({
        id: `hist-lead-${l.id}`,
        ...actor,
        suite: "CRM",
        module: "LEADS",
        action: "CREATED",
        entityId: l.id,
        entityRef: ref,
        summary: `Lead ${l.leadNumber} (${l.name}${l.companyName ? ` - ${l.companyName}` : ""}) — ${l.status}`,
        metadata: { href: "/crm/leads" },
        createdAt: l.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const p of prospects) {
      const dataObj = (p.data as Record<string, unknown>) || {};
      const label = String(
        dataObj.companyName || dataObj.name || dataObj.Company || dataObj.Name || "Prospect Row"
      );
      const actor = resolveActor(p.assignedBdmId);
      pushEvent({
        id: `hist-prospect-${p.id}`,
        ...actor,
        suite: "CRM",
        module: "PROSPECTS",
        action: "CREATED",
        entityId: p.id,
        entityRef: label,
        summary: `Assigned Prospect "${label}"`,
        metadata: { href: "/crm/prospects" },
        createdAt: p.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const f of funnelEntries) {
      const label = f.companyName || f.contactPersonName || f.phone || "Funnel Lead";
      const actor = resolveActor(f.bdmId);
      pushEvent({
        id: `hist-funnel-${f.id}`,
        ...actor,
        suite: "CRM",
        module: "SALES_FUNNEL",
        action: "CREATED",
        entityId: f.id,
        entityRef: label,
        summary: `Sales Funnel entry "${label}" (${f.status}${f.ticketSize ? ` • ₹${Number(f.ticketSize).toLocaleString("en-IN")}` : ""})`,
        metadata: { href: "/crm/sales-funnel" },
        createdAt: (f.importedAt || f.updatedAt).toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const q of quotations) {
      const ref = `${q.quotationNumber} • ${q.companyName || q.clientName}`;
      const actor = resolveActor(q.preparedById);
      pushEvent({
        id: `hist-quote-${q.id}`,
        ...actor,
        suite: "CRM",
        module: "QUOTATIONS",
        action: "CREATED",
        entityId: q.id,
        entityRef: ref,
        summary: `Prepared Quotation ${q.quotationNumber} (₹${Number(q.grandTotal).toLocaleString("en-IN")}) for ${q.companyName || q.clientName} — ${q.status}`,
        metadata: { href: "/crm/quotations" },
        createdAt: q.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const pay of payments) {
      const ref = `${pay.receiptNumber} • ${pay.client.name}`;
      if (pay.recordedById && (isAll || pay.recordedById === targetId)) {
        pushEvent({
          id: `hist-pay-rec-${pay.id}`,
          ...resolveActor(pay.recordedById),
          suite: "CRM",
          module: "PAYMENTS",
          action: "CREATED",
          entityId: pay.id,
          entityRef: ref,
          summary: `Logged Payment ${pay.receiptNumber} (₹${Number(pay.amount).toLocaleString("en-IN")} • ${pay.bankType}) for ${pay.client.name}`,
          metadata: { href: "/crm/payments" },
          createdAt: pay.createdAt.toISOString(),
          source: "HISTORICAL",
        });
      }
      if (pay.verifiedById && pay.verifiedAt && (isAll || pay.verifiedById === targetId)) {
        pushEvent({
          id: `hist-pay-ver-${pay.id}`,
          ...resolveActor(pay.verifiedById),
          suite: "CRM",
          module: "PAYMENTS",
          action: "VERIFIED",
          entityId: pay.id,
          entityRef: ref,
          summary: `Verified Payment ${pay.receiptNumber} (₹${Number(pay.amount).toLocaleString("en-IN")}) for ${pay.client.name}`,
          metadata: { href: "/crm/payments" },
          createdAt: pay.verifiedAt.toISOString(),
          source: "HISTORICAL",
        });
      }
    }

    for (const op of operations) {
      const ref = `${op.operationNumber} • ${op.deal.companyName}`;
      const actor = resolveActor(op.assignedTmId || op.assignedTlId || op.caCs1Id || op.caCs2Id);
      pushEvent({
        id: `hist-op-${op.id}`,
        ...actor,
        suite: "CRM",
        module: "OPERATIONS",
        action: op.stage === "QUALITY" ? "SENT_TO_QUALITY" : "UPDATED",
        entityId: op.id,
        entityRef: ref,
        summary: `Operation ${op.operationNumber} (${op.serviceName} • ${op.deal.companyName}) — ${op.internalStage}`,
        metadata: { href: "/crm/operations" },
        createdAt: op.updatedAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const t of tasks) {
      if (t.assignedById && (isAll || t.assignedById === targetId)) {
        pushEvent({
          id: `hist-task-create-${t.id}`,
          ...resolveActor(t.assignedById),
          suite: "CRM",
          module: "TASKS",
          action: "CREATED",
          entityId: t.id,
          entityRef: t.title,
          summary: `Assigned CRM Task "${t.title}" (${t.priority})`,
          metadata: { href: "/crm/tasks" },
          createdAt: t.createdAt.toISOString(),
          source: "HISTORICAL",
        });
      }
      if (t.assignedToId && t.startedAt && (isAll || t.assignedToId === targetId)) {
        pushEvent({
          id: `hist-task-start-${t.id}`,
          ...resolveActor(t.assignedToId),
          suite: "CRM",
          module: "TASKS",
          action: "STARTED",
          entityId: t.id,
          entityRef: t.title,
          summary: `Started CRM Task "${t.title}"`,
          metadata: { href: "/crm/tasks" },
          createdAt: t.startedAt.toISOString(),
          source: "HISTORICAL",
        });
      }
      if (t.assignedToId && t.endedAt && (isAll || t.assignedToId === targetId)) {
        pushEvent({
          id: `hist-task-end-${t.id}`,
          ...resolveActor(t.assignedToId),
          suite: "CRM",
          module: "TASKS",
          action: "COMPLETED",
          entityId: t.id,
          entityRef: t.title,
          summary: `Completed CRM Task "${t.title}"`,
          metadata: { href: "/crm/tasks" },
          createdAt: t.endedAt.toISOString(),
          source: "HISTORICAL",
        });
      }
    }

    for (const c of clients) {
      const ref = `${c.clientNumber} • ${c.name}`;
      const actor = resolveActor(c.createdById || c.assignedEmployeeId);
      pushEvent({
        id: `hist-client-${c.id}`,
        ...actor,
        suite: "CRM",
        module: "CLIENTS",
        action: "CREATED",
        entityId: c.id,
        entityRef: ref,
        summary: `Client ${c.clientNumber} (${c.name}${c.companyName ? ` • ${c.companyName}` : ""})`,
        metadata: { href: "/crm/clients" },
        createdAt: c.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const co of companies) {
      const actor = resolveActor(co.createdById);
      pushEvent({
        id: `hist-company-${co.id}`,
        ...actor,
        suite: "CRM",
        module: "COMPANIES",
        action: "CREATED",
        entityId: co.id,
        entityRef: co.name,
        summary: `Company "${co.name}"${co.companyType ? ` (${co.companyType})` : ""}`,
        metadata: { href: "/crm/companies" },
        createdAt: co.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const att of attendances) {
      const dateStr = toIstDateKey(att.date);
      const actor = resolveActor(att.employeeId);
      if (att.clockInTime) {
        const istTime = att.clockInTime.toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        });
        pushEvent({
          id: `hist-att-in-${att.id}`,
          ...actor,
          suite: "HRMS",
          module: "ATTENDANCE",
          action: "CLOCKED_IN",
          entityId: att.id,
          entityRef: dateStr,
          summary: `Clocked In at ${istTime} IST (${att.status})`,
          metadata: { href: "/hrms/attendance" },
          createdAt: att.clockInTime.toISOString(),
          source: "HISTORICAL",
        });
      }
      if (att.clockOutTime) {
        const istTime = att.clockOutTime.toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        });
        pushEvent({
          id: `hist-att-out-${att.id}`,
          ...actor,
          suite: "HRMS",
          module: "ATTENDANCE",
          action: "CLOCKED_OUT",
          entityId: att.id,
          entityRef: dateStr,
          summary: `Clocked Out at ${istTime} IST (${att.totalActiveHours.toFixed(1)}h logged)`,
          metadata: { href: "/hrms/attendance" },
          createdAt: att.clockOutTime.toISOString(),
          source: "HISTORICAL",
        });
      }
    }

    for (const lv of leaveRequests) {
      const actor = resolveActor(lv.employeeId);
      pushEvent({
        id: `hist-leave-${lv.id}`,
        ...actor,
        suite: "HRMS",
        module: "LEAVE",
        action: "CREATED",
        entityId: lv.id,
        entityRef: `${lv.leaveType} (${lv.totalDays}d)`,
        summary: `Applied for ${lv.leaveType} (${lv.totalDays} day${lv.totalDays === 1 ? "" : "s"}) — ${lv.finalStatus}`,
        metadata: { href: "/hrms/leave" },
        createdAt: lv.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const rb of reimbursements) {
      const actor = resolveActor(rb.employeeId);
      pushEvent({
        id: `hist-reimb-${rb.id}`,
        ...actor,
        suite: "HRMS",
        module: "REIMBURSEMENTS",
        action: "CREATED",
        entityId: rb.id,
        entityRef: rb.title,
        summary: `Submitted Reimbursement "${rb.title}" (₹${rb.amount.toLocaleString("en-IN")}) — ${rb.status}`,
        metadata: { href: "/hrms/reimbursements" },
        createdAt: rb.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const hd of helpdesks) {
      const actor = resolveActor(hd.employeeId);
      pushEvent({
        id: `hist-hd-${hd.id}`,
        ...actor,
        suite: "HRMS",
        module: "HELPDESK",
        action: "CREATED",
        entityId: hd.id,
        entityRef: hd.ticketNumber,
        summary: `Raised Helpdesk Ticket ${hd.ticketNumber}: ${hd.subject} (${hd.status})`,
        metadata: { href: "/hrms/helpdesk" },
        createdAt: hd.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const resg of resignations) {
      const actor = resolveActor(resg.employeeId);
      pushEvent({
        id: `hist-resg-${resg.id}`,
        ...actor,
        suite: "HRMS",
        module: "RESIGNATIONS",
        action: "CREATED",
        entityId: resg.id,
        entityRef: toIstDateKey(resg.resignationDate),
        summary: `Submitted Resignation (${resg.status})`,
        metadata: { href: "/hrms/resignations" },
        createdAt: resg.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    for (const msg of chatMessages) {
      const convLabel = msg.conversation.isGroup
        ? msg.conversation.name || "Group Chat"
        : "Direct Message";
      const text = msg.content || "[Attachment]";
      const snippet = text.length > 70 ? `${text.slice(0, 70)}...` : text;
      const actor = resolveActor(msg.senderId);
      pushEvent({
        id: `hist-chat-${msg.id}`,
        ...actor,
        suite: "CHAT",
        module: "CHAT",
        action: "CREATED",
        entityId: msg.id,
        entityRef: convLabel,
        summary: `Sent message in ${convLabel}: "${snippet}"`,
        metadata: { href: "/chat" },
        createdAt: msg.createdAt.toISOString(),
        source: "HISTORICAL",
      });
    }

    // Apply Date & Search filters first so suiteCounts & moduleCounts reflect the active search/date window
    const baseFiltered = merged.filter((evt) => {
      if (fromDate || toDate) {
        const key = toIstDateKey(evt.createdAt);
        if (fromDate && key < fromDate) return false;
        if (toDate && key > toDate) return false;
      }
      if (search) {
        const hay = `${evt.actorName} ${evt.summary} ${evt.entityRef || ""} ${evt.action} ${evt.module} ${evt.suite}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const suiteCounts = {
      ALL: baseFiltered.length,
      CRM: 0,
      HRMS: 0,
      CHAT_AUTH: 0,
    };
    const moduleCounts: Record<string, number> = {};

    for (const evt of baseFiltered) {
      if (evt.suite === "CRM") suiteCounts.CRM += 1;
      else if (evt.suite === "HRMS") suiteCounts.HRMS += 1;
      else suiteCounts.CHAT_AUTH += 1;

      moduleCounts[evt.module] = (moduleCounts[evt.module] || 0) + 1;
    }

    const finalEvents = baseFiltered
      .filter((evt) => {
        if (suiteFilter === "CRM" && evt.suite !== "CRM") return false;
        if (suiteFilter === "HRMS" && evt.suite !== "HRMS") return false;
        if (suiteFilter === "CHAT_AUTH" && evt.suite !== "CHAT" && evt.suite !== "AUTH") return false;
        if (moduleFilter !== "ALL" && evt.module !== moduleFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, isAll ? 200 : 500);

    return NextResponse.json({
      success: true,
      employee: selectedEmp,
      events: finalEvents,
      suiteCounts,
      moduleCounts,
    });
  } catch (err: unknown) {
    console.error("[GET /api/settings/user-activity Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load user activity.",
      },
      { status: 500 }
    );
  }
}

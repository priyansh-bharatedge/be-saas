import { db } from "@/lib/db";
import { transporter } from "@/lib/mail";

const IST_OFFSET_MS = 330 * 60 * 1000;
const SALES_FUNNEL_URL = "https://one.bharat-edge.com/crm/sales-funnel";

function getIstTodayParts(now: Date = new Date()): {
  todayKey: string;
  todayDisplay: string;
} {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const todayKey = ist.toISOString().slice(0, 10);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const [y, m, d] = todayKey.split("-");
  const todayDisplay = `${d} ${months[Number(m) - 1] || m} ${y}`;
  return { todayKey, todayDisplay };
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateDisplay(d: Date | null | undefined): string {
  if (!d) return "—";
  const iso = new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const [y, m, day] = iso.split("-");
  return `${day}-${m}-${y}`;
}

export interface MorningReminderLeadRow {
  id: string;
  name: string;
  company: string;
  number: string;
  email: string;
  serviceInquired: string;
  ticketSize: number;
  status: string;
  followUpDate: string;
  remark: string;
}

export interface MorningReminderBdmPreview {
  bdmId: string;
  bdmName: string;
  bdmEmail: string;
  subject: string;
  leadCount: number;
  leads: MorningReminderLeadRow[];
  html: string;
}

function renderMorningReminderEmailHtml(params: {
  bdmName: string;
  leads: MorningReminderLeadRow[];
}): string {
  const { bdmName, leads } = params;

  const rowsHtml = leads
    .map((l, idx) => {
      const isIntro = l.status.trim().toLowerCase() === "introduction";
      const badgeBg = isIntro ? "#EDE9FE" : "#DBEAFE";
      const badgeText = isIntro ? "#5B21B6" : "#1E40AF";
      const ticketFormatted = `₹${Number(l.ticketSize || 0).toLocaleString("en-IN", {
        maximumFractionDigits: 0,
      })}`;

      return `
        <tr style="border-bottom: 1px solid #E2E8F0;">
          <td style="padding: 10px 8px; font-size: 12px; color: #64748B;">${idx + 1}</td>
          <td style="padding: 10px 8px; font-size: 12px; font-weight: 600; color: #0F172A;">${escapeHtml(l.name)}</td>
          <td style="padding: 10px 8px; font-size: 12px; color: #334155;">${escapeHtml(l.company)}</td>
          <td style="padding: 10px 8px; font-size: 12px; color: #334155; font-family: monospace;">${escapeHtml(l.number)}</td>
          <td style="padding: 10px 8px; font-size: 12px; color: #334155;">${escapeHtml(l.email)}</td>
          <td style="padding: 10px 8px; font-size: 12px; color: #334155;">${escapeHtml(l.serviceInquired)}</td>
          <td style="padding: 10px 8px; font-size: 12px; font-weight: 600; color: #0F172A; white-space: nowrap;">${ticketFormatted}</td>
          <td style="padding: 10px 8px; font-size: 11px;">
            <span style="display: inline-block; padding: 3px 8px; border-radius: 9999px; background-color: ${badgeBg}; color: ${badgeText}; font-weight: 700;">
              ${escapeHtml(l.status)}
            </span>
          </td>
          <td style="padding: 10px 8px; font-size: 12px; color: #334155; white-space: nowrap;">${escapeHtml(l.followUpDate)}</td>
          <td style="padding: 10px 8px; font-size: 12px; color: #475569;">${escapeHtml(l.remark)}</td>
        </tr>`;
    })
    .join("");

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Daily Follow-Up Reminder</title>
</head>
<body style="margin: 0; padding: 24px; background-color: #FCFAF7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A;">
  <div style="max-width: 960px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(15, 23, 42, 0.06);">
    <div style="background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%); padding: 22px 28px; color: #FFFFFF;">
      <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #F0944D;">BharatEdge CRM • Sales Funnel</div>
      <h1 style="margin: 6px 0 0; font-size: 20px; font-weight: 800;">Daily Follow-Up Reminder</h1>
    </div>

    <div style="padding: 24px 28px;">
      <p style="margin: 0 0 12px; font-size: 15px; font-weight: 700; color: #0F172A;">Hi ${escapeHtml(bdmName)},</p>
      <p style="margin: 0 0 20px; font-size: 13px; line-height: 1.6; color: #475569;">
        Here is the follow-up reminder for you. Below is your data for leads currently in <strong>Introduction</strong> or <strong>Prospect</strong> status — you have to take follow-up today:
      </p>

      <div style="overflow-x: auto; border: 1px solid #E2E8F0; border-radius: 12px;">
        <table style="width: 100%; border-collapse: collapse; text-align: left;">
          <thead>
            <tr style="background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748B;">
              <th style="padding: 10px 8px;">#</th>
              <th style="padding: 10px 8px;">Name</th>
              <th style="padding: 10px 8px;">Company</th>
              <th style="padding: 10px 8px;">Number</th>
              <th style="padding: 10px 8px;">Email</th>
              <th style="padding: 10px 8px;">Service Inquired</th>
              <th style="padding: 10px 8px;">Ticket Size</th>
              <th style="padding: 10px 8px;">Status</th>
              <th style="padding: 10px 8px;">Follow-Up Date</th>
              <th style="padding: 10px 8px;">Remark</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>

      <div style="margin-top: 24px; text-align: left;">
        <a href="${SALES_FUNNEL_URL}" style="display: inline-block; padding: 11px 22px; background-color: #F0944D; color: #FFFFFF; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 10px;">
          Open My Sales Funnel Sheet &rarr;
        </a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export async function runMorningFollowUpReminder(params?: {
  dryRun?: boolean;
}): Promise<{
  dryRun: boolean;
  todayKey: string;
  todayDisplay: string;
  totalLeads: number;
  bdmCount: number;
  emailsSent: number;
  failures: Array<{ bdmEmail: string; error: string }>;
  previews: MorningReminderBdmPreview[];
}> {
  const dryRun = Boolean(params?.dryRun);
  const { todayKey, todayDisplay } = getIstTodayParts(new Date());

  // Query active leads in BDM sheets (excluding Open Sheet) where status is Introduction or prospect ONLY
  const candidates = await db.salesFunnelEntry.findMany({
    where: {
      isOpenPool: false,
      OR: [
        { status: { equals: "Introduction", mode: "insensitive" } },
        { status: { equals: "prospect", mode: "insensitive" } },
      ],
    },
    include: {
      bdm: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
        },
      },
    },
    orderBy: [{ ticketSize: "desc" }, { importedAt: "desc" }],
  });

  // Strict filter: effectiveFollowUpDate must match today (IST)
  const dueToday = candidates.filter((entry) => {
    const statusLower = (entry.status || "").trim().toLowerCase();
    if (statusLower !== "introduction" && statusLower !== "prospect") return false;

    const effectiveDate =
      entry.followUpApprovalStatus === "APPROVED" && entry.approvedFollowUpDate
        ? entry.approvedFollowUpDate
        : entry.followUpDate;

    if (!effectiveDate) return false;
    const dateKey = effectiveDate.toISOString().slice(0, 10);
    return dateKey === todayKey;
  });

  // Group by BDM email
  const bdmGroupMap = new Map<
    string,
    {
      bdmId: string;
      bdmName: string;
      bdmEmail: string;
      leads: MorningReminderLeadRow[];
    }
  >();

  for (const entry of dueToday) {
    const email = (entry.bdmEmail || entry.bdm?.workEmail || "").trim().toLowerCase();
    if (!email) continue;

    const bdmName = entry.bdm
      ? `${entry.bdm.firstName} ${entry.bdm.lastName}`.trim()
      : email;

    const effectiveDate =
      entry.followUpApprovalStatus === "APPROVED" && entry.approvedFollowUpDate
        ? entry.approvedFollowUpDate
        : entry.followUpDate;

    const group = bdmGroupMap.get(email) || {
      bdmId: entry.bdmId,
      bdmName,
      bdmEmail: email,
      leads: [],
    };

    group.leads.push({
      id: entry.id,
      name: entry.contactPersonName || "—",
      company: entry.companyName || "—",
      number: entry.phone || "—",
      email: entry.email || "—",
      serviceInquired: entry.serviceInquired || "—",
      ticketSize: Number(entry.ticketSize || 0),
      status: entry.status,
      followUpDate: formatDateDisplay(effectiveDate),
      remark: entry.remark || "—",
    });

    bdmGroupMap.set(email, group);
  }

  const previews: MorningReminderBdmPreview[] = [];
  let emailsSent = 0;
  const failures: Array<{ bdmEmail: string; error: string }> = [];

  const smtpUser = process.env.SMTP_USER || "testerbemain@gmail.com";
  const smtpFrom = process.env.SMTP_FROM || `"BharatEdge Services" <${smtpUser}>`;

  for (const group of bdmGroupMap.values()) {
    const subject = `Daily Follow-Up Reminder (${todayDisplay}) – ${group.leads.length} Introduction & Prospect Leads for Today`;
    const html = renderMorningReminderEmailHtml({
      bdmName: group.bdmName,
      leads: group.leads,
    });

    previews.push({
      bdmId: group.bdmId,
      bdmName: group.bdmName,
      bdmEmail: group.bdmEmail,
      subject,
      leadCount: group.leads.length,
      leads: group.leads,
      html,
    });

    if (!dryRun) {
      try {
        await transporter.sendMail({
          from: smtpFrom,
          to: group.bdmEmail,
          subject,
          html,
        });
        emailsSent++;
      } catch (err: unknown) {
        failures.push({
          bdmEmail: group.bdmEmail,
          error: err instanceof Error ? err.message : "SMTP send error",
        });
      }
    }
  }

  return {
    dryRun,
    todayKey,
    todayDisplay,
    totalLeads: dueToday.length,
    bdmCount: previews.length,
    emailsSent,
    failures,
    previews,
  };
}

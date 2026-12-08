import { PrismaClient, TrackerStatus } from "@prisma/client";
import { calculateNetWorkingDuration } from "../lib/hrms/attendance-duration";

const prisma = new PrismaClient();

async function main() {
  console.log("Starting idempotent break-inclusive attendance backfill...");

  const records = await prisma.attendance.findMany({
    include: {
      sessions: {
        select: {
          startTime: true,
          endTime: true,
          status: true,
          durationMinutes: true,
        },
      },
      breaks: {
        select: {
          breakInAt: true,
          breakOutAt: true,
          durationMinutes: true,
        },
      },
    },
    orderBy: [{ date: "asc" }],
  });

  console.log(`Scanned ${records.length} attendance records.`);

  let updatedCount = 0;
  let skippedNoPunches = 0;
  let skippedOngoing = 0;
  let unchangedCount = 0;

  for (const r of records) {
    // Only recalculate completed/closed records (leave live ongoing shifts untouched)
    if (r.currentStatus !== TrackerStatus.CLOCKED_OUT && !r.clockOutTime) {
      skippedOngoing++;
      continue;
    }

    if (!r.clockInTime && r.sessions.length === 0) {
      skippedNoPunches++;
      continue;
    }

    // Preserve records that have zero break history and zero sessions (e.g. manual SUPER_ADMIN hour overrides)
    if (r.sessions.length === 0 && r.breaks.length === 0 && (r.totalBreakMinutes || 0) === 0) {
      unchangedCount++;
      continue;
    }

    // Recompute strictly from raw punch/session timestamps (never from storedTotalActiveHours)
    const durationResult = calculateNetWorkingDuration({
      clockInTime: r.clockInTime,
      clockOutTime: r.clockOutTime,
      currentStatus: r.currentStatus,
      sessions: r.sessions,
      breaks: r.breaks,
      totalBreakMinutes: r.totalBreakMinutes,
      storedTotalActiveHours: null,
    });

    const newNetHours = durationResult.netHours;
    const prevNetHours = Number((r.totalActiveHours || 0).toFixed(2));

    if (Math.abs(newNetHours - prevNetHours) >= 0.01) {
      await prisma.attendance.update({
        where: { id: r.id },
        data: {
          totalActiveHours: newNetHours,
        },
      });
      updatedCount++;
      if (updatedCount <= 25) {
        console.log(
          `Updated ${r.id} (${r.date.toISOString().slice(0, 10)}): ${prevNetHours}h -> ${newNetHours}h (breaks: ${r.totalBreakMinutes}m)`
        );
      }
    } else {
      unchangedCount++;
    }
  }

  console.log("Backfill complete:");
  console.log(`  Total scanned:     ${records.length}`);
  console.log(`  Updated:           ${updatedCount}`);
  console.log(`  Already accurate:  ${unchangedCount}`);
  console.log(`  Skipped ongoing:   ${skippedOngoing}`);
  console.log(`  Skipped no punch:  ${skippedNoPunches}`);
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

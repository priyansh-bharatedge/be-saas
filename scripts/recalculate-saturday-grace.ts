import "dotenv/config";
import { AttendanceStatus, PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const IST_OFFSET_MS = 330 * 60 * 1000;

function getIstDayAndMinutes(date: Date): {
  dayOfWeek: number;
  minutesSinceMidnight: number;
  isoDate: string;
} {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    dayOfWeek: ist.getUTCDay(),
    minutesSinceMidnight: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
    isoDate: ist.toISOString().slice(0, 10),
  };
}

async function main() {
  const shiftUpdate = await db.shift.updateMany({
    where: {
      name: "Saturday Shift",
      startTimeIST: "10:00",
      flexEndIST: "10:00",
    },
    data: {
      flexEndIST: "10:15",
    },
  });
  console.log(`Updated Saturday Shift records: ${shiftUpdate.count}`);

  const candidates = await db.attendance.findMany({
    where: {
      clockInTime: { not: null },
      OR: [
        { isLateComing: true },
        { arrivalCategory: "LATE_MARK" },
        { status: AttendanceStatus.LATE },
      ],
    },
    select: {
      id: true,
      date: true,
      clockInTime: true,
      status: true,
      isLateComing: true,
      arrivalCategory: true,
    },
  });

  let fixedCount = 0;
  for (const row of candidates) {
    if (!row.clockInTime) continue;
    const ist = getIstDayAndMinutes(row.clockInTime);
    if (ist.dayOfWeek !== 6) continue; // Only Saturdays

    // 10:15 AM IST = 615 minutes; 10:16 AM onward (> 615) remains late
    if (ist.minutesSinceMidnight <= 615) {
      const arrivalCategory = ist.minutesSinceMidnight < 590 ? "ON_TIME" : "FLEX_COMPENSATE";
      const compMins = Math.max(0, ist.minutesSinceMidnight - 600);
      await db.attendance.update({
        where: { id: row.id },
        data: {
          isLateComing: false,
          arrivalCategory,
          compensationMinutesRequired: compMins,
          lateReason: null,
          status:
            row.status === AttendanceStatus.LATE ? AttendanceStatus.PRESENT : row.status,
        },
      });
      fixedCount++;
    }
  }

  console.log(`Cleared false Saturday late marks (<= 10:15 AM IST): ${fixedCount}`);
}

main()
  .catch((err) => {
    console.error("Failed to recalculate Saturday grace:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });

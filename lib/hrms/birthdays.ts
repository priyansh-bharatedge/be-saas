import { NotificationType } from "@prisma/client";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/actions/notifications";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export interface BirthdayPerson {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  department: string;
  designation: string;
  branch: string;
  avatarUrl: string | null;
}

/**
 * Finds all active employees whose dateOfBirth month and day match today in IST (Asia/Kolkata).
 * Safely skips any employee whose dateOfBirth is null/empty or invalid.
 * Automatically sends an idempotent yearly Birthday Wish notification once per year.
 */
export async function getTodaysBirthdaysAndNotify(): Promise<{
  birthdays: BirthdayPerson[];
  istYear: number;
}> {
  const ist = getIstComponents(new Date());
  const employees = await db.employee.findMany({
    where: {
      status: "ACTIVE",
      dateOfBirth: { not: null },
    },
    select: {
      id: true,
      employeeId: true,
      firstName: true,
      lastName: true,
      department: true,
      designation: true,
      branch: true,
      avatarUrl: true,
      workEmail: true,
      dateOfBirth: true,
      lastBirthdayWishYear: true,
    },
    orderBy: { firstName: "asc" },
  });

  const birthdays: BirthdayPerson[] = [];

  for (const emp of employees) {
    if (!emp.dateOfBirth) continue;
    const dob = new Date(emp.dateOfBirth);
    if (isNaN(dob.getTime())) continue;

    // @db.Date values are stored at UTC midnight
    if (dob.getUTCMonth() === ist.month && dob.getUTCDate() === ist.day) {
      birthdays.push({
        id: emp.id,
        employeeId: emp.employeeId,
        firstName: emp.firstName,
        lastName: emp.lastName,
        department: emp.department,
        designation: emp.designation,
        branch: emp.branch,
        avatarUrl: emp.avatarUrl,
      });

      // Idempotent once-per-year birthday wish notification
      if (emp.lastBirthdayWishYear !== ist.year) {
        const updated = await db.employee.updateMany({
          where: {
            id: emp.id,
            OR: [
              { lastBirthdayWishYear: null },
              { lastBirthdayWishYear: { not: ist.year } },
            ],
          },
          data: { lastBirthdayWishYear: ist.year },
        });

        if (updated.count > 0) {
          await createNotification({
            recipientUserId: emp.id,
            recipientEmail: emp.workEmail,
            title: `Happy Birthday, ${emp.firstName}! 🎂`,
            message: `Wishing you a wonderful birthday and a great year ahead from the entire BharatEdge Services family!`,
            type: NotificationType.SUCCESS,
            actionUrl: "/hrms",
          });
        }
      }
    }
  }

  return { birthdays, istYear: ist.year };
}

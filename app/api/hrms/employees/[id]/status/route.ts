import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EmployeeStatus, SystemRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canManageHrEmployeeFields } from "@/lib/auth/profile-policy";
import { isSuperAdminUser } from "@/lib/auth/role-utils";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const isAuthorized = canManageHrEmployeeFields(user) || isSuperAdminUser(user);
    if (!isAuthorized) {
      return NextResponse.json(
        { error: "Forbidden: Only HR or Super Admin can change employee status." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid status. Allowed values: ACTIVE, INACTIVE." },
        { status: 400 }
      );
    }

    const nextStatus = parsed.data.status as EmployeeStatus;

    const target = await db.employee.findUnique({
      where: { id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        systemRole: true,
        status: true,
      },
    });

    if (!target) {
      return NextResponse.json({ error: "Employee record not found." }, { status: 404 });
    }

    if (nextStatus === EmployeeStatus.INACTIVE) {
      if (target.id === user.id) {
        return NextResponse.json(
          { error: "You cannot deactivate your own currently logged-in account." },
          { status: 400 }
        );
      }

      if (target.systemRole === SystemRole.SUPER_ADMIN) {
        return NextResponse.json(
          { error: "The primary Super Admin account cannot be deactivated." },
          { status: 400 }
        );
      }
    }

    const updated = await db.$transaction(async (tx) => {
      return tx.employee.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(nextStatus === EmployeeStatus.INACTIVE
            ? {
                otp: null,
                otpExpiry: null,
                otpAttempts: 0,
                isOnline: false,
              }
            : {}),
        },
        select: {
          id: true,
          status: true,
          firstName: true,
          lastName: true,
        },
      });
    });

    revalidatePath("/hrms/directory");
    revalidatePath("/crm/tasks");
    revalidatePath("/chat");

    return NextResponse.json({
      success: true,
      employee: updated,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update employee status.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

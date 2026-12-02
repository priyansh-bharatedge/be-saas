import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { NotificationType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { createNotification, notifyHRAdmins } from "@/lib/actions/notifications";
import {
  canDeleteEmployeeRecord,
  canManageHrEmployeeFields,
  extractSafeSelfProfileUpdateData,
  findDisallowedSelfEditFields,
  selfProfilePatchSchema,
} from "@/lib/auth/profile-policy";
import { updateEmployeeAction } from "@/lib/actions/employee";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const { id } = await params;
    const isSelf = user.id === id;
    const isHrAuthorized = canManageHrEmployeeFields(user);

    if (!isHrAuthorized && !isSelf) {
      return NextResponse.json(
        { error: "Forbidden: You are not authorized to modify another employee's profile." },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const existing = await db.employee.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Employee record not found." }, { status: 404 });
    }

    if (!isHrAuthorized && isSelf) {
      // Strictly reject any attempt to mutate HR-controlled fields
      const disallowed = findDisallowedSelfEditFields(
        body,
        existing as unknown as Record<string, unknown>
      );
      if (disallowed.length > 0) {
        return NextResponse.json(
          {
            error: `Forbidden: Employees cannot modify HR-controlled fields (${disallowed.join(", ")}). Please contact HR.`,
          },
          { status: 403 }
        );
      }

      // Extract only allowed self-editable personal keys
      const allowedPayload: Record<string, unknown> = {};
      const allowedKeys = [
        "phone",
        "personalPhone",
        "contactNumber",
        "personalEmail",
        "currentAddress",
        "permanentAddress",
        "emergencyFirstName",
        "emergencyLastName",
        "emergencyNumber",
        "emergencyRelationship",
        "avatarUrl",
        "passportPhotoUrl",
      ];
      for (const k of allowedKeys) {
        if (Object.prototype.hasOwnProperty.call(body, k)) {
          allowedPayload[k] = body[k];
        }
      }

      const parsed = selfProfilePatchSchema.safeParse(allowedPayload);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid self-profile update data." },
          { status: 400 }
        );
      }

      const updateData = extractSafeSelfProfileUpdateData(parsed.data);
      if (Object.keys(updateData).length === 0) {
        return NextResponse.json(
          { error: "No editable personal profile fields provided." },
          { status: 400 }
        );
      }

      const updated = await db.employee.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          contactNumber: true,
          personalEmail: true,
          currentAddress: true,
          permanentAddress: true,
          emergencyFirstName: true,
          emergencyLastName: true,
          emergencyNumber: true,
          emergencyRelationship: true,
          avatarUrl: true,
        },
      });

      await createNotification({
        recipientEmail: existing.workEmail,
        title: "Personal Contact Info Updated",
        message: "Your personal contact details were updated successfully.",
        type: NotificationType.INFO,
        actionUrl: "/hrms/directory",
      });

      revalidatePath("/hrms/directory");
      revalidatePath("/hrms");

      return NextResponse.json({ success: true, data: updated });
    }

    // Full HR-authorized update delegates to validated action
    const res = await updateEmployeeAction(id, body as any);
    if (!res.success) {
      const status = res.error?.toLowerCase().includes("forbidden") || res.error?.toLowerCase().includes("denied") ? 403 : 400;
      return NextResponse.json({ error: res.error || "Update failed." }, { status });
    }

    return NextResponse.json({ success: true, data: res.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update employee profile.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const { id } = await params;

    // Strict self-deletion lock (impossible even for Super Admin / HR Admin)
    if (user.id === id) {
      return NextResponse.json(
        { error: "Forbidden: You cannot delete your own profile." },
        { status: 403 }
      );
    }

    if (!canDeleteEmployeeRecord(user)) {
      const perm = await requirePermission(user, "HRMS", "employees", "canDelete");
      if (!perm.allowed) {
        return NextResponse.json(
          { error: perm.error },
          { status: 403 }
        );
      }
    } else {
      const perm = await requirePermission(user, "HRMS", "employees", "canDelete");
      if (!perm.allowed) {
        return NextResponse.json({ error: perm.error }, { status: perm.status });
      }
    }

    const employee = await db.employee.findUnique({ where: { id } });
    if (!employee) {
      return NextResponse.json({ error: "Employee record not found." }, { status: 404 });
    }

    await db.employee.delete({ where: { id } });

    await notifyHRAdmins({
      title: "Critical Record Deleted",
      message: `Employee ${employee.firstName} ${employee.lastName} (${employee.employeeId}) was permanently removed from the workforce directory by ${user.name}.`,
      type: NotificationType.WARNING,
      actionUrl: "/hrms/directory",
    });

    revalidatePath("/hrms/directory");
    revalidatePath("/hrms");

    return NextResponse.json({ success: true, message: "Employee deleted successfully." });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete employee.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

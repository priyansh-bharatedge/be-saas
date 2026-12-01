import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { NotificationType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/actions/notifications";
import {
  canManageHrEmployeeFields,
  extractSafeSelfProfileUpdateData,
  findDisallowedSelfEditFields,
  selfProfilePatchSchema,
} from "@/lib/auth/profile-policy";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const profile = await db.employee.findUnique({
    where: { id: user.id },
    select: {
      id: true,
      employeeId: true,
      firstName: true,
      middleName: true,
      lastName: true,
      workEmail: true,
      personalEmail: true,
      phone: true,
      contactNumber: true,
      currentAddress: true,
      permanentAddress: true,
      emergencyFirstName: true,
      emergencyLastName: true,
      emergencyNumber: true,
      emergencyRelationship: true,
      department: true,
      designation: true,
      branch: true,
      systemRole: true,
      dateOfJoining: true,
      avatarUrl: true,
      passportPhotoUrl: true,
    },
  });

  if (!profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    profile,
    canEditHrFields: canManageHrEmployeeFields(user),
  });
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const existing = await db.employee.findUnique({ where: { id: user.id } });
    if (!existing) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    // Strict self-profile route: reject any HR-controlled fields unless explicitly allowed on full HR endpoints
    const disallowed = findDisallowedSelfEditFields(
      body,
      existing as unknown as Record<string, unknown>
    );
    if (disallowed.length > 0 && !canManageHrEmployeeFields(user)) {
      return NextResponse.json(
        {
          error: `Forbidden: HR-controlled fields (${disallowed.join(", ")}) cannot be updated via self-profile.`,
        },
        { status: 403 }
      );
    }

    // Extract only safe personal keys
    const safeBody: Record<string, unknown> = {};
    const safeKeys = [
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
    for (const k of safeKeys) {
      if (Object.prototype.hasOwnProperty.call(body, k)) {
        safeBody[k] = body[k];
      }
    }

    const parsed = selfProfilePatchSchema.safeParse(safeBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid profile update payload." },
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
      where: { id: user.id },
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
      title: "Personal Profile Updated",
      message: "Your personal contact and emergency details have been saved.",
      type: NotificationType.INFO,
      actionUrl: "/hrms",
    });

    revalidatePath("/hrms/directory");
    revalidatePath("/hrms");

    return NextResponse.json({ success: true, data: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update personal profile.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

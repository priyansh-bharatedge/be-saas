import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { NotificationType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/actions/notifications";
import { canManageHrEmployeeFields } from "@/lib/auth/profile-policy";
import { encryptPassword } from "@/lib/security/encryption";

export const dynamic = "force-dynamic";

const selfProfileUpdateSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80).optional(),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1, "Last name is required").max(80).optional(),
  phone: z.string().max(40).optional().nullable(),
  personalPhone: z.string().max(40).optional().nullable(),
  contactNumber: z.string().max(40).optional().nullable(),
  personalEmail: z
    .string()
    .trim()
    .email("Invalid personal email address")
    .or(z.literal(""))
    .optional()
    .nullable(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.string().max(40).optional().nullable(),
  currentAddress: z.string().max(500).optional().nullable(),
  permanentAddress: z.string().max(500).optional().nullable(),
  emergencyFirstName: z.string().max(80).optional().nullable(),
  emergencyLastName: z.string().max(80).optional().nullable(),
  emergencyNumber: z.string().max(40).optional().nullable(),
  emergencyRelationship: z.string().max(80).optional().nullable(),
  avatarUrl: z.string().max(1000).optional().nullable(),
  passportPhotoUrl: z.string().max(1000).optional().nullable(),
  currentPassword: z.string().optional(),
  newPassword: z.string().optional(),
  confirmPassword: z.string().optional(),
});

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
      dateOfBirth: true,
      gender: true,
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
      status: true,
      dateOfJoining: true,
      avatarUrl: true,
      passportPhotoUrl: true,
      reportingManager: {
        select: { firstName: true, lastName: true },
      },
      teamLeader: {
        select: { firstName: true, lastName: true },
      },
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

    const rawBody = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const existing = await db.employee.findUnique({ where: { id: user.id } });
    if (!existing) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    // Strict allowlist: extract only self-editable fields (strip/ignore all HR-only fields)
    const allowlistedKeys = [
      "firstName",
      "middleName",
      "lastName",
      "phone",
      "personalPhone",
      "contactNumber",
      "personalEmail",
      "dateOfBirth",
      "gender",
      "currentAddress",
      "permanentAddress",
      "emergencyFirstName",
      "emergencyLastName",
      "emergencyNumber",
      "emergencyRelationship",
      "avatarUrl",
      "passportPhotoUrl",
      "currentPassword",
      "newPassword",
      "confirmPassword",
    ] as const;

    const safeBody: Record<string, unknown> = {};
    for (const key of allowlistedKeys) {
      if (Object.prototype.hasOwnProperty.call(rawBody, key)) {
        safeBody[key] = rawBody[key];
      }
    }

    const parsed = selfProfileUpdateSchema.safeParse(safeBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid profile update payload." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const updateData: Record<string, unknown> = {};

    if (d.firstName !== undefined) updateData.firstName = d.firstName.trim();
    if (d.middleName !== undefined) updateData.middleName = d.middleName ? d.middleName.trim() : null;
    if (d.lastName !== undefined) updateData.lastName = d.lastName.trim();

    if (d.contactNumber !== undefined) {
      updateData.contactNumber = (d.contactNumber || "").trim();
    }
    if (d.personalPhone !== undefined) {
      const trimmed = (d.personalPhone || "").trim();
      updateData.contactNumber = trimmed;
    }
    if (d.phone !== undefined) {
      updateData.phone = d.phone ? d.phone.trim() : null;
    } else if (d.personalPhone !== undefined) {
      updateData.phone = d.personalPhone ? d.personalPhone.trim() : null;
    }

    if (d.personalEmail !== undefined) {
      updateData.personalEmail = (d.personalEmail || "").trim().toLowerCase();
    }
    if (d.gender !== undefined && d.gender !== null) {
      updateData.gender = d.gender.trim();
    }
    if (d.dateOfBirth !== undefined) {
      if (!d.dateOfBirth) {
        updateData.dateOfBirth = null;
      } else {
        const dob = new Date(`${d.dateOfBirth.split("T")[0]}T12:00:00+05:30`);
        if (isNaN(dob.getTime())) {
          return NextResponse.json({ error: "Invalid Date of Birth." }, { status: 400 });
        }
        updateData.dateOfBirth = dob;
      }
    }
    if (d.currentAddress !== undefined) {
      updateData.currentAddress = (d.currentAddress || "").trim();
    }
    if (d.permanentAddress !== undefined) {
      updateData.permanentAddress = (d.permanentAddress || "").trim();
    }
    if (d.emergencyFirstName !== undefined) {
      updateData.emergencyFirstName = (d.emergencyFirstName || "").trim();
    }
    if (d.emergencyLastName !== undefined) {
      updateData.emergencyLastName = (d.emergencyLastName || "").trim();
    }
    if (d.emergencyNumber !== undefined) {
      updateData.emergencyNumber = (d.emergencyNumber || "").trim();
    }
    if (d.emergencyRelationship !== undefined) {
      updateData.emergencyRelationship = (d.emergencyRelationship || "").trim();
    }
    if (d.avatarUrl !== undefined) {
      updateData.avatarUrl = d.avatarUrl ? d.avatarUrl.trim() : null;
    }
    if (d.passportPhotoUrl !== undefined) {
      updateData.passportPhotoUrl = d.passportPhotoUrl ? d.passportPhotoUrl.trim() : null;
    }

    // Optional Password Change
    if (d.newPassword && d.newPassword.length > 0) {
      if (d.newPassword.length < 6) {
        return NextResponse.json(
          { error: "New password must be at least 6 characters." },
          { status: 400 }
        );
      }
      if (d.newPassword !== d.confirmPassword) {
        return NextResponse.json(
          { error: "New password and confirmation do not match." },
          { status: 400 }
        );
      }
      if (existing.passwordHash) {
        if (!d.currentPassword) {
          return NextResponse.json(
            { error: "Please enter your current password to set a new password." },
            { status: 400 }
          );
        }
        const validCurrent = await bcrypt.compare(d.currentPassword, existing.passwordHash);
        if (!validCurrent) {
          return NextResponse.json(
            { error: "Current password is incorrect." },
            { status: 400 }
          );
        }
      }
      updateData.passwordHash = await bcrypt.hash(d.newPassword, 10);
      updateData.encryptedPassword = encryptPassword(d.newPassword);
      updateData.isPasswordSet = true;
    }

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
        middleName: true,
        lastName: true,
        contactNumber: true,
        phone: true,
        personalEmail: true,
        dateOfBirth: true,
        gender: true,
        currentAddress: true,
        permanentAddress: true,
        emergencyFirstName: true,
        emergencyLastName: true,
        emergencyNumber: true,
        emergencyRelationship: true,
        avatarUrl: true,
      },
    });

    try {
      await createNotification({
        recipientEmail: existing.workEmail,
        title: "Personal Profile Updated",
        message: "Your personal profile details have been saved.",
        type: NotificationType.INFO,
        actionUrl: "/hrms/directory",
      });
    } catch {
      // Non-blocking notification
    }

    revalidatePath("/hrms/directory");
    revalidatePath("/hrms");
    revalidatePath("/crm");
    revalidatePath("/chat");
    revalidatePath("/portal");

    const fullName = `${updated.firstName} ${updated.lastName}`.trim();

    return NextResponse.json({
      success: true,
      data: {
        ...updated,
        fullName,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update personal profile.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

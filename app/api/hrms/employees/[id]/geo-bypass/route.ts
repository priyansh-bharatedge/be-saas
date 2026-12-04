import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { NotificationType, PermissionDataScope, Role, SystemRole } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { canManageHrEmployeeFields } from "@/lib/auth/profile-policy";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/actions/notifications";

export const dynamic = "force-dynamic";

const putGeoBypassSchema = z
  .object({
    locationVerificationRequired: z.boolean().optional(),
    geoLocationExempt: z.boolean().optional(),
  })
  .refine(
    (v) =>
      typeof v.locationVerificationRequired === "boolean" ||
      typeof v.geoLocationExempt === "boolean",
    { message: "Must provide locationVerificationRequired or geoLocationExempt boolean." }
  );

function canManageGeoBypass(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>): boolean {
  if (canManageHrEmployeeFields(user)) return true;
  const dept = (user.department || "").trim().toLowerCase();
  const isHrDept = dept === "hr" || dept.includes("human resource") || dept.startsWith("hr");
  return isHrDept && user.role === Role.HRMS;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!canManageGeoBypass(user)) {
      return NextResponse.json(
        { error: "Forbidden: Only Super Admin or HR can view geo-location exemptions." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const target = await db.employee.findUnique({
      where: { id },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        role: true,
        systemRole: true,
        department: true,
      },
    });
    if (!target) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }

    const resolved = await resolveUserPermissions({
      id: target.id,
      role: target.role,
      systemRole: target.systemRole,
      department: target.department,
    });

    const perm = resolved.modules["HRMS:geo_location_exempt"];
    const geoLocationExempt =
      resolved.isSuperAdmin ||
      Boolean(perm?.canView || perm?.canCreate || perm?.canEdit);

    return NextResponse.json(
      {
        success: true,
        geoLocationExempt,
        locationVerificationRequired: !geoLocationExempt,
        source: perm?.source ?? "DEFAULT",
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load geo-location setting.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!canManageGeoBypass(user)) {
      return NextResponse.json(
        { error: "Forbidden: Only Super Admin or HR can update geo-location exemptions." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const raw = await req.json().catch(() => ({}));
    const parsed = putGeoBypassSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payload." },
        { status: 400 }
      );
    }

    const target = await db.employee.findUnique({
      where: { id },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        systemRole: true,
      },
    });
    if (!target) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }
    if (target.systemRole === SystemRole.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "SUPER_ADMIN permissions are permanently unrestricted." },
        { status: 400 }
      );
    }

    const nextExempt =
      typeof parsed.data.geoLocationExempt === "boolean"
        ? parsed.data.geoLocationExempt
        : !parsed.data.locationVerificationRequired;

    await db.$transaction(async (tx) => {
      const prev = await tx.userPermissionOverride.findUnique({
        where: {
          employeeId_product_moduleKey: {
            employeeId: target.id,
            product: "HRMS",
            moduleKey: "geo_location_exempt",
          },
        },
      });

      await tx.userPermissionOverride.upsert({
        where: {
          employeeId_product_moduleKey: {
            employeeId: target.id,
            product: "HRMS",
            moduleKey: "geo_location_exempt",
          },
        },
        create: {
          employeeId: target.id,
          product: "HRMS",
          moduleKey: "geo_location_exempt",
          canView: nextExempt,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
          updatedById: user.id,
        },
        update: {
          canView: nextExempt,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canApprove: false,
          canImport: false,
          canExport: false,
          dataScope: PermissionDataScope.OWN,
          updatedById: user.id,
        },
      });

      const targetName = `${target.firstName} ${target.lastName}`.trim();
      await tx.permissionAuditLog.create({
        data: {
          targetType: "USER",
          targetEmployeeId: target.id,
          product: "HRMS",
          moduleKey: "geo_location_exempt",
          actionSummary: nextExempt
            ? `Enabled Geo-Location Bypass (Location Verification OFF) for ${targetName} (${target.employeeId})`
            : `Disabled Geo-Location Bypass (Location Verification ON) for ${targetName} (${target.employeeId})`,
          previousState: prev
            ? {
                canView: prev.canView,
                canCreate: prev.canCreate,
                canEdit: prev.canEdit,
              }
            : { canView: false },
          newState: {
            canView: nextExempt,
            canCreate: false,
            canEdit: false,
            locationVerificationRequired: !nextExempt,
          },
          changedById: user.id,
        },
      });
    });

    await createNotification({
      recipientUserId: target.id,
      recipientEmail: target.workEmail,
      title: nextExempt
        ? "Location Exemption Enabled for Attendance"
        : "Branch Location Verification Re-Enabled",
      message: nextExempt
        ? "Admin/HR enabled Geo-Location Clock-In / Clock-Out Bypass on your profile. You can punch without branch GPS or office IP."
        : "Admin/HR re-enabled standard Branch GPS / Office IP verification for your attendance punches.",
      type: NotificationType.INFO,
      actionUrl: "/hrms/attendance",
    }).catch(() => {});

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/hrms/directory");
    revalidatePath("/settings/permissions");

    return NextResponse.json({
      success: true,
      geoLocationExempt: nextExempt,
      locationVerificationRequired: !nextExempt,
      source: "USER_OVERRIDE",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update geo-location setting.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

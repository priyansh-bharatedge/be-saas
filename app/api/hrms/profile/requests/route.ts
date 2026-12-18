import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NotificationType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canManageHrEmployeeFields } from "@/lib/auth/profile-policy";
import { createNotification } from "@/lib/actions/notifications";

export const dynamic = "force-dynamic";

const ALLOWED_PROFILE_FIELDS = new Set([
  "firstName",
  "middleName",
  "lastName",
  "contactNumber",
  "phone",
  "personalEmail",
  "gender",
  "dateOfBirth",
  "currentAddress",
  "permanentAddress",
  "emergencyFirstName",
  "emergencyLastName",
  "emergencyNumber",
  "emergencyRelationship",
  "avatarUrl",
  "passportPhotoUrl",
]);

const reviewSchema = z.object({
  requestId: z.string().min(1, "Request ID is required"),
  action: z.enum(["APPROVE", "REJECT"]),
  reviewNote: z.string().trim().max(500).optional().nullable(),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!canManageHrEmployeeFields(user)) {
      return NextResponse.json({ error: "Forbidden: HR or Super Admin access required." }, { status: 403 });
    }

    const requests = await (db as any).profileUpdateRequest.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      include: {
        employee: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            department: true,
            designation: true,
            branch: true,
          },
        },
        reviewedBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      requests,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load profile update requests.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!canManageHrEmployeeFields(user)) {
      return NextResponse.json({ error: "Forbidden: HR or Super Admin access required." }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid review payload." },
        { status: 400 }
      );
    }

    const { requestId, action, reviewNote } = parsed.data;

    const result = await db.$transaction(async (tx) => {
      const existingReq = await (tx as any).profileUpdateRequest.findUnique({
        where: { id: requestId },
        include: {
          employee: {
            select: {
              id: true,
              employeeId: true,
              firstName: true,
              lastName: true,
              workEmail: true,
            },
          },
        },
      });

      if (!existingReq) {
        throw new Error("NOT_FOUND");
      }
      if (existingReq.status !== "PENDING") {
        throw new Error("ALREADY_REVIEWED");
      }

      if (action === "APPROVE") {
        const changes = (existingReq.requestedChanges || {}) as Record<
          string,
          { oldValue?: unknown; newValue?: unknown }
        >;
        const employeeUpdateData: Record<string, unknown> = {};

        for (const [field, diff] of Object.entries(changes)) {
          if (!ALLOWED_PROFILE_FIELDS.has(field)) continue;
          const newVal = diff?.newValue ?? null;
          if (field === "dateOfBirth") {
            if (!newVal) {
              employeeUpdateData.dateOfBirth = null;
            } else {
              const dob = new Date(`${String(newVal).split("T")[0]}T12:00:00+05:30`);
              if (!isNaN(dob.getTime())) {
                employeeUpdateData.dateOfBirth = dob;
              }
            }
          } else if (
            field === "contactNumber" ||
            field === "personalEmail" ||
            field === "currentAddress" ||
            field === "permanentAddress" ||
            field === "emergencyFirstName" ||
            field === "emergencyLastName" ||
            field === "emergencyNumber" ||
            field === "emergencyRelationship"
          ) {
            employeeUpdateData[field] = newVal === null ? "" : String(newVal);
          } else {
            employeeUpdateData[field] = newVal === null ? null : String(newVal);
          }
        }

        if (Object.keys(employeeUpdateData).length > 0) {
          await tx.employee.update({
            where: { id: existingReq.employeeId },
            data: employeeUpdateData,
          });
        }
      }

      const updatedReq = await (tx as any).profileUpdateRequest.update({
        where: { id: requestId },
        data: {
          status: action === "APPROVE" ? "APPROVED" : "REJECTED",
          reviewedById: user.id,
          reviewedAt: new Date(),
          reviewNote: reviewNote || null,
        },
      });

      return { updatedReq, employee: existingReq.employee };
    });

    try {
      await createNotification({
        recipientEmail: result.employee.workEmail,
        title:
          action === "APPROVE"
            ? "Profile Update Request Approved"
            : "Profile Update Request Rejected",
        message:
          action === "APPROVE"
            ? "HR has approved and applied your requested profile changes."
            : `HR rejected your profile update request${reviewNote ? `: ${reviewNote}` : "."}`,
        type: action === "APPROVE" ? NotificationType.SUCCESS : NotificationType.WARNING,
        actionUrl: "/hrms/directory",
      });
    } catch {
      // Non-blocking notification
    }

    revalidatePath("/hrms/leave");
    revalidatePath("/hrms/directory");
    revalidatePath("/hrms");

    return NextResponse.json({
      success: true,
      request: result.updatedReq,
      message:
        action === "APPROVE"
          ? "Profile update approved and employee record updated."
          : "Profile update request rejected.",
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Profile update request not found." }, { status: 404 });
    }
    if (err instanceof Error && err.message === "ALREADY_REVIEWED") {
      return NextResponse.json({ error: "This request has already been reviewed." }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : "Failed to process profile update request.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

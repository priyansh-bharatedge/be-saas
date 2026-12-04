import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import {
  canPerformFunnelMassDelete,
  executeFunnelMassDelete,
  MassDeleteHttpError,
  massDeleteExecuteSchema,
} from "@/lib/hrms/sales-funnel-mass-delete";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const allowed = await canPerformFunnelMassDelete(user);
    if (!allowed) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Forbidden: Only Super Admin, Admin, Sales HOD, or an authorized Lead Handler with Delete & Import permissions can execute mass deletion.",
        },
        { status: 403 }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = massDeleteExecuteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsed.error.issues[0]?.message ||
            "Invalid confirmation or deletion criteria.",
        },
        { status: 400 }
      );
    }

    const result = await executeFunnelMassDelete(parsed.data, user.id);

    revalidatePath("/crm/sales-funnel");

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: unknown) {
    if (err instanceof MassDeleteHttpError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: err.status }
      );
    }
    console.error("[Sales Funnel Mass Delete Execute Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to execute Sales Funnel mass deletion.",
      },
      { status: 500 }
    );
  }
}

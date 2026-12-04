import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  canPerformFunnelMassDelete,
  MassDeleteHttpError,
  massDeletePreviewSchema,
  previewFunnelMassDelete,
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
            "Forbidden: Only Super Admin, Admin, Sales HOD, or an authorized Lead Handler with Delete & Import permissions can preview mass deletion.",
        },
        { status: 403 }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = massDeletePreviewSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid preview criteria.",
        },
        { status: 400 }
      );
    }

    const preview = await previewFunnelMassDelete(parsed.data);

    return NextResponse.json({
      success: true,
      ...preview,
    });
  } catch (err: unknown) {
    if (err instanceof MassDeleteHttpError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: err.status }
      );
    }
    console.error("[Sales Funnel Mass Delete Preview Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to preview Sales Funnel mass deletion.",
      },
      { status: 500 }
    );
  }
}

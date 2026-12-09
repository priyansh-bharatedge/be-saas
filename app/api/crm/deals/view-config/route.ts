import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  DEFAULT_DEALS_VIEW_CONFIG,
  dealsViewConfigSchema,
  normalizeDealsViewConfig,
} from "@/lib/validations/deal";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const emp = await db.employee.findUnique({
      where: { id: user.id },
      select: { dealsViewConfig: true },
    });

    return NextResponse.json({
      success: true,
      userId: user.id,
      config: normalizeDealsViewConfig(emp?.dealsViewConfig),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load deals view configuration.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = dealsViewConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid view configuration" },
        { status: 400 }
      );
    }

    const normalized = normalizeDealsViewConfig(parsed.data);
    await db.employee.update({
      where: { id: user.id },
      data: {
        dealsViewConfig: normalized as unknown as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({
      success: true,
      userId: user.id,
      config: normalized,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save deals view configuration.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    await db.employee.update({
      where: { id: user.id },
      data: { dealsViewConfig: Prisma.DbNull },
    });

    return NextResponse.json({
      success: true,
      userId: user.id,
      config: DEFAULT_DEALS_VIEW_CONFIG,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to reset deals view configuration.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

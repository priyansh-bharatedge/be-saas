import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  DEFAULT_OPERATIONS_VIEW_CONFIG,
  normalizeOperationsViewConfig,
  operationsViewConfigSchema,
} from "@/lib/validations/operation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const emp = await db.employee.findUnique({
      where: { id: user.id },
      select: { operationsViewConfig: true },
    });

    return NextResponse.json({
      success: true,
      userId: user.id,
      config: normalizeOperationsViewConfig(emp?.operationsViewConfig),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load view configuration.";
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
    const parsed = operationsViewConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid view configuration" },
        { status: 400 }
      );
    }

    const normalized = normalizeOperationsViewConfig(parsed.data);
    await db.employee.update({
      where: { id: user.id },
      data: {
        operationsViewConfig: normalized as unknown as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({
      success: true,
      userId: user.id,
      config: normalized,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save view configuration.";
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
      data: { operationsViewConfig: Prisma.DbNull },
    });

    return NextResponse.json({
      success: true,
      userId: user.id,
      config: DEFAULT_OPERATIONS_VIEW_CONFIG,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to reset view configuration.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

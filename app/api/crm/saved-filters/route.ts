import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const moduleEnum = z.enum(["PAYMENTS", "DEALS", "OPERATIONS"]);

const conditionSchema = z.object({
  id: z.string().min(1),
  field: z.string().min(1),
  operator: z.string().min(1),
  value: z.union([z.string(), z.number(), z.array(z.string()), z.null()]).optional(),
  valueTo: z.union([z.string(), z.number(), z.null()]).optional(),
});

const createFilterSchema = z.object({
  module: moduleEnum,
  name: z.string().trim().min(1, "Filter name is required").max(80),
  logic: z.enum(["AND", "OR"]).default("AND"),
  conditions: z.array(conditionSchema).min(1, "Add at least one filter condition"),
  isPinned: z.boolean().optional().default(false),
});

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const modParam = searchParams.get("module")?.toUpperCase();
    const parsedMod = moduleEnum.safeParse(modParam);
    if (!parsedMod.success) {
      return NextResponse.json(
        { success: false, error: "Invalid module. Expected PAYMENTS, DEALS, or OPERATIONS." },
        { status: 400 }
      );
    }

    const filters = await db.savedModuleFilter.findMany({
      where: {
        userId: user.id,
        module: parsedMod.data,
      },
      orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({ success: true, filters });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load saved filters.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = createFilterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid filter payload." },
        { status: 400 }
      );
    }

    const created = await db.savedModuleFilter.create({
      data: {
        userId: user.id,
        module: parsed.data.module,
        name: parsed.data.name,
        logic: parsed.data.logic,
        conditions: parsed.data.conditions as any,
        isPinned: parsed.data.isPinned,
      },
    });

    return NextResponse.json({ success: true, filter: created }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save filter.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

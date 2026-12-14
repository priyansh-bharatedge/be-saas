import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const subscribeSchema = z.object({
  endpoint: z.string().url("Valid push endpoint URL is required."),
  keys: z.object({
    p256dh: z.string().min(1, "p256dh key is required."),
    auth: z.string().min(1, "auth key is required."),
  }),
  userAgent: z.string().max(500).optional().nullable(),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url("Valid push endpoint URL is required."),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid push subscription payload.",
        },
        { status: 400 }
      );
    }

    const { endpoint, keys, userAgent } = parsed.data;
    const resolvedUa =
      userAgent?.trim() || req.headers.get("user-agent")?.slice(0, 500) || null;

    const subscription = await db.pushSubscription.upsert({
      where: { endpoint },
      update: {
        employeeId: user.id,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent: resolvedUa,
      },
      create: {
        employeeId: user.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent: resolvedUa,
      },
      select: { id: true, endpoint: true, updatedAt: true },
    });

    return NextResponse.json({ success: true, subscription });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to save push subscription.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = unsubscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid endpoint.",
        },
        { status: 400 }
      );
    }

    await db.pushSubscription.deleteMany({
      where: {
        endpoint: parsed.data.endpoint,
        employeeId: user.id,
      },
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to remove push subscription.",
      },
      { status: 500 }
    );
  }
}

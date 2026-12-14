import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const DEFAULT_PREFERENCES = {
  desktopEnabled: true,
  inAppPopupEnabled: true,
  soundEnabled: true,
  showMessagePreview: true,
  mutedConversationIds: [] as string[],
};

const updatePrefsSchema = z.object({
  desktopEnabled: z.boolean().optional(),
  inAppPopupEnabled: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  showMessagePreview: z.boolean().optional(),
  mutedConversationIds: z.array(z.string().min(1)).optional(),
  toggleMuteConversationId: z.string().min(1).optional(),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const existing = await db.chatNotificationPreference.findUnique({
      where: { employeeId: user.id },
      select: {
        desktopEnabled: true,
        inAppPopupEnabled: true,
        soundEnabled: true,
        showMessagePreview: true,
        mutedConversationIds: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      preferences: existing || DEFAULT_PREFERENCES,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error ? err.message : "Failed to load notification preferences.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = updatePrefsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsed.error.issues[0]?.message || "Invalid notification preference payload.",
        },
        { status: 400 }
      );
    }

    const {
      desktopEnabled,
      inAppPopupEnabled,
      soundEnabled,
      showMessagePreview,
      mutedConversationIds,
      toggleMuteConversationId,
    } = parsed.data;

    const current = await db.chatNotificationPreference.findUnique({
      where: { employeeId: user.id },
    });

    let nextMuted = mutedConversationIds ?? current?.mutedConversationIds ?? [];
    if (toggleMuteConversationId) {
      const set = new Set(nextMuted);
      if (set.has(toggleMuteConversationId)) {
        set.delete(toggleMuteConversationId);
      } else {
        set.add(toggleMuteConversationId);
      }
      nextMuted = Array.from(set);
    }

    const updated = await db.chatNotificationPreference.upsert({
      where: { employeeId: user.id },
      update: {
        ...(desktopEnabled !== undefined ? { desktopEnabled } : {}),
        ...(inAppPopupEnabled !== undefined ? { inAppPopupEnabled } : {}),
        ...(soundEnabled !== undefined ? { soundEnabled } : {}),
        ...(showMessagePreview !== undefined ? { showMessagePreview } : {}),
        ...(mutedConversationIds !== undefined || toggleMuteConversationId
          ? { mutedConversationIds: nextMuted }
          : {}),
      },
      create: {
        employeeId: user.id,
        desktopEnabled: desktopEnabled ?? true,
        inAppPopupEnabled: inAppPopupEnabled ?? true,
        soundEnabled: soundEnabled ?? true,
        showMessagePreview: showMessagePreview ?? true,
        mutedConversationIds: nextMuted,
      },
      select: {
        desktopEnabled: true,
        inAppPopupEnabled: true,
        soundEnabled: true,
        showMessagePreview: true,
        mutedConversationIds: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ success: true, preferences: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error ? err.message : "Failed to update notification preferences.",
      },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  deleteSocialPostAction,
  togglePinSocialPostAction,
  updateSocialPostAction,
} from "@/lib/actions/social";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ postId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized." },
      { status: 401 }
    );
  }

  const { postId } = await context.params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  // Support pin-only toggle via PATCH { action: "toggle_pin" }
  if (body.action === "toggle_pin") {
    const pinRes = await togglePinSocialPostAction(postId);
    if (!pinRes.success) {
      return NextResponse.json(
        { success: false, error: pinRes.error || "Failed to update pin." },
        { status: pinRes.statusCode || 400 }
      );
    }
    return NextResponse.json({ success: true, data: pinRes.data });
  }

  const mediaUrls = Array.isArray(body.mediaUrls)
    ? body.mediaUrls
        .map((m) => {
          if (typeof m === "string") return { url: m };
          if (m && typeof m === "object" && "url" in m) {
            const obj = m as {
              url?: unknown;
              fileName?: unknown;
              mimeType?: unknown;
            };
            return {
              url: typeof obj.url === "string" ? obj.url : "",
              fileName:
                typeof obj.fileName === "string" ? obj.fileName : undefined,
              mimeType:
                typeof obj.mimeType === "string" ? obj.mimeType : undefined,
            };
          }
          return { url: "" };
        })
        .filter((m) => Boolean(m.url))
    : undefined;

  const res = await updateSocialPostAction({
    id: postId,
    content: typeof body.content === "string" ? body.content : "",
    mediaUrls,
    isPinned: typeof body.isPinned === "boolean" ? body.isPinned : undefined,
    isAnnouncement:
      typeof body.isAnnouncement === "boolean" ? body.isAnnouncement : undefined,
  });

  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to update post." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true, data: res.data });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ postId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized." },
      { status: 401 }
    );
  }

  const { postId } = await context.params;
  const res = await deleteSocialPostAction(postId);
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to delete post." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true, data: res.data });
}

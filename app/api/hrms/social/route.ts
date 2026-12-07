import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  createSocialPostAction,
  getSocialPostsAction,
} from "@/lib/actions/social";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized." },
      { status: 401 }
    );
  }

  const res = await getSocialPostsAction();
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to load Social Wall feed." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true, data: res.data });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized." },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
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
    : [];

  const res = await createSocialPostAction({
    content: typeof body.content === "string" ? body.content : "",
    mediaUrls,
    isPinned: Boolean(body.isPinned),
    isAnnouncement: Boolean(body.isAnnouncement),
  });

  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to publish post." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json(
    { success: true, data: res.data },
    { status: res.statusCode || 201 }
  );
}

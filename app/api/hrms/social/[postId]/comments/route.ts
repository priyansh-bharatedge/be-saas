import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { addSocialCommentAction } from "@/lib/actions/social";

export const dynamic = "force-dynamic";

export async function POST(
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

  const res = await addSocialCommentAction({
    postId,
    content: typeof body.content === "string" ? body.content : "",
  });

  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to post comment." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json(
    { success: true, data: res.data },
    { status: res.statusCode || 201 }
  );
}

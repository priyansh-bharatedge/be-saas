import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { deleteSocialCommentAction } from "@/lib/actions/social";

export const dynamic = "force-dynamic";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ commentId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: "Unauthorized." },
      { status: 401 }
    );
  }

  const { commentId } = await context.params;
  const res = await deleteSocialCommentAction(commentId);

  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to delete comment." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true, data: res.data });
}

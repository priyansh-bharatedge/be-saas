import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { SystemRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    if (user.systemRole !== SystemRole.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "Forbidden: Only Super Admins can delete conversations." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const conv = await db.chatConversation.findUnique({
      where: { id },
      select: { id: true, isAiAgent: true },
    });

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    if (conv.isAiAgent) {
      return NextResponse.json(
        { error: "BharatEdge AI copilot conversation cannot be deleted." },
        { status: 400 }
      );
    }

    await db.chatConversation.delete({ where: { id } });
    revalidatePath("/chat");

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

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
        { error: "Forbidden: Only Super Admins can delete messages." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const existing = await db.chatMessage.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }

    await db.chatMessage.update({
      where: { id },
      data: {
        isDeleted: true,
        content: "This message was deleted.",
      },
    });
    revalidatePath("/chat");

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

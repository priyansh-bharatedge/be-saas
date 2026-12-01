import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const resolved = await resolveUserPermissions(user);
    return NextResponse.json({
      success: true,
      ...resolved,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load permissions.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

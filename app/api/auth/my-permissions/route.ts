import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getEffectivePermissions, resolveUserPermissions } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    const resolved =
      (await getEffectivePermissions(user.id)) ??
      (await resolveUserPermissions(user));

    return NextResponse.json(
      {
        success: true,
        ...resolved,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load permissions.";
    return NextResponse.json(
      { error: message },
      { status: 500, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }
}

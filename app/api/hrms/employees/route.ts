import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { canCreateEmployee, requirePermission } from "@/lib/auth/rbac";
import { createEmployeeAction } from "@/lib/actions/employee";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const perm = await requirePermission(user, "HRMS", "employees", "canCreate");
    if (!perm.allowed && !canCreateEmployee(user)) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Employee creation permission denied.",
        },
        { status: 403 }
      );
    }
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }

    const body = await req.json();
    const result = await createEmployeeAction(body);

    if (!result.success) {
      return NextResponse.json({ error: result.error || "Failed to create employee" }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result.data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

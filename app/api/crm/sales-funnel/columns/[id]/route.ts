import { NextRequest, NextResponse } from "next/server";
import { FunnelColumnFieldType } from "@prisma/client";
import {
  deleteSalesFunnelColumnAction,
  updateSalesFunnelColumnAction,
} from "@/lib/actions/sales-funnel";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const res = await updateSalesFunnelColumnAction({
      id,
      label: typeof body.label === "string" ? body.label : undefined,
      fieldType:
        typeof body.fieldType === "string"
          ? (body.fieldType as FunnelColumnFieldType)
          : undefined,
      options:
        body.options === null ||
        Array.isArray(body.options) ||
        typeof body.options === "string"
          ? (body.options as string[] | string | null)
          : undefined,
      isRequired:
        typeof body.isRequired === "boolean" ? body.isRequired : undefined,
      isVisible:
        typeof body.isVisible === "boolean" ? body.isVisible : undefined,
    });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to update column." },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({ success: true, data: res.data });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to update column.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const res = await deleteSalesFunnelColumnAction(id);
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to delete column." },
      { status: res.statusCode || 400 }
    );
  }
  return NextResponse.json({ success: true });
}

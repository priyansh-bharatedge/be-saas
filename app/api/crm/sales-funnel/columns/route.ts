import { NextRequest, NextResponse } from "next/server";
import { FunnelColumnFieldType } from "@prisma/client";
import {
  createSalesFunnelColumnAction,
  getSalesFunnelColumnsAction,
} from "@/lib/actions/sales-funnel";

export const dynamic = "force-dynamic";

export async function GET() {
  const res = await getSalesFunnelColumnsAction();
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to fetch columns." },
      { status: res.statusCode || 400 }
    );
  }
  return NextResponse.json(
    { success: true, data: res.data },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const res = await createSalesFunnelColumnAction({
      label: typeof body.label === "string" ? body.label : "",
      fieldType: (typeof body.fieldType === "string"
        ? body.fieldType
        : FunnelColumnFieldType.TEXT) as FunnelColumnFieldType,
      options:
        Array.isArray(body.options) || typeof body.options === "string"
          ? (body.options as string[] | string)
          : undefined,
      isRequired: Boolean(body.isRequired),
    });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to create column." },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json(
      { success: true, data: res.data },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to create column.",
      },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { serviceSchema } from "@/lib/validations/crm";
import { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "services", "canView");
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") || "";
    const isActiveParam = searchParams.get("isActive");

    const where: Prisma.ServiceWhereInput = {};
    if (isActiveParam !== null && isActiveParam !== undefined) {
      where.isActive = isActiveParam === "true";
    }

    if (search.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { code: { contains: q, mode: "insensitive" } },
        { remarks: { contains: q, mode: "insensitive" } },
        { sacCode: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
      ];
    }

    const services = await db.service.findMany({
      where,
      orderBy: [{ name: "asc" }, { remarks: "asc" }],
    });

    return NextResponse.json({
      success: true,
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        description: s.description,
        minimumPrice: Number(s.minimumPrice),
        govtFee: Number(s.govtFee),
        profFee: Number(s.profFee),
        outsourceCost: Number(s.outsourceCost),
        outsourcePrice: Number(s.outsourcePrice),
        remarks: s.remarks,
        sacCode: s.sacCode,
        defaultGstRate: s.defaultGstRate,
        isActive: s.isActive,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
    });
  } catch (error: any) {
    console.error("[GET /api/crm/services Error]:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch services." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "services", "canCreate");
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = serviceSchema.parse(body);

    const govtFee = Number(parsed.govtFee || 0);
    const profFee = Number(parsed.profFee || 0);
    const outsourceCost = govtFee + profFee;

    // Check duplicate on (name, remarks) or code
    const existing = await db.service.findFirst({
      where: {
        OR: [
          {
            name: { equals: parsed.name, mode: "insensitive" },
            remarks: parsed.remarks ? { equals: parsed.remarks, mode: "insensitive" } : null,
          },
          ...(parsed.code ? [{ code: { equals: parsed.code, mode: "insensitive" as Prisma.QueryMode } }] : []),
        ],
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "A service with this Particular name and Remarks (or Code) already exists." },
        { status: 409 }
      );
    }

    const service = await db.service.create({
      data: {
        name: parsed.name,
        code: parsed.code || null,
        description: parsed.description || null,
        minimumPrice: new Prisma.Decimal(parsed.minimumPrice),
        govtFee: new Prisma.Decimal(govtFee),
        profFee: new Prisma.Decimal(profFee),
        outsourceCost: new Prisma.Decimal(outsourceCost),
        outsourcePrice: new Prisma.Decimal(outsourceCost),
        remarks: parsed.remarks || null,
        sacCode: parsed.sacCode || null,
        defaultGstRate: parsed.defaultGstRate ?? 18,
        isActive: parsed.isActive ?? true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        service: {
          id: service.id,
          name: service.name,
          code: service.code,
          description: service.description,
          minimumPrice: Number(service.minimumPrice),
          govtFee: Number(service.govtFee),
          profFee: Number(service.profFee),
          outsourceCost: Number(service.outsourceCost),
          outsourcePrice: Number(service.outsourcePrice),
          remarks: service.remarks,
          sacCode: service.sacCode,
          defaultGstRate: service.defaultGstRate,
          isActive: service.isActive,
          createdAt: service.createdAt.toISOString(),
          updatedAt: service.updatedAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("[POST /api/crm/services Error]:", error);
    return NextResponse.json(
      { error: error.message || "Failed to create service." },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "services", "canEdit");
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.error }, { status: perm.status });
    }

    const body = await req.json().catch(() => ({}));
    const { id, ...data } = body;

    if (!id) {
      return NextResponse.json({ error: "Service ID is required." }, { status: 400 });
    }

    const parsed = serviceSchema.parse(data);
    const govtFee = Number(parsed.govtFee || 0);
    const profFee = Number(parsed.profFee || 0);
    const outsourceCost = govtFee + profFee;

    // Check duplicate
    const duplicate = await db.service.findFirst({
      where: {
        id: { not: id },
        name: { equals: parsed.name, mode: "insensitive" },
        remarks: parsed.remarks ? { equals: parsed.remarks, mode: "insensitive" } : null,
      },
    });

    if (duplicate) {
      return NextResponse.json(
        { error: "Another service already exists with this Particular name and Remarks." },
        { status: 409 }
      );
    }

    const updated = await db.service.update({
      where: { id },
      data: {
        name: parsed.name,
        code: parsed.code || null,
        description: parsed.description || null,
        minimumPrice: new Prisma.Decimal(parsed.minimumPrice),
        govtFee: new Prisma.Decimal(govtFee),
        profFee: new Prisma.Decimal(profFee),
        outsourceCost: new Prisma.Decimal(outsourceCost),
        outsourcePrice: new Prisma.Decimal(outsourceCost),
        remarks: parsed.remarks || null,
        sacCode: parsed.sacCode || null,
        defaultGstRate: parsed.defaultGstRate ?? 18,
        isActive: parsed.isActive ?? true,
      },
    });

    return NextResponse.json({
      success: true,
      service: {
        id: updated.id,
        name: updated.name,
        code: updated.code,
        description: updated.description,
        minimumPrice: Number(updated.minimumPrice),
        govtFee: Number(updated.govtFee),
        profFee: Number(updated.profFee),
        outsourceCost: Number(updated.outsourceCost),
        outsourcePrice: Number(updated.outsourcePrice),
        remarks: updated.remarks,
        sacCode: updated.sacCode,
        defaultGstRate: updated.defaultGstRate,
        isActive: updated.isActive,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error("[PATCH /api/crm/services Error]:", error);
    return NextResponse.json(
      { error: error.message || "Failed to update service." },
      { status: 400 }
    );
  }
}

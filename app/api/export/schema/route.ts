import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import {
  EXPORT_MODULE_REGISTRY,
  discoverExportModuleSchema,
} from "@/lib/export/registry";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const resolved = await resolveUserPermissions(user);
    const dataExportPerm = resolved.modules["CRM:data_export"];
    const hasExportCenterAccess =
      resolved.isSuperAdmin ||
      Boolean(dataExportPerm?.canView) ||
      Boolean(dataExportPerm?.canExport);

    if (!hasExportCenterAccess) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden: You do not have permission to access the Data Export Center.",
        },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const moduleKey = searchParams.get("module")?.trim() || "";

    const canExportModule = (permProduct: string, permModuleKey: string) => {
      if (resolved.isSuperAdmin) return true;
      const modPerm = resolved.modules[`${permProduct.toUpperCase()}:${permModuleKey}`];
      return Boolean(modPerm?.canView && modPerm?.canExport);
    };

    if (!moduleKey) {
      const permittedModules = Object.values(EXPORT_MODULE_REGISTRY)
        .filter((m) => canExportModule(m.permissionProduct, m.permissionModuleKey))
        .map((m) => {
          const modPerm =
            resolved.modules[`${m.permissionProduct.toUpperCase()}:${m.permissionModuleKey}`];
          return {
            key: m.key,
            label: m.label,
            product: m.product,
            description: m.description,
            supportsChildExpansion: Boolean(m.supportsChildExpansion),
            childRelationLabel: m.childRelationLabel || null,
            dataScope: resolved.isSuperAdmin ? "ALL" : modPerm?.dataScope || "OWN",
          };
        });

      return NextResponse.json({
        success: true,
        isSuperAdmin: resolved.isSuperAdmin,
        modules: permittedModules,
      });
    }

    const meta = EXPORT_MODULE_REGISTRY[moduleKey];
    if (!meta) {
      return NextResponse.json(
        { success: false, error: `Unknown export module: ${moduleKey}` },
        { status: 400 }
      );
    }

    if (!canExportModule(meta.permissionProduct, meta.permissionModuleKey)) {
      return NextResponse.json(
        {
          success: false,
          error: `Forbidden: You do not have export permission for ${meta.label}.`,
        },
        { status: 403 }
      );
    }

    const schema = await discoverExportModuleSchema(moduleKey);
    if (!schema) {
      return NextResponse.json(
        { success: false, error: `Failed to load schema for ${moduleKey}.` },
        { status: 404 }
      );
    }

    const modPerm =
      resolved.modules[`${meta.permissionProduct.toUpperCase()}:${meta.permissionModuleKey}`];

    return NextResponse.json({
      success: true,
      module: {
        key: schema.module.key,
        label: schema.module.label,
        product: schema.module.product,
        description: schema.module.description,
        supportsChildExpansion: Boolean(schema.module.supportsChildExpansion),
        childRelationLabel: schema.module.childRelationLabel || null,
        dataScope: resolved.isSuperAdmin ? "ALL" : modPerm?.dataScope || "OWN",
      },
      fields: schema.fields,
    });
  } catch (err: unknown) {
    console.error("[GET /api/export/schema Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load export schema.",
      },
      { status: 500 }
    );
  }
}

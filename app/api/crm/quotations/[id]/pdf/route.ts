import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";
import { getCrmUserScope } from "@/lib/auth/crm-scope";
import { generateQuotationPdf } from "@/lib/pdf/quotation";
import { uploadToR2 } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    const perm = await requirePermission(user, "CRM", "quotations", "canView");
    if (!perm.allowed) {
      return NextResponse.json(
        { success: false, error: perm.error },
        { status: perm.status }
      );
    }

    const { id } = await context.params;
    const quotation = await db.quotation.findUnique({
      where: { id },
      include: {
        services: true,
        preparedBy: { select: { firstName: true, lastName: true } },
      },
    });

    if (!quotation) {
      return NextResponse.json(
        { success: false, error: "Quotation not found." },
        { status: 404 }
      );
    }

    const scope = await getCrmUserScope(user, "quotations");
    if (
      !scope.canViewAll &&
      scope.allowedUserIds &&
      (!quotation.preparedById ||
        !scope.allowedUserIds.includes(quotation.preparedById))
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Quotation outside your scope." },
        { status: 403 }
      );
    }

    const pdfBuffer = await generateQuotationPdf({
      quotationNumber: quotation.quotationNumber,
      createdAt: quotation.createdAt.toISOString(),
      validUntil: quotation.validUntil
        ? quotation.validUntil.toISOString()
        : null,
      preparedByName: quotation.preparedBy
        ? `${quotation.preparedBy.firstName} ${quotation.preparedBy.lastName}`.trim()
        : user.name,
      clientName: quotation.clientName,
      clientPhone: quotation.clientPhone,
      clientEmail: quotation.clientEmail,
      clientCity: quotation.clientCity,
      clientState: quotation.clientState,
      clientAddress: quotation.clientAddress,
      companyName: quotation.companyName,
      companyAddress: quotation.companyAddress,
      companyType: quotation.companyType,
      services: quotation.services.map((s) => ({
        serviceName: s.serviceName,
        remarks: s.remarks,
        withoutGstAmount: Number(s.withoutGstAmount || 0),
        gstAmount: Number(s.gstAmount || 0),
        totalAmount: Number(s.totalAmount || s.totalPrice || 0),
      })),
      subTotal: Number(quotation.subTotal || 0),
      discountAmount: Number(quotation.discountAmount || 0),
      gstAmount: Number(quotation.gstAmount || 0),
      grandTotal: Number(quotation.grandTotal || 0),
      terms: quotation.terms,
    });

    // Keep Cloudflare R2 cached PDF & DB metadata synchronized with the bank-free template
    try {
      const uploadResult = await uploadToR2({
        fileBuffer: pdfBuffer,
        fileName: `${quotation.quotationNumber}.pdf`,
        contentType: "application/pdf",
        folder: "quotations",
      });
      if (uploadResult.url && uploadResult.url !== quotation.pdfUrl) {
        await db.quotation.update({
          where: { id: quotation.id },
          data: {
            pdfUrl: uploadResult.url,
            pdfKey: uploadResult.key,
          },
        });
      }
    } catch (r2Err) {
      console.warn("[Quotation PDF R2 Sync Warning]:", r2Err);
    }

    const isDownload = req.nextUrl.searchParams.get("download") === "1";
    const disposition = isDownload ? "attachment" : "inline";

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${quotation.quotationNumber}.pdf"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("[GET Quotation PDF Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate quotation PDF.",
      },
      { status: 500 }
    );
  }
}

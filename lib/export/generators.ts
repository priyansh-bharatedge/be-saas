import * as XLSX from "xlsx";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { ExportFieldDef } from "@/lib/export/registry";
import type { ExportCondition } from "@/lib/export/query-engine";

export function sanitizeSpreadsheetString(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function buildExportFileName(moduleKey: string, format: string): string {
  const now = new Date();
  const istParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => istParts.find((p) => p.type === t)?.value || "00";
  const stamp = `${get("year")}${get("month")}${get("day")}_${get("hour")}${get("minute")}`;
  const cleanMod = moduleKey.replace(/[^a-zA-Z0-9_]/g, "_").replace(/_+/g, "_");
  return `BE_${cleanMod}_Export_${stamp}.${format}`;
}

export interface ExportGeneratorMeta {
  moduleLabel: string;
  exportedBy: string;
  appliedScope: string;
  conditions: ExportCondition[];
  totalRows: number;
}

export function generateXlsxBuffer(
  columns: ExportFieldDef[],
  rows: Record<string, unknown>[],
  meta: ExportGeneratorMeta
): Buffer {
  const wb = XLSX.utils.book_new();

  const headerRow = columns.map((c) => c.label);
  const dataRows = rows.map((row) =>
    columns.map((col) => {
      const v = row[col.key];
      if (v === null || v === undefined) return "";
      if ((col.dataType === "currency" || col.dataType === "number") && typeof v === "number") {
        return v;
      }
      return sanitizeSpreadsheetString(v);
    })
  );

  const ws = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows]);

  // Auto-fit column widths
  ws["!cols"] = columns.map((col, idx) => {
    let maxLen = col.label.length + 4;
    for (let r = 0; r < Math.min(dataRows.length, 200); r++) {
      const cellLen = String(dataRows[r][idx] ?? "").length;
      if (cellLen + 2 > maxLen) maxLen = cellLen + 2;
    }
    return { wch: Math.min(Math.max(maxLen, 12), 45) };
  });

  // Auto-filter on header row
  if (columns.length > 0) {
    const lastCol = XLSX.utils.encode_col(columns.length - 1);
    ws["!autofilter"] = { ref: `A1:${lastCol}${Math.max(1, dataRows.length + 1)}` };
  }

  // Format currency cells
  for (let r = 0; r < dataRows.length; r++) {
    for (let c = 0; c < columns.length; c++) {
      if (columns[c].dataType === "currency" && typeof dataRows[r][c] === "number") {
        const ref = XLSX.utils.encode_cell({ r: r + 1, c });
        if (ws[ref]) {
          ws[ref].z = "₹#,##0.00";
        }
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, ws, "Export_Data");

  // Second sheet: Export_Metadata
  const istNow = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  const filterSummary =
    meta.conditions.length > 0
      ? meta.conditions
          .map((c) => `${c.fieldKey} ${c.operator} ${Array.isArray(c.value) ? c.value.join(", ") : c.value ?? ""}`)
          .join(" ; ")
      : "None (All Accessible Records)";

  const metaSheet = XLSX.utils.aoa_to_sheet([
    ["BharatEdge Export Metadata", ""],
    ["Module", meta.moduleLabel],
    ["Exported By", meta.exportedBy],
    ["Exported At (IST)", istNow],
    ["Applied RBAC Scope", meta.appliedScope],
    ["Applied Filters", filterSummary],
    ["Total Exported Rows", meta.totalRows],
  ]);
  metaSheet["!cols"] = [{ wch: 24 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, metaSheet, "Export_Metadata");

  const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return Buffer.from(out);
}

export function generateCsvBuffer(
  columns: ExportFieldDef[],
  rows: Record<string, unknown>[]
): Buffer {
  const escapeCsv = (val: unknown): string => {
    const safe = sanitizeSpreadsheetString(val);
    if (/[",\n\r]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const lines: string[] = [];
  lines.push(columns.map((c) => escapeCsv(c.label)).join(","));
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCsv(row[c.key])).join(","));
  }

  // UTF-8 BOM so ₹ and regional characters open cleanly in Microsoft Excel
  const csvContent = "\uFEFF" + lines.join("\r\n");
  return Buffer.from(csvContent, "utf-8");
}

export function generateJsonBuffer(
  columns: ExportFieldDef[],
  rows: Record<string, unknown>[]
): Buffer {
  const mapped = rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (const col of columns) {
      obj[col.label] = row[col.key] ?? "";
    }
    return obj;
  });
  return Buffer.from(JSON.stringify(mapped, null, 2), "utf-8");
}

export async function generatePdfBuffer(
  columns: ExportFieldDef[],
  rows: Record<string, unknown>[],
  meta: ExportGeneratorMeta
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const visibleCols = columns.slice(0, 12);
  const visibleRows = rows.slice(0, 500);

  // Landscape A4
  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const margin = 28;
  const usableWidth = pageWidth - margin * 2;
  const colWidth = usableWidth / Math.max(1, visibleCols.length);
  const rowHeight = 18;

  const istNow = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const drawHeader = () => {
    page.drawText(`BharatEdge — ${meta.moduleLabel} Export`, {
      x: margin,
      y,
      size: 13,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 15;
    page.drawText(
      `Exported by ${meta.exportedBy} | ${istNow} IST | Scope: ${meta.appliedScope} | Rows: ${visibleRows.length}${rows.length > 500 ? ` (capped from ${rows.length})` : ""}`,
      {
        x: margin,
        y,
        size: 8,
        font,
        color: rgb(0.39, 0.45, 0.55),
      }
    );
    y -= 16;

    // Table header bar
    page.drawRectangle({
      x: margin,
      y: y - 4,
      width: usableWidth,
      height: rowHeight,
      color: rgb(0.09, 0.15, 0.25),
    });

    visibleCols.forEach((col, i) => {
      const label = col.label.length > 18 ? `${col.label.slice(0, 16)}..` : col.label;
      page.drawText(label.replace(/[^\x20-\x7E]/g, ""), {
        x: margin + i * colWidth + 4,
        y: y + 1,
        size: 7.5,
        font: boldFont,
        color: rgb(1, 1, 1),
      });
    });
    y -= rowHeight + 2;
  };

  drawHeader();

  visibleRows.forEach((row, rIdx) => {
    if (y < margin + 24) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      drawHeader();
    }

    if (rIdx % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: y - 4,
        width: usableWidth,
        height: rowHeight - 2,
        color: rgb(0.97, 0.98, 0.99),
      });
    }

    visibleCols.forEach((col, i) => {
      const raw = row[col.key];
      const str = String(raw ?? "").replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, " ");
      const clipped = str.length > 22 ? `${str.slice(0, 20)}..` : str;
      page.drawText(clipped, {
        x: margin + i * colWidth + 4,
        y: y + 1,
        size: 7,
        font,
        color: rgb(0.15, 0.2, 0.28),
      });
    });

    y -= rowHeight - 2;
  });

  // Page numbers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(`Page ${idx + 1} of ${pages.length}`, {
      x: pageWidth - margin - 60,
      y: 14,
      size: 7.5,
      font,
      color: rgb(0.5, 0.55, 0.62),
    });
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

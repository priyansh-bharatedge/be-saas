import fs from "fs/promises";
import path from "path";
import {
  PDFDocument,
  PDFPage,
  PDFFont,
  RGB,
  StandardFonts,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  moveTo,
  lineTo,
  appendBezierCurve,
  closePath,
  fill,
  stroke,
  fillAndStroke,
  setFillingColor,
  setStrokingColor,
  setLineWidth,
} from "pdf-lib";

export interface QuotationPdfItem {
  serviceName: string;
  remarks?: string | null;
  withoutGstAmount: number;
  gstAmount: number;
  totalAmount: number;
}

export interface QuotationPdfData {
  quotationNumber: string;
  createdAt: string;
  validUntil?: string | null;
  preparedByName?: string;
  // Client Info
  clientName: string;
  clientPhone?: string | null;
  clientEmail?: string | null;
  clientCity?: string | null;
  clientState?: string | null;
  clientAddress?: string | null;
  // Company Info
  companyName?: string | null;
  companyAddress?: string | null;
  companyType?: string | null;
  gstNumber?: string | null;
  panNumber?: string | null;
  // Services
  services: QuotationPdfItem[];
  // Totals
  subTotal: number;
  discountAmount?: number;
  gstAmount: number;
  grandTotal: number;
  terms?: string | null;
}

// Brand Palette matching BharatEdge Sales Quotation design
const COLOR_ORANGE_DARK = rgb(0.918, 0.345, 0.047); // #EA580C
const COLOR_ORANGE_HEADER_TEXT = rgb(0.604, 0.204, 0.071); // #9A3412
const COLOR_PEACH_ACCENT = rgb(0.992, 0.729, 0.455); // #FDBA74
const COLOR_PEACH_LIGHT = rgb(0.996, 0.843, 0.667); // #FED7AA
const COLOR_PEACH_FILL = rgb(1.0, 0.929, 0.835); // #FFEDD5
const COLOR_CREAM_FILL = rgb(1.0, 0.973, 0.941); // #FFF8F0
const COLOR_SLATE_DARK = rgb(0.08, 0.1, 0.13); // #141921
const COLOR_SLATE_BODY = rgb(0.27, 0.32, 0.39); // #455263
const COLOR_SLATE_MUTED = rgb(0.45, 0.5, 0.56);
const COLOR_WHITE = rgb(1, 1, 1);

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const FRAME_MARGIN = 18;
const CONTENT_X = 46;
const CONTENT_RIGHT_X = PAGE_WIDTH - 46;
const CONTENT_W = CONTENT_RIGHT_X - CONTENT_X;

/**
 * Sanitizes any text string before drawing to StandardFonts in pdf-lib (WinAnsi encoding).
 * Converts Unicode currency symbols, quotes, dashes, bullets, and accents to clean WinAnsi/ASCII equivalents.
 */
export function sanitizePdfText(input?: string | number | null): string {
  if (input === null || input === undefined) return "";

  return String(input)
    .replace(/₹/g, "Rs. ")
    .replace(/€/g, "EUR ")
    .replace(/£/g, "GBP ")
    .replace(/¥/g, "JPY ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[`´]/g, "'")
    .replace(/[–—−]/g, "-")
    .replace(/[•·]/g, "-")
    .replace(/[…]/g, "...")
    .replace(/™/g, "(TM)")
    .replace(/©/g, "(C)")
    .replace(/®/g, "(R)")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .trim();
}

/**
 * Currency formatter using Rs. for clean WinAnsi PDF compatibility
 */
export function formatCurrency(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  return `Rs. ${rounded.toLocaleString("en-IN")}`;
}

function formatReadableDate(raw?: string | null, fallback = "—"): string {
  if (!raw) return fallback;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return sanitizePdfText(raw) || fallback;
  }
  return parsed.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function safeDrawText(
  page: PDFPage,
  text: string | number | undefined | null,
  options: {
    x: number;
    y: number;
    size?: number;
    font?: PDFFont;
    color?: RGB;
  }
) {
  const sanitized = sanitizePdfText(text);
  if (!sanitized) return;
  page.drawText(sanitized, options);
}

function drawCenteredText(
  page: PDFPage,
  text: string | number | undefined | null,
  y: number,
  font: PDFFont,
  size: number,
  color: RGB
) {
  const sanitized = sanitizePdfText(text);
  if (!sanitized) return;
  const textWidth = font.widthOfTextAtSize(sanitized, size);
  page.drawText(sanitized, {
    x: (PAGE_WIDTH - textWidth) / 2,
    y,
    size,
    font,
    color,
  });
}

function drawCenteredLabelValue(
  page: PDFPage,
  label: string,
  value: string,
  y: number,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  size: number,
  color: RGB
) {
  const sLabel = sanitizePdfText(label);
  const sValue = sanitizePdfText(value);
  const gap = sLabel && sValue ? fontRegular.widthOfTextAtSize(" ", size) : 0;
  const labelW = sLabel ? fontBold.widthOfTextAtSize(sLabel, size) : 0;
  const valueW = sValue ? fontRegular.widthOfTextAtSize(sValue, size) : 0;
  const startX = (PAGE_WIDTH - (labelW + gap + valueW)) / 2;
  if (sLabel) {
    page.drawText(sLabel, { x: startX, y, size, font: fontBold, color });
  }
  if (sValue) {
    page.drawText(sValue, { x: startX + labelW + gap, y, size, font: fontRegular, color });
  }
}

function drawRightAlignedText(
  page: PDFPage,
  text: string | number | undefined | null,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: RGB
) {
  const sanitized = sanitizePdfText(text);
  if (!sanitized) return;
  const textWidth = font.widthOfTextAtSize(sanitized, size);
  page.drawText(sanitized, {
    x: rightX - textWidth,
    y,
    size,
    font,
    color,
  });
}

function drawRightAlignedLabelValue(
  page: PDFPage,
  label: string,
  value: string,
  rightX: number,
  y: number,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  size: number,
  labelColor: RGB,
  valueColor: RGB
) {
  const sLabel = sanitizePdfText(label);
  const sValue = sanitizePdfText(value);
  const gap = sLabel && sValue ? fontRegular.widthOfTextAtSize(" ", size) : 0;
  const labelW = sLabel ? fontBold.widthOfTextAtSize(sLabel, size) : 0;
  const valueW = sValue ? fontRegular.widthOfTextAtSize(sValue, size) : 0;
  const startX = rightX - (labelW + gap + valueW);
  if (sLabel) {
    page.drawText(sLabel, { x: startX, y, size, font: fontBold, color: labelColor });
  }
  if (sValue) {
    page.drawText(sValue, {
      x: startX + labelW + gap,
      y,
      size,
      font: fontRegular,
      color: valueColor,
    });
  }
}

/**
 * Word-wraps text accurately within maxWidth using the given PDF font and size.
 */
function wrapTextLines(
  rawText: string | null | undefined,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const clean = sanitizePdfText(rawText);
  if (!clean) return [];

  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let currentLine = "";
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = "";
        }
        // Handle single unbroken token wider than maxWidth
        if (font.widthOfTextAtSize(word, size) > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            const nextChunk = chunk + ch;
            if (font.widthOfTextAtSize(nextChunk, size) <= maxWidth) {
              chunk = nextChunk;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

function drawFilledTriangle(
  page: PDFPage,
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  color: RGB
) {
  page.pushOperators(
    pushGraphicsState(),
    setFillingColor(color),
    moveTo(p1[0], p1[1]),
    lineTo(p2[0], p2[1]),
    lineTo(p3[0], p3[1]),
    closePath(),
    fill(),
    popGraphicsState()
  );
}

/**
 * Draws a rounded rectangle with independent corner radii [topLeft, topRight, bottomRight, bottomLeft].
 */
function drawRoundedRect(
  page: PDFPage,
  opts: {
    x: number;
    y: number;
    width: number;
    height: number;
    radii?: [number, number, number, number];
    fillColor?: RGB;
    borderColor?: RGB;
    borderWidth?: number;
  }
) {
  const { x, y, width, height, fillColor, borderColor, borderWidth = 1 } = opts;
  const maxR = Math.min(width / 2, height / 2);
  const [tl, tr, br, bl] = (opts.radii || [0, 0, 0, 0]).map((r) =>
    Math.max(0, Math.min(r, maxR))
  );
  const k = 0.5522847498;

  const ops: any[] = [pushGraphicsState()];
  if (fillColor) ops.push(setFillingColor(fillColor));
  if (borderColor) {
    ops.push(setStrokingColor(borderColor), setLineWidth(borderWidth));
  }

  ops.push(moveTo(x + bl, y));
  ops.push(lineTo(x + width - br, y));
  if (br > 0) {
    ops.push(
      appendBezierCurve(
        x + width - br + k * br,
        y,
        x + width,
        y + br - k * br,
        x + width,
        y + br
      )
    );
  }
  ops.push(lineTo(x + width, y + height - tr));
  if (tr > 0) {
    ops.push(
      appendBezierCurve(
        x + width,
        y + height - tr + k * tr,
        x + width - tr + k * tr,
        y + height,
        x + width - tr,
        y + height
      )
    );
  }
  ops.push(lineTo(x + tl, y + height));
  if (tl > 0) {
    ops.push(
      appendBezierCurve(
        x + tl - k * tl,
        y + height,
        x,
        y + height - tl + k * tl,
        x,
        y + height - tl
      )
    );
  }
  ops.push(lineTo(x, y + bl));
  if (bl > 0) {
    ops.push(
      appendBezierCurve(
        x,
        y + bl - k * bl,
        x + bl - k * bl,
        y,
        x + bl,
        y
      )
    );
  }
  ops.push(closePath());

  if (fillColor && borderColor) {
    ops.push(fillAndStroke());
  } else if (fillColor) {
    ops.push(fill());
  } else if (borderColor) {
    ops.push(stroke());
  }
  ops.push(popGraphicsState());
  page.pushOperators(...ops);
}

/**
 * Draws crisp 1px orange page frame and two-tone diagonal geometric corner ribbons
 * in top-right and bottom-left corners matching BharatEdge Sales Quotation branding.
 */
function drawPageFrameAndAccents(page: PDFPage) {
  const leftX = FRAME_MARGIN;
  const bottomY = FRAME_MARGIN;
  const rightX = PAGE_WIDTH - FRAME_MARGIN;
  const topY = PAGE_HEIGHT - FRAME_MARGIN;
  const frameW = PAGE_WIDTH - FRAME_MARGIN * 2;
  const frameH = PAGE_HEIGHT - FRAME_MARGIN * 2;

  // White interior page surface
  page.drawRectangle({
    x: leftX,
    y: bottomY,
    width: frameW,
    height: frameH,
    color: COLOR_WHITE,
  });

  // Top-right two-tone diagonal ribbon
  drawFilledTriangle(
    page,
    [rightX - 118, topY],
    [rightX, topY],
    [rightX, topY - 118],
    COLOR_PEACH_ACCENT
  );
  drawFilledTriangle(
    page,
    [rightX - 80, topY],
    [rightX, topY],
    [rightX, topY - 80],
    COLOR_ORANGE_DARK
  );

  // Bottom-left two-tone diagonal ribbon
  drawFilledTriangle(
    page,
    [leftX, bottomY + 96],
    [leftX, bottomY],
    [leftX + 96, bottomY],
    COLOR_PEACH_LIGHT
  );
  drawFilledTriangle(
    page,
    [leftX, bottomY + 62],
    [leftX, bottomY],
    [leftX + 62, bottomY],
    COLOR_PEACH_ACCENT
  );

  // Crisp 1px outer BharatEdge orange border
  page.drawRectangle({
    x: leftX,
    y: bottomY,
    width: frameW,
    height: frameH,
    borderColor: COLOR_ORANGE_DARK,
    borderWidth: 1,
  });
}

async function loadLogoImage(pdfDoc: PDFDocument) {
  try {
    const logoPath = path.join(process.cwd(), "public", "be-logo.png");
    const pngBytes = await fs.readFile(logoPath);
    return await pdfDoc.embedPng(pngBytes);
  } catch {
    return null;
  }
}

export async function generateQuotationPdf(data: QuotationPdfData): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  drawPageFrameAndAccents(page);

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const logoImage = await loadLogoImage(pdfDoc);

  const addNewPage = (): number => {
    page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    drawPageFrameAndAccents(page);
    return PAGE_HEIGHT - 54;
  };

  let curY = PAGE_HEIGHT - 44;

  // =========================================================================
  // 1. CENTERED BRAND HEADER (Official BharatEdge Logo + SALES QUOTATION + Meta)
  // =========================================================================
  if (logoImage) {
    const logoW = 192;
    const logoH = (logoImage.height / logoImage.width) * logoW;
    page.drawImage(logoImage, {
      x: (PAGE_WIDTH - logoW) / 2,
      y: curY - logoH,
      width: logoW,
      height: logoH,
    });
    curY -= logoH + 22;
  } else {
    drawCenteredText(page, "bharatedge", curY - 12, fontBold, 24, COLOR_SLATE_DARK);
    curY -= 36;
  }

  drawCenteredText(page, "SALES QUOTATION", curY, fontBold, 17, COLOR_ORANGE_DARK);
  curY -= 17;

  drawCenteredLabelValue(
    page,
    "Quotation Number: ",
    data.quotationNumber,
    curY,
    fontBold,
    font,
    9,
    COLOR_SLATE_DARK
  );
  curY -= 13;

  const formattedDate = formatReadableDate(data.createdAt, formatReadableDate(new Date().toISOString()));
  drawCenteredLabelValue(page, "Date: ", formattedDate, curY, fontBold, font, 9, COLOR_SLATE_DARK);
  curY -= 13;

  const validUntilStr = data.validUntil
    ? formatReadableDate(data.validUntil)
    : "30 Days from Issue";
  drawCenteredLabelValue(
    page,
    "Valid Until: ",
    validUntilStr,
    curY,
    fontBold,
    font,
    8.5,
    COLOR_SLATE_BODY
  );

  curY -= 26;

  // =========================================================================
  // 2. TWO-COLUMN FROM: & TO: SECTION (Clean Borderless Alignment)
  // =========================================================================
  const fromStartY = curY;
  let leftY = fromStartY;

  safeDrawText(page, "FROM:", {
    x: CONTENT_X,
    y: leftY,
    size: 9,
    font: fontBold,
    color: COLOR_SLATE_DARK,
  });
  leftY -= 14;

  safeDrawText(page, "BharatEdge Services", {
    x: CONTENT_X,
    y: leftY,
    size: 10,
    font: fontBold,
    color: COLOR_ORANGE_DARK,
  });
  leftY -= 13;

  for (const line of [
    "102, SKYLAR BUILDING, Prahlad Nagar,",
    "Ahmedabad, Gujarat 380015",
  ]) {
    safeDrawText(page, line, {
      x: CONTENT_X,
      y: leftY,
      size: 8.5,
      font,
      color: COLOR_SLATE_BODY,
    });
    leftY -= 11.5;
  }

  const fromContacts: Array<[string, string]> = [
    ["Phone: ", "6357994583"],
    ["Email: ", "support@bharat-edge.com"],
    ["Prepared By: ", data.preparedByName || "Sales Operations"],
  ];
  for (const [lbl, val] of fromContacts) {
    const cleanLbl = sanitizePdfText(lbl);
    const lblW = fontBold.widthOfTextAtSize(cleanLbl, 8.5);
    const gap = font.widthOfTextAtSize(" ", 8.5);
    safeDrawText(page, cleanLbl, {
      x: CONTENT_X,
      y: leftY,
      size: 8.5,
      font: fontBold,
      color: COLOR_SLATE_DARK,
    });
    safeDrawText(page, val, {
      x: CONTENT_X + lblW + gap,
      y: leftY,
      size: 8.5,
      font,
      color: COLOR_SLATE_BODY,
    });
    leftY -= 12;
  }

  // Right Column (TO:)
  let rightY = fromStartY;
  const maxRightColWidth = 235;

  drawRightAlignedText(page, "TO:", CONTENT_RIGHT_X, rightY, fontBold, 9, COLOR_SLATE_DARK);
  rightY -= 14;

  const clientHeadingLines = wrapTextLines(data.clientName, fontBold, 10, maxRightColWidth);
  for (const line of clientHeadingLines) {
    drawRightAlignedText(page, line, CONTENT_RIGHT_X, rightY, fontBold, 10, COLOR_ORANGE_DARK);
    rightY -= 12.5;
  }

  if (data.companyName) {
    const compLines = wrapTextLines(data.companyName, fontBold, 8.8, maxRightColWidth);
    for (const line of compLines) {
      drawRightAlignedText(page, line, CONTENT_RIGHT_X, rightY, fontBold, 8.8, COLOR_SLATE_DARK);
      rightY -= 11.5;
    }
  }

  const cityState = [data.clientCity, data.clientState].filter(Boolean).join(", ");
  const addressParts = [
    data.clientAddress || data.companyAddress || "",
    cityState,
  ].filter(Boolean);
  const fullLocation = Array.from(new Set(addressParts)).join(", ");
  if (fullLocation) {
    const locLines = wrapTextLines(fullLocation, font, 8.5, maxRightColWidth);
    for (const line of locLines) {
      drawRightAlignedText(page, line, CONTENT_RIGHT_X, rightY, font, 8.5, COLOR_SLATE_BODY);
      rightY -= 11.5;
    }
  }

  if (data.clientPhone) {
    drawRightAlignedLabelValue(
      page,
      "Phone: ",
      data.clientPhone,
      CONTENT_RIGHT_X,
      rightY,
      fontBold,
      font,
      8.5,
      COLOR_SLATE_DARK,
      COLOR_SLATE_BODY
    );
    rightY -= 12;
  }

  if (data.clientEmail) {
    drawRightAlignedLabelValue(
      page,
      "Email: ",
      data.clientEmail,
      CONTENT_RIGHT_X,
      rightY,
      fontBold,
      font,
      8.5,
      COLOR_SLATE_DARK,
      COLOR_SLATE_BODY
    );
    rightY -= 12;
  }

  if (data.gstNumber) {
    drawRightAlignedLabelValue(
      page,
      "GSTIN: ",
      data.gstNumber,
      CONTENT_RIGHT_X,
      rightY,
      fontBold,
      font,
      8.5,
      COLOR_SLATE_DARK,
      COLOR_SLATE_BODY
    );
    rightY -= 12;
  }

  if (data.panNumber) {
    drawRightAlignedLabelValue(
      page,
      "PAN: ",
      data.panNumber,
      CONTENT_RIGHT_X,
      rightY,
      fontBold,
      font,
      8.5,
      COLOR_SLATE_DARK,
      COLOR_SLATE_BODY
    );
    rightY -= 12;
  }

  curY = Math.min(leftY, rightY) - 18;

  // =========================================================================
  // 3. ITEMIZED QUOTATION TABLE & INTEGRATED SUMMARY FOOTER ROWS
  // =========================================================================
  safeDrawText(page, "ITEMIZED QUOTATION DETAILS:", {
    x: CONTENT_X,
    y: curY,
    size: 9.2,
    font: fontBold,
    color: COLOR_SLATE_DARK,
  });
  curY -= 12;

  const colW = {
    idx: 24,
    desc: 154,
    remarks: 127,
    base: 64,
    gst: 64,
    total: CONTENT_W - (24 + 154 + 127 + 64 + 64),
  };
  const colX = {
    idx: CONTENT_X,
    desc: CONTENT_X + colW.idx,
    remarks: CONTENT_X + colW.idx + colW.desc,
    base: CONTENT_X + colW.idx + colW.desc + colW.remarks,
    gst: CONTENT_X + colW.idx + colW.desc + colW.remarks + colW.base,
    total: CONTENT_X + colW.idx + colW.desc + colW.remarks + colW.base + colW.gst,
  };
  const columnDividers = [
    colX.desc,
    colX.remarks,
    colX.base,
    colX.gst,
    colX.total,
  ];

  // Prepare wrapped row layouts before drawing so borders & rounded corners align cleanly
  const rowLayouts = data.services.map((item, idx) => {
    const descLines = wrapTextLines(item.serviceName, fontBold, 8.5, colW.desc - 12);
    const remarkLines = wrapTextLines(item.remarks || "-", font, 8, colW.remarks - 12);
    const maxLines = Math.max(descLines.length || 1, remarkLines.length || 1);
    const height = Math.max(25, maxLines * 11.2 + 12);
    return {
      index: idx + 1,
      item,
      descLines: descLines.length > 0 ? descLines : ["-"],
      remarkLines: remarkLines.length > 0 ? remarkLines : ["-"],
      height,
    };
  });

  const headerH = 26;
  const hasDiscount = (data.discountAmount || 0) > 0;
  const summaryRowH = 22;
  const totalRowH = 25;
  const summarySectionH =
    summaryRowH * (hasDiscount ? 3 : 2) + totalRowH;

  const drawTableHeader = (startY: number) => {
    drawRoundedRect(page, {
      x: CONTENT_X,
      y: startY - headerH,
      width: CONTENT_W,
      height: headerH,
      radii: [8, 8, 0, 0],
      fillColor: COLOR_PEACH_FILL,
    });

    const headerY = startY - 16.5;
    safeDrawText(page, "#", {
      x: colX.idx + 8,
      y: headerY,
      size: 8,
      font: fontBold,
      color: COLOR_ORANGE_HEADER_TEXT,
    });
    safeDrawText(page, "Service / Item Description", {
      x: colX.desc + 6,
      y: headerY,
      size: 8,
      font: fontBold,
      color: COLOR_ORANGE_HEADER_TEXT,
    });
    safeDrawText(page, "Remarks", {
      x: colX.remarks + 6,
      y: headerY,
      size: 8,
      font: fontBold,
      color: COLOR_ORANGE_HEADER_TEXT,
    });
    drawRightAlignedText(
      page,
      "Base (Rs.)",
      colX.gst - 6,
      headerY,
      fontBold,
      8,
      COLOR_ORANGE_HEADER_TEXT
    );
    drawRightAlignedText(
      page,
      "GST (18%)",
      colX.total - 6,
      headerY,
      fontBold,
      8,
      COLOR_ORANGE_HEADER_TEXT
    );
    drawRightAlignedText(
      page,
      "Total (Rs.)",
      CONTENT_RIGHT_X - 8,
      headerY,
      fontBold,
      8,
      COLOR_ORANGE_HEADER_TEXT
    );

    // Header vertical column separators + bottom rule
    for (const dx of columnDividers) {
      page.drawLine({
        start: { x: dx, y: startY },
        end: { x: dx, y: startY - headerH },
        color: COLOR_PEACH_LIGHT,
        thickness: 0.7,
      });
    }
    page.drawLine({
      start: { x: CONTENT_X, y: startY - headerH },
      end: { x: CONTENT_RIGHT_X, y: startY - headerH },
      color: COLOR_PEACH_ACCENT,
      thickness: 0.8,
    });
  };

  let tableSegmentTopY = curY;
  drawTableHeader(tableSegmentTopY);
  curY -= headerH;

  for (let i = 0; i < rowLayouts.length; i++) {
    const row = rowLayouts[i];
    const isLastRow = i === rowLayouts.length - 1;
    const minNeededForRow = row.height + (isLastRow ? summarySectionH + 20 : 40);

    if (curY - minNeededForRow < 70) {
      // Close current page's partial table frame cleanly before adding next page
      drawRoundedRect(page, {
        x: CONTENT_X,
        y: curY,
        width: CONTENT_W,
        height: tableSegmentTopY - curY,
        radii: [8, 8, 4, 4],
        borderColor: COLOR_ORANGE_DARK,
        borderWidth: 1,
      });
      curY = addNewPage();
      tableSegmentTopY = curY;
      drawTableHeader(tableSegmentTopY);
      curY -= headerH;
    }

    if (i % 2 === 1) {
      page.drawRectangle({
        x: CONTENT_X,
        y: curY - row.height,
        width: CONTENT_W,
        height: row.height,
        color: COLOR_CREAM_FILL,
      });
    }

    const firstLineY = curY - 14.5;
    safeDrawText(page, String(row.index), {
      x: colX.idx + 8,
      y: firstLineY,
      size: 8.2,
      font,
      color: COLOR_SLATE_BODY,
    });

    row.descLines.forEach((line, li) => {
      safeDrawText(page, line, {
        x: colX.desc + 6,
        y: firstLineY - li * 11.2,
        size: 8.5,
        font: fontBold,
        color: COLOR_SLATE_DARK,
      });
    });

    row.remarkLines.forEach((line, li) => {
      safeDrawText(page, line, {
        x: colX.remarks + 6,
        y: firstLineY - li * 11.2,
        size: 7.8,
        font,
        color: COLOR_SLATE_BODY,
      });
    });

    drawRightAlignedText(
      page,
      formatCurrency(row.item.withoutGstAmount),
      colX.gst - 6,
      firstLineY,
      font,
      8.3,
      COLOR_SLATE_DARK
    );
    drawRightAlignedText(
      page,
      formatCurrency(row.item.gstAmount),
      colX.total - 6,
      firstLineY,
      font,
      8.3,
      COLOR_SLATE_DARK
    );
    drawRightAlignedText(
      page,
      formatCurrency(row.item.totalAmount),
      CONTENT_RIGHT_X - 8,
      firstLineY,
      fontBold,
      8.5,
      COLOR_SLATE_DARK
    );

    // Column dividers + row bottom divider
    for (const dx of columnDividers) {
      page.drawLine({
        start: { x: dx, y: curY },
        end: { x: dx, y: curY - row.height },
        color: COLOR_PEACH_LIGHT,
        thickness: 0.6,
      });
    }
    page.drawLine({
      start: { x: CONTENT_X, y: curY - row.height },
      end: { x: CONTENT_RIGHT_X, y: curY - row.height },
      color: COLOR_PEACH_LIGHT,
      thickness: 0.7,
    });

    curY -= row.height;
  }

  // Integrated Summary Footer Rows inside Table
  const summaryRows: Array<{ label: string; value: string; isDiscount?: boolean }> = [
    { label: "Subtotal (Base Value)", value: formatCurrency(data.subTotal) },
  ];
  if (hasDiscount) {
    summaryRows.push({
      label: "Discount",
      value: `- ${formatCurrency(data.discountAmount || 0)}`,
      isDiscount: true,
    });
  }
  summaryRows.push({
    label: "Tax (GST 18%)",
    value: formatCurrency(data.gstAmount),
  });

  const labelCenterX = CONTENT_X + (colX.total - CONTENT_X) / 2;

  for (const sRow of summaryRows) {
    page.drawRectangle({
      x: CONTENT_X,
      y: curY - summaryRowH,
      width: CONTENT_W,
      height: summaryRowH,
      color: COLOR_WHITE,
    });

    const lblW = font.widthOfTextAtSize(sRow.label, 8.5);
    safeDrawText(page, sRow.label, {
      x: labelCenterX - lblW / 2,
      y: curY - 14.5,
      size: 8.5,
      font,
      color: COLOR_SLATE_DARK,
    });
    drawRightAlignedText(
      page,
      sRow.value,
      CONTENT_RIGHT_X - 8,
      curY - 14.5,
      fontBold,
      8.5,
      sRow.isDiscount ? COLOR_ORANGE_DARK : COLOR_SLATE_DARK
    );

    page.drawLine({
      start: { x: colX.total, y: curY },
      end: { x: colX.total, y: curY - summaryRowH },
      color: COLOR_PEACH_LIGHT,
      thickness: 0.6,
    });
    page.drawLine({
      start: { x: CONTENT_X, y: curY - summaryRowH },
      end: { x: CONTENT_RIGHT_X, y: curY - summaryRowH },
      color: COLOR_PEACH_LIGHT,
      thickness: 0.7,
    });

    curY -= summaryRowH;
  }

  // Highlighted Total Amount Row with rounded bottom corners
  drawRoundedRect(page, {
    x: CONTENT_X,
    y: curY - totalRowH,
    width: CONTENT_W,
    height: totalRowH,
    radii: [0, 0, 8, 8],
    fillColor: COLOR_PEACH_FILL,
  });

  const totalLabel = "Total Amount";
  const totalLblW = fontBold.widthOfTextAtSize(totalLabel, 9.5);
  safeDrawText(page, totalLabel, {
    x: labelCenterX - totalLblW / 2,
    y: curY - 16,
    size: 9.5,
    font: fontBold,
    color: COLOR_SLATE_DARK,
  });
  drawRightAlignedText(
    page,
    formatCurrency(data.grandTotal),
    CONTENT_RIGHT_X - 8,
    curY - 16,
    fontBold,
    10,
    COLOR_SLATE_DARK
  );

  page.drawLine({
    start: { x: colX.total, y: curY },
    end: { x: colX.total, y: curY - totalRowH },
    color: COLOR_PEACH_ACCENT,
    thickness: 0.7,
  });

  curY -= totalRowH;

  // Outer 1px #EA580C rounded border framing the entire table
  drawRoundedRect(page, {
    x: CONTENT_X,
    y: curY,
    width: CONTENT_W,
    height: tableSegmentTopY - curY,
    radii: [8, 8, 8, 8],
    borderColor: COLOR_ORANGE_DARK,
    borderWidth: 1,
  });

  curY -= 16;

  // =========================================================================
  // 4. OFFICIAL BANK PAYMENT INSTRUCTIONS CARD (Matching Soft-Peach Theme)
  // =========================================================================
  const bankCardH = 58;
  if (curY - bankCardH < 135) {
    curY = addNewPage();
  }

  drawRoundedRect(page, {
    x: CONTENT_X,
    y: curY - bankCardH,
    width: CONTENT_W,
    height: bankCardH,
    radii: [6, 6, 6, 6],
    fillColor: COLOR_CREAM_FILL,
    borderColor: COLOR_PEACH_ACCENT,
    borderWidth: 0.8,
  });

  safeDrawText(page, "OFFICIAL BANK PAYMENT INSTRUCTIONS", {
    x: CONTENT_X + 12,
    y: curY - 14,
    size: 8,
    font: fontBold,
    color: COLOR_ORANGE_DARK,
  });
  safeDrawText(page, "A/C Name: BharatEdge Services Private Limited (BSPL)", {
    x: CONTENT_X + 12,
    y: curY - 26,
    size: 8.2,
    font: fontBold,
    color: COLOR_SLATE_DARK,
  });
  safeDrawText(
    page,
    "Bank: HDFC Bank Ltd  |  A/C No: 50100000000001  |  IFSC Code: HDFC0000006  |  Branch: Bodakdev, Ahmedabad",
    {
      x: CONTENT_X + 12,
      y: curY - 38,
      size: 7.8,
      font,
      color: COLOR_SLATE_BODY,
    }
  );
  safeDrawText(page, "Alternate Entity: BharatEdge Allied Platforms LLP (BSAPL)", {
    x: CONTENT_X + 12,
    y: curY - 49,
    size: 7.6,
    font,
    color: COLOR_SLATE_MUTED,
  });

  curY -= bankCardH + 18;

  // =========================================================================
  // 5. BULLETED TERMS AND CONDITIONS (Properly Wrapped — Zero Clipping)
  // =========================================================================
  if (curY < 150) {
    curY = addNewPage();
  }

  safeDrawText(page, "TERMS AND CONDITIONS:", {
    x: CONTENT_X,
    y: curY,
    size: 9.2,
    font: fontBold,
    color: COLOR_SLATE_DARK,
  });
  curY -= 14;

  const defaultBullets: Array<{ prefix?: string; text: string }> = [
    {
      prefix: "Payment Terms: ",
      text: "50% advance upon quotation confirmation, remaining balance due prior to delivery or milestone sign-off.",
    },
    {
      prefix: "Delivery Time: ",
      text: "Estimated project onboarding & initiation within 2-5 business days upon receipt of required documentation.",
    },
    {
      prefix: "Validity: ",
      text: "This quotation is valid for 30 days from the date of issue.",
    },
    {
      prefix: "Taxes & Fees: ",
      text: "GST @ 18% is applicable as per government statutory guidelines. Government statutory fees are billed at actuals.",
    },
    {
      prefix: "Confidentiality & Support: ",
      text: "All project discussions and data remain strictly confidential. For assistance, reach out to support@bharat-edge.com.",
    },
  ];

  const customLines = data.terms
    ? sanitizePdfText(data.terms)
        .split(/\r?\n/)
        .map((l) => l.replace(/^(\d+[\.\)]\s*|[-*]\s*)/, "").trim())
        .filter(Boolean)
    : [];

  const bulletItems: Array<{ prefix?: string; text: string }> =
    customLines.length > 0
      ? customLines.map((line) => {
          const colonIdx = line.indexOf(":");
          if (colonIdx > 0 && colonIdx <= 32) {
            return {
              prefix: line.slice(0, colonIdx + 1) + " ",
              text: line.slice(colonIdx + 1).trim(),
            };
          }
          return { text: line };
        })
      : defaultBullets;

  const bulletIndent = CONTENT_X + 13;
  const bulletMaxWidth = CONTENT_RIGHT_X - bulletIndent;

  for (const item of bulletItems) {
    const combinedText = `${item.prefix || ""}${item.text}`;
    const wrapped = wrapTextLines(combinedText, font, 8.2, bulletMaxWidth);
    const neededH = wrapped.length * 11 + 5;

    if (curY - neededH < 95) {
      curY = addNewPage();
    }

    // Vector bullet dot (avoids WinAnsi glyph discrepancy)
    page.drawCircle({
      x: CONTENT_X + 5,
      y: curY + 2.7,
      size: 1.5,
      color: COLOR_SLATE_DARK,
    });

    wrapped.forEach((line, lineIdx) => {
      if (lineIdx === 0 && item.prefix) {
        const prefixClean = sanitizePdfText(item.prefix);
        if (line.startsWith(prefixClean)) {
          const rest = line.slice(prefixClean.length).trimStart();
          const prefixW = fontBold.widthOfTextAtSize(prefixClean, 8.2);
          const gap = rest ? font.widthOfTextAtSize(" ", 8.2) : 0;
          safeDrawText(page, prefixClean, {
            x: bulletIndent,
            y: curY,
            size: 8.2,
            font: fontBold,
            color: COLOR_SLATE_DARK,
          });
          if (rest) {
            safeDrawText(page, rest, {
              x: bulletIndent + prefixW + gap,
              y: curY,
              size: 8.2,
              font,
              color: COLOR_SLATE_BODY,
            });
          }
        } else {
          safeDrawText(page, line, {
            x: bulletIndent,
            y: curY,
            size: 8.2,
            font,
            color: COLOR_SLATE_BODY,
          });
        }
      } else {
        safeDrawText(page, line, {
          x: bulletIndent,
          y: curY,
          size: 8.2,
          font,
          color: COLOR_SLATE_BODY,
        });
      }
      curY -= 11;
    });

    curY -= 3.5;
  }

  // =========================================================================
  // 6. BOTTOM-RIGHT SIGNATORY BLOCK
  // =========================================================================
  if (curY < 96) {
    curY = addNewPage();
  }

  const sigPreparedY = Math.min(curY - 12, 92);
  drawRightAlignedText(
    page,
    `Prepared By: ${data.preparedByName || "Sales Operations"}`,
    CONTENT_RIGHT_X,
    sigPreparedY,
    font,
    8.5,
    COLOR_SLATE_DARK
  );

  drawRightAlignedText(
    page,
    "BharatEdge Services",
    CONTENT_RIGHT_X,
    56,
    fontBold,
    9.5,
    COLOR_ORANGE_DARK
  );
  drawRightAlignedText(
    page,
    "Authorized Signatory / CRM Operations",
    CONTENT_RIGHT_X,
    44,
    font,
    8,
    COLOR_SLATE_BODY
  );

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

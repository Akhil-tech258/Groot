import type { ProposalDocumentInput } from './proposalDocument.ts';
import { formatMinorPdfCurrency } from './proposalMoney.ts';

// Zero-dependency PDF 1.4 writer using standard Type1 Helvetica fonts.
// Guarantees crisp printable vector PDFs offline with zero external binaries or paid APIs.

const PAGE_WIDTH = 595.28; // A4 width in points
const PAGE_HEIGHT = 841.89; // A4 height in points
const MARGIN_X = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const BOTTOM_MARGIN = 54;

function toPdfAscii(input: string): string {
  // Replace common Unicode punctuation with clean ASCII equivalents for WinAnsi Type1 fonts.
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u20B9/g, 'Rs. ')
    .replace(/\u20AC/g, 'EUR ')
    .replace(/\u00A3/g, 'GBP ')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfString(raw: string): string {
  return toPdfAscii(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function approxCharWidth(fontSize: number, bold: boolean): number {
  return fontSize * (bold ? 0.56 : 0.51);
}

function wrapText(text: string, maxWidthPt: number, fontSize: number, bold = false): string[] {
  const maxChars = Math.max(12, Math.floor(maxWidthPt / approxCharWidth(fontSize, bold)));
  const lines: string[] = [];
  const paragraphs = toPdfAscii(text).split(/\r?\n/);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
      while (current.length > maxChars) {
        lines.push(current.slice(0, maxChars));
        current = current.slice(maxChars);
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

class PdfPageBuilder {
  readonly pages: string[][] = [[]];
  y = PAGE_HEIGHT - 56;

  private get cmds(): string[] {
    return this.pages[this.pages.length - 1];
  }

  ensureSpace(neededPt: number): void {
    if (this.y - neededPt < BOTTOM_MARGIN) {
      this.pages.push([]);
      this.y = PAGE_HEIGHT - 54;
    }
  }

  rectFill(x: number, y: number, w: number, h: number, rgb: [number, number, number]): void {
    this.cmds.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`,
      `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`,
      '0 0 0 rg',
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.6, gray = 0.78): void {
    this.cmds.push(
      `${gray.toFixed(2)} G`,
      `${width.toFixed(2)} w`,
      `${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`,
      '0 G',
    );
  }

  text(
    str: string,
    x: number,
    y: number,
    opts: { size?: number; bold?: boolean; rgb?: [number, number, number] } = {},
  ): void {
    const size = opts.size ?? 10;
    const fontKey = opts.bold ? '/F2' : '/F1';
    const rgb = opts.rgb ?? [0.10, 0.14, 0.12];
    this.cmds.push(
      `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`,
      'BT',
      `${fontKey} ${size.toFixed(1)} Tf`,
      `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm`,
      `(${escapePdfString(str)}) Tj`,
      'ET',
    );
  }

  rightText(
    str: string,
    rightX: number,
    y: number,
    opts: { size?: number; bold?: boolean; rgb?: [number, number, number] } = {},
  ): void {
    const size = opts.size ?? 10;
    const estWidth = toPdfAscii(str).length * approxCharWidth(size, Boolean(opts.bold));
    this.text(str, Math.max(MARGIN_X, rightX - estWidth), y, opts);
  }

  sectionHeading(label: string): void {
    this.ensureSpace(34);
    this.y -= 10;
    this.text(label.toUpperCase(), MARGIN_X, this.y, {
      size: 9,
      bold: true,
      rgb: [0.122, 0.302, 0.227], // Deep forest green #1F4D3A
    });
    this.y -= 6;
    this.line(MARGIN_X, this.y, MARGIN_X + CONTENT_WIDTH, this.y, 0.6, 0.82);
    this.y -= 14;
  }

  paragraph(text: string, size = 10, rgb: [number, number, number] = [0.14, 0.18, 0.16]): void {
    const lines = wrapText(text, CONTENT_WIDTH, size, false);
    const lineHeight = size * 1.45;
    for (const ln of lines) {
      this.ensureSpace(lineHeight + 4);
      if (ln) {
        this.text(ln, MARGIN_X, this.y, { size, rgb });
      }
      this.y -= lineHeight;
    }
  }
}

function formatPdfDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(y, m - 1, d));
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

// Strictly excludes privateNotes; only public client info, owner profile, and proposal fields are included.
export function buildProposalPdf(doc: ProposalDocumentInput): Buffer {
  const b = new PdfPageBuilder();
  const forest: [number, number, number] = [0.122, 0.302, 0.227];
  const muted: [number, number, number] = [0.34, 0.39, 0.36];
  const ink: [number, number, number] = [0.10, 0.14, 0.12];

  // Top forest-green accent strip
  b.rectFill(0, PAGE_HEIGHT - 12, PAGE_WIDTH, 12, forest);
  b.y = PAGE_HEIGHT - 44;

  b.text('PROJECT PROPOSAL', MARGIN_X, b.y, { size: 8.5, bold: true, rgb: forest });
  b.rightText(`Version ${doc.version}`, MARGIN_X + CONTENT_WIDTH, b.y, {
    size: 9.5,
    bold: true,
    rgb: ink,
  });
  b.y -= 24;

  const titleLines = wrapText(doc.title.trim() || 'Website proposal', CONTENT_WIDTH - 130, 19, true);
  for (const ln of titleLines) {
    b.text(ln, MARGIN_X, b.y, { size: 19, bold: true, rgb: ink });
    b.y -= 23;
  }

  b.rightText(`Date: ${formatPdfDate(doc.createdAt)}`, MARGIN_X + CONTENT_WIDTH, b.y + 18, {
    size: 8.8,
    rgb: muted,
  });
  b.rightText(`Valid until: ${formatPdfDate(doc.validUntil)}`, MARGIN_X + CONTENT_WIDTH, b.y + 5, {
    size: 8.8,
    rgb: muted,
  });

  b.y -= 6;
  b.line(MARGIN_X, b.y, MARGIN_X + CONTENT_WIDTH, b.y, 0.8, 0.78);
  b.y -= 18;

  // Prepared for / Prepared by two-column block
  const colRightX = MARGIN_X + CONTENT_WIDTH / 2 + 12;
  const startPartyY = b.y;

  b.text('PREPARED FOR', MARGIN_X, b.y, { size: 7.5, bold: true, rgb: muted });
  b.text('PREPARED BY', colRightX, b.y, { size: 7.5, bold: true, rgb: muted });
  b.y -= 13;

  let leftY = b.y;
  const clientLines = [
    doc.client.name,
    [doc.client.category, doc.client.area].filter(Boolean).join(', '),
    doc.client.address ?? '',
    doc.client.phone ?? '',
    doc.client.email ?? '',
  ].filter(Boolean);
  clientLines.forEach((line, idx) => {
    for (const w of wrapText(line, CONTENT_WIDTH / 2 - 14, 9.5, idx === 0)) {
      b.text(w, MARGIN_X, leftY, { size: 9.5, bold: idx === 0, rgb: idx === 0 ? ink : muted });
      leftY -= 13;
    }
  });

  let rightY = startPartyY - 13;
  const ownerHeading =
    doc.owner.businessName.trim() || doc.owner.ownerName.trim() || 'Web developer';
  const ownerLines = [
    ownerHeading,
    doc.owner.businessName.trim() ? doc.owner.ownerName.trim() : '',
    doc.owner.phone.trim(),
    doc.owner.email.trim(),
  ].filter(Boolean);
  ownerLines.forEach((line, idx) => {
    for (const w of wrapText(line, CONTENT_WIDTH / 2 - 14, 9.5, idx === 0)) {
      b.text(w, colRightX, rightY, { size: 9.5, bold: idx === 0, rgb: idx === 0 ? ink : muted });
      rightY -= 13;
    }
  });

  b.y = Math.min(leftY, rightY) - 6;

  // Scope
  if (doc.summary?.trim()) {
    b.sectionHeading('Scope');
    b.paragraph(doc.summary.trim(), 9.8, ink);
  }

  // Deliverables table
  b.sectionHeading(`Deliverables (${doc.currency})`);
  b.text('ITEM', MARGIN_X, b.y, { size: 8, bold: true, rgb: muted });
  b.rightText('AMOUNT', MARGIN_X + CONTENT_WIDTH, b.y, { size: 8, bold: true, rgb: muted });
  b.y -= 6;
  b.line(MARGIN_X, b.y, MARGIN_X + CONTENT_WIDTH, b.y, 0.8, 0.2);
  b.y -= 13;

  const itemColWidth = CONTENT_WIDTH - 115;
  for (const item of doc.deliverables) {
    const descLines = item.description?.trim()
      ? wrapText(item.description.trim(), itemColWidth, 8.8, false)
      : [];
    const nameLines = wrapText(item.name.trim(), itemColWidth, 9.8, true);
    const blockHeight = nameLines.length * 13 + descLines.length * 11.5 + 10;
    b.ensureSpace(blockHeight);

    const rowTopY = b.y;
    for (const nl of nameLines) {
      b.text(nl, MARGIN_X, b.y, { size: 9.8, bold: true, rgb: ink });
      b.y -= 13;
    }
    b.rightText(
      formatMinorPdfCurrency(item.unitPriceMinor, doc.currency),
      MARGIN_X + CONTENT_WIDTH,
      rowTopY,
      { size: 9.8, bold: true, rgb: ink },
    );
    for (const dl of descLines) {
      b.text(dl, MARGIN_X, b.y, { size: 8.8, rgb: muted });
      b.y -= 11.5;
    }
    b.y -= 3;
    b.line(MARGIN_X, b.y, MARGIN_X + CONTENT_WIDTH, b.y, 0.4, 0.86);
    b.y -= 11;
  }

  // Totals block
  b.ensureSpace(64);
  const labelX = MARGIN_X + CONTENT_WIDTH - 220;
  b.y -= 4;
  b.line(labelX, b.y, MARGIN_X + CONTENT_WIDTH, b.y, 1.4, 0.25);
  b.y -= 14;
  b.text('Total', labelX, b.y, { size: 11.5, bold: true, rgb: forest });
  b.rightText(
    formatMinorPdfCurrency(doc.totalMinor, doc.currency),
    MARGIN_X + CONTENT_WIDTH,
    b.y,
    { size: 11.5, bold: true, rgb: forest },
  );
  b.y -= 15;
  b.text(`Advance (${doc.advancePercent}%)`, labelX, b.y, { size: 9.5, rgb: muted });
  b.rightText(
    formatMinorPdfCurrency(doc.advanceMinor, doc.currency),
    MARGIN_X + CONTENT_WIDTH,
    b.y,
    { size: 9.5, rgb: ink },
  );
  b.y -= 13;
  b.text(`On delivery (${100 - doc.advancePercent}%)`, labelX, b.y, { size: 9.5, rgb: muted });
  b.rightText(
    formatMinorPdfCurrency(doc.balanceMinor, doc.currency),
    MARGIN_X + CONTENT_WIDTH,
    b.y,
    { size: 9.5, rgb: ink },
  );
  b.y -= 12;

  // Timeline and payment terms
  b.sectionHeading('Timeline and payment terms');
  b.ensureSpace(34);
  b.text(
    `Estimated timeline: ${doc.timelineDays ? `${doc.timelineDays} days` : 'To be agreed'}`,
    MARGIN_X,
    b.y,
    { size: 9.6, bold: true, rgb: ink },
  );
  b.y -= 14;
  b.text(
    `Payment split: ${doc.advancePercent}% advance, ${100 - doc.advancePercent}% on delivery`,
    MARGIN_X,
    b.y,
    { size: 9.6, rgb: ink },
  );
  b.y -= 14;
  b.text(
    `Valid until: ${formatPdfDate(doc.validUntil)}`,
    MARGIN_X,
    b.y,
    { size: 9.6, rgb: ink },
  );
  b.y -= 12;
  if (doc.paymentTermsNote?.trim()) {
    b.paragraph(doc.paymentTermsNote.trim(), 9.3, muted);
  }

  // Milestones
  const activeMilestones = doc.milestones.filter((m) => m.trim().length > 0);
  if (activeMilestones.length > 0) {
    b.sectionHeading('Milestones');
    for (const ms of activeMilestones) {
      b.paragraph(`- ${ms.trim()}`, 9.5, ink);
    }
  }

  // Client-facing notes only (never privateNotes)
  if (doc.clientNotes?.trim()) {
    b.sectionHeading('Notes');
    b.paragraph(doc.clientNotes.trim(), 9.5, ink);
  }

  // Footer on every page
  const totalPages = b.pages.length;
  b.pages.forEach((cmds, index) => {
    const footerLine = `${ownerHeading}  |  Page ${index + 1} of ${totalPages}`;
    cmds.push(
      '0.82 G',
      '0.5 w',
      `${MARGIN_X.toFixed(2)} 34 m ${(MARGIN_X + CONTENT_WIDTH).toFixed(2)} 34 l S`,
      '0.35 0.40 0.37 rg',
      'BT',
      '/F1 8.0 Tf',
      `1 0 0 1 ${MARGIN_X.toFixed(2)} 22 Tm`,
      `(${escapePdfString(footerLine)}) Tj`,
      'ET',
    );
  });

  // Assemble PDF objects and exact byte xref table.
  const objects: string[] = [];
  const pushObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = pushObj(''); // placeholder 1
  const pagesId = pushObj(''); // placeholder 2
  const fontRegularId = pushObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = pushObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];
  for (const cmds of b.pages) {
    const stream = `${cmds.join('\n')}\n`;
    const streamLen = Buffer.byteLength(stream, 'latin1');
    const contentId = pushObj(`<< /Length ${streamLen} >>\nstream\n${stream}endstream`);
    const pageId = pushObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks: string[] = ['%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(chunks[0], 'latin1');

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteOffset);
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(entry);
    byteOffset += Buffer.byteLength(entry, 'latin1');
  }

  const xrefStart = byteOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n`);
  chunks.push('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i += 1) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  return Buffer.from(chunks.join(''), 'latin1');
}

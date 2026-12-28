import QRCode from 'qrcode';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { env } from '../env';

export function qrUrl(code: string): string {
  return `${env.appUrl}/q/${code}`;
}

export async function qrPng(text: string, width = 1024): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    type: 'png', width, margin: 4, errorCorrectionLevel: 'H',
    color: { dark: '#0B0B0C', light: '#FFFFFF' },
  });
}

export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg', margin: 4, errorCorrectionLevel: 'H',
    color: { dark: '#0B0B0C', light: '#FFFFFF' },
  });
}

export async function qrDataUrl(text: string, width = 512): Promise<string> {
  return QRCode.toDataURL(text, {
    width, margin: 4, errorCorrectionLevel: 'H',
    color: { dark: '#0B0B0C', light: '#FFFFFF' },
  });
}

/** pdf-lib standard fonts are WinAnsi only: strip what they cannot encode. */
export function pdfSafe(input: string): string {
  return (input || '')
    .replace(/₹/g, 'Rs ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\n]/g, '');
}

const MM = 72 / 25.4;

export interface CardArtworkInput {
  businessName: string;
  category: string;
  code: string;
  publicUrl: string;
}

/** Print-ready A6 sheet for the business's own QR code: 105 x 148 mm, dark code on white. */
export async function cardArtworkPdf(input: CardArtworkInput): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${pdfSafe(input.businessName)} - TapGrow card artwork`);
  doc.setCreator('TapGrow');
  const page = doc.addPage([105 * MM, 148 * MM]);
  const { width, height } = page.getSize();
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.043, 0.043, 0.047);
  const champagne = rgb(0.784, 0.663, 0.416);
  const warmWhite = rgb(0.98, 0.969, 0.949);

  page.drawRectangle({ x: 0, y: 0, width, height, color: ink });
  page.drawRectangle({
    x: 6 * MM, y: 6 * MM, width: width - 12 * MM, height: height - 12 * MM,
    borderColor: champagne, borderWidth: 0.7,
  });

  page.drawText('TAPGROW', { x: 14 * MM, y: height - 22 * MM, size: 13, font: sansBold, color: champagne });
  page.drawText('SCAN. CONNECT. GROW.', { x: 14 * MM, y: height - 27 * MM, size: 5.5, font: sans, color: rgb(0.6, 0.57, 0.51) });

  const qrPngBytes = await qrPng(input.publicUrl, 1200);
  const qrImage = await doc.embedPng(qrPngBytes);
  const qrSize = 58 * MM;
  const qrX = (width - qrSize) / 2;
  const qrY = height - 96 * MM;
  page.drawRectangle({ x: qrX - 3 * MM, y: qrY - 3 * MM, width: qrSize + 6 * MM, height: qrSize + 6 * MM, color: warmWhite });
  page.drawImage(qrImage, { x: qrX, y: qrY, width: qrSize, height: qrSize });

  const name = pdfSafe(input.businessName).slice(0, 34);
  const nameWidth = serifBold.widthOfTextAtSize(name, 15);
  page.drawText(name, { x: (width - nameWidth) / 2, y: 34 * MM, size: 15, font: serifBold, color: warmWhite });

  const category = pdfSafe(input.category.toUpperCase());
  const catWidth = sans.widthOfTextAtSize(category, 6);
  page.drawText(category, { x: (width - catWidth) / 2, y: 29 * MM, size: 6, font: sans, color: champagne });

  const line = 'Scan to see our page, reviews and contact';
  const lineWidth = sans.widthOfTextAtSize(line, 6.5);
  page.drawText(line, { x: (width - lineWidth) / 2, y: 22 * MM, size: 6.5, font: sans, color: rgb(0.72, 0.69, 0.64) });

  const url = pdfSafe(input.publicUrl.replace(/^https?:\/\//, ''));
  const urlWidth = sans.widthOfTextAtSize(url, 5.5);
  page.drawText(url, { x: (width - urlWidth) / 2, y: 12 * MM, size: 5.5, font: sans, color: rgb(0.55, 0.52, 0.47) });

  return Buffer.from(await doc.save());
}

export interface InvoiceInput {
  invoiceNo: string;
  issuedAt: string;
  businessName: string;
  businessAddress?: string | null;
  periodStart: string;
  periodEnd: string;
  amountPaise: number;
  reference: string;
  method: string;
  paidToUpiVpa: string;
}

export async function invoicePdf(input: InvoiceInput): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.08, 0.08, 0.09);
  const muted = rgb(0.42, 0.42, 0.44);
  const champagne = rgb(0.72, 0.58, 0.32);
  const date = (iso: string) => new Date(iso).toISOString().slice(0, 10);

  page.drawText('TAPGROW', { x: 48, y: 780, size: 20, font: bold, color: ink });
  page.drawText('Scan. Connect. Grow.', { x: 48, y: 764, size: 9, font, color: muted });
  page.drawText('Receipt', { x: 430, y: 780, size: 18, font: bold, color: ink });
  page.drawLine({ start: { x: 48, y: 748 }, end: { x: 548, y: 748 }, thickness: 1, color: champagne });

  const rows: [string, string][] = [
    ['Invoice number', input.invoiceNo],
    ['Issued', date(input.issuedAt)],
    ['Billed to', input.businessName],
    ['Address', input.businessAddress || '-'],
    ['Service', 'TapGrow Standard - QR card, digital page and dashboard'],
    ['Billing period', `${date(input.periodStart)} to ${date(input.periodEnd)}`],
    ['Payment method', input.method],
    ['Paid to (UPI ID)', input.paidToUpiVpa || 'not recorded'],
    ['Payment reference', input.reference],
  ];
  let y = 716;
  for (const [label, value] of rows) {
    page.drawText(pdfSafe(label), { x: 48, y, size: 9, font, color: muted });
    page.drawText(pdfSafe(value).slice(0, 78), { x: 180, y, size: 10, font: bold, color: ink });
    y -= 22;
  }

  y -= 10;
  page.drawRectangle({ x: 48, y: y - 40, width: 500, height: 46, color: rgb(0.976, 0.965, 0.945) });
  page.drawText('Total paid', { x: 62, y: y - 12, size: 10, font, color: muted });
  page.drawText(`Rs ${(input.amountPaise / 100).toFixed(2)}`, { x: 62, y: y - 30, size: 16, font: bold, color: ink });
  page.drawText('PAID', { x: 470, y: y - 24, size: 12, font: bold, color: rgb(0.13, 0.45, 0.28) });

  page.drawText('Receipt issued by TapGrow for a UPI payment recorded and verified on the platform.', {
    x: 48, y: 120, size: 8, font, color: muted,
  });
  page.drawText('Questions: support@tapgrow.in', { x: 48, y: 106, size: 8, font, color: muted });
  return Buffer.from(await doc.save());
}

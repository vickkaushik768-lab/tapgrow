import QRCode from 'qrcode';
import { env } from '../../env';
import type { Db } from '../../db';
import { notConfigured } from '../../lib/errors';
import { randomToken } from '../../lib/ids';
import type { PaymentIntent, PaymentProvider } from './provider';

/** NPCI UPI deep link. `tr` is our transaction reference, `tn` is the note shown in the payer app. */
export function buildUpiUri(input: {
  vpa: string;
  payeeName: string;
  amountPaise: number;
  note: string;
  txnRef: string;
  merchantCode?: string;
}): string {
  const params = new URLSearchParams({
    pa: input.vpa,
    pn: input.payeeName,
    am: (input.amountPaise / 100).toFixed(2),
    cu: 'INR',
    tn: input.note,
    tr: input.txnRef,
  });
  if (input.merchantCode) params.set('mc', input.merchantCode);
  return `upi://pay?${params.toString()}`;
}

/**
 * The receiving UPI ID, resolved per request so the owner can change it without a rebuild:
 * platform setting `upi_vpa` (editable in the admin panel) first, then the UPI_VPA environment
 * variable. Never cached in a module constant.
 */
export function resolveUpiVpa(db: Db): string {
  const setting = db.get("SELECT value FROM platform_settings WHERE key = 'upi_vpa'");
  const fromDb = (setting?.value as string | undefined)?.trim();
  if (fromDb) return fromDb;
  return (process.env.UPI_VPA || '').trim();
}

export function resolveUpiPayeeName(db: Db): string {
  const setting = db.get("SELECT value FROM platform_settings WHERE key = 'upi_payee_name'");
  const fromDb = (setting?.value as string | undefined)?.trim();
  return fromDb || (process.env.UPI_PAYEE_NAME || env.upiPayeeName || 'TapGrow').trim();
}

export function periodNote(businessCode: string, periodStart: string): string {
  const month = new Date(periodStart).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  return `TAPGROW ${businessCode} ${month.replace(' ', '-')}`;
}

export const upiProvider: PaymentProvider = {
  name: 'upi',
  implemented: true,
  async createIntent(input): Promise<PaymentIntent> {
    if (!input.payeeVpa) {
      throw notConfigured(
        'No receiving UPI ID is configured, so no payment QR can be generated. Set UPI_VPA in the environment or the upi_vpa platform setting to the Google Pay VPA that receives TapGrow payments.',
        { missing: ['UPI_VPA'] },
      );
    }
    const note = periodNote(input.businessCode, input.periodStart);
    const txnRef = `TG${randomToken(9).replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`;
    const uri = buildUpiUri({
      vpa: input.payeeVpa,
      payeeName: input.payeeName,
      amountPaise: input.amountPaise,
      note,
      txnRef,
      merchantCode: env.upiMerchantCode || undefined,
    });
    const qrDataUrl = await QRCode.toDataURL(uri, { width: 640, margin: 2, errorCorrectionLevel: 'M' });
    return {
      provider: 'upi',
      reference: txnRef,
      amountPaise: input.amountPaise,
      note,
      payload: {
        vpa: input.payeeVpa,
        payeeName: input.payeeName,
        amount: (input.amountPaise / 100).toFixed(2),
        currency: 'INR',
        note,
        txnRef,
        uri,
      },
      qrDataUrl,
    };
  },
};

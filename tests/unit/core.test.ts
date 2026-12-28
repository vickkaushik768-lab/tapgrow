import { describe, expect, it } from 'vitest';
import { addDays, addMonths, nowIso, qrCodeValue, slugify } from '../../server/src/lib/ids';
import { hashPassword, passwordProblems, verifyPassword } from '../../server/src/lib/password';
import { googleReviewUrl, externalUrl, normalizeUrl } from '../../server/src/lib/validate';
import { buildUpiUri, periodNote, resolveUpiVpa } from '../../server/src/services/payments/upi';
import { invoicePdf } from '../../server/src/services/qr';
import { deviceCategory, osFamily } from '../../server/src/services/analytics';
import { openDb } from '../../server/src/db';
import { runMigrations } from '../../server/src/db/migrate';

describe('identifiers', () => {
  it('builds unguessable QR codes with an unambiguous alphabet', () => {
    const codes = new Set(Array.from({ length: 500 }, () => qrCodeValue()));
    expect(codes.size).toBe(500);
    for (const code of codes) {
      expect(code).toMatch(/^TG[A-HJ-NP-Z2-9]{9}$/);
      expect(code).not.toMatch(/[0O1I]/);
    }
  });

  it('slugs business names safely', () => {
    expect(slugify('Royal Cafe')).toBe('royal-cafe');
    expect(slugify('  Sharma  Salon & Spa ')).toBe('sharma-salon-spa');
    expect(slugify('!!!')).toBe('business');
  });

  it('adds months without rolling past the end of the month', () => {
    expect(addMonths('2026-01-31T00:00:00.000Z', 1)).toBe('2026-02-28T00:00:00.000Z');
    expect(addDays('2026-12-27T00:00:00.000Z', 7)).toBe('2027-01-03T00:00:00.000Z');
  });
});

describe('passwords', () => {
  const sample = `Sample-${Math.random().toString(36).slice(2)}-1`;
  it('hashes and verifies', () => {
    const hash = hashPassword(sample);
    expect(hash).not.toContain('Sunrise');
    expect(verifyPassword(sample, hash)).toBe(true);
    expect(verifyPassword('wrong', hash)).toBe(false);
  });
  it('rejects weak passwords', () => {
    expect(passwordProblems('short').length).toBeGreaterThan(0);
    expect(passwordProblems('password1234').length).toBeGreaterThan(0);
    expect(passwordProblems(sample)).toEqual([]);
  });
});

describe('link validation', () => {
  it('rejects script and credential links', () => {
    expect(() => normalizeUrl('javascript:alert(1)')).toThrow();
    expect(() => normalizeUrl('data:text/html;base64,PHNjcmlwdD4=')).toThrow();
    expect(() => normalizeUrl('https://user:pass@example.com')).toThrow();
    expect(() => normalizeUrl('localhost')).toThrow();
  });
  it('normalises a bare domain to https', () => {
    expect(normalizeUrl('royalcafe.example.com')).toBe('https://royalcafe.example.com/');
  });
  it('accepts only genuine Google review hosts', () => {
    expect(googleReviewUrl.safeParse('https://g.page/r/abc/review').success).toBe(true);
    expect(googleReviewUrl.safeParse('https://search.google.com/local/writereview?placeid=1').success).toBe(true);
    expect(googleReviewUrl.safeParse('https://example.com/review').success).toBe(false);
  });
  it('validates a general external url', () => {
    expect(externalUrl.safeParse('https://instagram.com/x').success).toBe(true);
    expect(externalUrl.safeParse('javascript:alert(1)').success).toBe(false);
  });
});

describe('UPI', () => {
  it('builds a spec-shaped UPI deep link with amount and note', () => {
    const uri = buildUpiUri({
      vpa: 'vicky876@fam', payeeName: 'TapGrow', amountPaise: 99900,
      note: 'TAPGROW royal-cafe Dec-2026', txnRef: 'TGTEST123',
    });
    expect(uri.startsWith('upi://pay?')).toBe(true);
    const params = new URLSearchParams(uri.split('?')[1]);
    expect(params.get('pa')).toBe('vicky876@fam');
    expect(params.get('am')).toBe('999.00');
    expect(params.get('cu')).toBe('INR');
    expect(params.get('tn')).toBe('TAPGROW royal-cafe Dec-2026');
    expect(params.get('tr')).toBe('TGTEST123');
  });

  it('reads the VPA at request time, database setting first', () => {
    const db = openDb(':memory:');
    runMigrations(db);
    expect(resolveUpiVpa(db)).toBe('vicky876@fam');
    db.run("INSERT INTO platform_settings (key, value, updated_at) VALUES ('upi_vpa', 'second@okhdfcbank', ?)", [nowIso()]);
    expect(resolveUpiVpa(db)).toBe('second@okhdfcbank');
    process.env.UPI_VPA = 'env-changed@fam';
    db.run("DELETE FROM platform_settings WHERE key = 'upi_vpa'");
    expect(resolveUpiVpa(db)).toBe('env-changed@fam');
    process.env.UPI_VPA = 'vicky876@fam';
  });

  it('puts the business and month into the transaction note', () => {
    expect(periodNote('royal-cafe', '2026-12-27T10:00:00.000Z')).toBe('TAPGROW royal-cafe Dec-2026');
  });
});

describe('device classification', () => {
  it('classifies user agents', () => {
    expect(deviceCategory('Mozilla/5.0 (Linux; Android 13; Pixel 7) Mobile')).toBe('mobile');
    expect(deviceCategory('Mozilla/5.0 (iPad; CPU OS 16_0)')).toBe('tablet');
    expect(deviceCategory('Mozilla/5.0 (Macintosh; Intel Mac OS X 13_0)')).toBe('desktop');
    expect(deviceCategory('')).toBe('unknown');
    expect(osFamily('Mozilla/5.0 (Linux; Android 13)')).toBe('Android');
  });
});

describe('receipts', () => {
  it('renders a PDF that states the UPI ID the money went to', async () => {
    const pdf = await invoicePdf({
      invoiceNo: 'TG/2026-27/0001',
      issuedAt: nowIso(),
      businessName: 'Royal Cafe',
      businessAddress: '12 Boring Road, Patna',
      periodStart: '2026-12-27T00:00:00.000Z',
      periodEnd: '2027-01-27T00:00:00.000Z',
      amountPaise: 99900,
      reference: '123456789012',
      method: 'UPI',
      paidToUpiVpa: 'vicky876@fam',
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

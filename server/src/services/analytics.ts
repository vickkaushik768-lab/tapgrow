import { nowIso } from '../lib/ids';
import type { Db } from '../db';
import { traffic as referralTraffic, type ReferralTraffic } from './referral';

const IST_OFFSET_MIN = 330; // Asia/Kolkata

function startOfLocalDay(daysAgo = 0): string {
  const now = new Date();
  const shifted = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate() - daysAgo;
  return new Date(Date.UTC(y, m, d) - IST_OFFSET_MIN * 60_000).toISOString();
}

function localDayKey(iso: string): string {
  return new Date(new Date(iso).getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

export type RangeKey = '7d' | '30d' | '90d' | '12m';

export function rangeStart(range: RangeKey): string {
  const days = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : 365;
  return startOfLocalDay(days - 1);
}

export interface Overview {
  scans: { total: number; today: number; week: number; month: number };
  visitors: { total: number; today: number };
  clicks: { total: number; review: number };
  referrals: ReferralTraffic;
  topDestination: { label: string; kind: string; clicks: number } | null;
  recent: { type: 'scan' | 'click'; at: string; label: string; device: string }[];
  series: { date: string; scans: number; clicks: number }[];
}

/**
 * Every number here is counted from scan_events and click_events for this business.
 * No estimate, no synthetic filler. Demo businesses carry seeded rows and are labelled as samples.
 */
export function overview(db: Db, businessId: string): Overview {
  const now = nowIso();
  const todayStart = startOfLocalDay(0);
  const weekStart = startOfLocalDay(6);
  const monthStart = startOfLocalDay(29);

  const count = (table: string, from?: string) => {
    const row = from
      ? db.get(`SELECT COUNT(*) AS c FROM ${table} WHERE business_id = ? AND occurred_at >= ?`, [businessId, from])
      : db.get(`SELECT COUNT(*) AS c FROM ${table} WHERE business_id = ?`, [businessId]);
    return Number(row?.c ?? 0);
  };

  const totalScans = count('scan_events');
  const scansToday = count('scan_events', todayStart);
  const scansWeek = count('scan_events', weekStart);
  const scansMonth = count('scan_events', monthStart);
  const totalClicks = count('click_events');
  const reviewClicks = Number(
    db.get("SELECT COUNT(*) AS c FROM click_events WHERE business_id = ? AND kind = 'google_review'", [businessId])?.c ?? 0,
  );
  // Unique visitors come from a daily rotating hash, never from a stored IP address.
  const totalVisitors = Number(
    db.get('SELECT COUNT(DISTINCT visitor_hash) AS c FROM scan_events WHERE business_id = ? AND visitor_hash IS NOT NULL', [businessId])?.c ?? 0,
  );
  const visitorsToday = Number(
    db.get(
      'SELECT COUNT(DISTINCT visitor_hash) AS c FROM scan_events WHERE business_id = ? AND visitor_hash IS NOT NULL AND occurred_at >= ?',
      [businessId, todayStart],
    )?.c ?? 0,
  );

  const top = db.get(
    `SELECT d.label, d.kind, COUNT(*) AS clicks
       FROM click_events c JOIN destinations d ON d.id = c.destination_id
      WHERE c.business_id = ?
      GROUP BY c.destination_id, d.label, d.kind
      ORDER BY clicks DESC LIMIT 1`,
    [businessId],
  );

  const recentScans = db.all(
    `SELECT occurred_at, device_category FROM scan_events WHERE business_id = ? ORDER BY occurred_at DESC LIMIT 8`,
    [businessId],
  );
  const recentClicks = db.all(
    `SELECT c.occurred_at, c.device_category, c.kind, d.label FROM click_events c
       LEFT JOIN destinations d ON d.id = c.destination_id
      WHERE c.business_id = ? ORDER BY c.occurred_at DESC LIMIT 8`,
    [businessId],
  );
  const recent = [
    ...recentScans.map((r) => ({ type: 'scan' as const, at: r.occurred_at as string, label: 'QR scanned', device: r.device_category as string })),
    ...recentClicks.map((r) => ({ type: 'click' as const, at: r.occurred_at as string, label: (r.label as string) || `Clicked ${r.kind}`, device: r.device_category as string })),
  ]
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 8);

  const since = startOfLocalDay(13);
  const scanRows = db.all('SELECT occurred_at FROM scan_events WHERE business_id = ? AND occurred_at >= ?', [businessId, since]);
  const clickRows = db.all('SELECT occurred_at FROM click_events WHERE business_id = ? AND occurred_at >= ?', [businessId, since]);
  const buckets = new Map<string, { scans: number; clicks: number }>();
  for (let i = 13; i >= 0; i--) buckets.set(localDayKey(startOfLocalDay(i)), { scans: 0, clicks: 0 });
  for (const row of scanRows) {
    const key = localDayKey(row.occurred_at as string);
    const b = buckets.get(key);
    if (b) b.scans += 1;
  }
  for (const row of clickRows) {
    const key = localDayKey(row.occurred_at as string);
    const b = buckets.get(key);
    if (b) b.clicks += 1;
  }
  const series = [...buckets.entries()].map(([date, v]) => ({ date, ...v }));

  return {
    scans: { total: totalScans, today: scansToday, week: scansWeek, month: scansMonth },
    visitors: { total: totalVisitors, today: visitorsToday },
    clicks: { total: totalClicks, review: reviewClicks },
    referrals: referralTraffic(db, businessId),
    topDestination: top ? { label: top.label as string, kind: top.kind as string, clicks: Number(top.clicks) } : null,
    recent,
    series,
  };
}

export interface Analytics {
  range: RangeKey;
  totals: { scans: number; clicks: number; visitors: number; reviewClicks: number; referralScans: number };
  referrals: ReferralTraffic;
  series: { date: string; scans: number; clicks: number }[];
  devices: { device: string; count: number }[];
  destinations: { kind: string; label: string; clicks: number }[];
  hours: { hour: number; scans: number }[];
}

export function analytics(db: Db, businessId: string, range: RangeKey): Analytics {
  const from = rangeStart(range);
  const scanRows = db.all(
    'SELECT occurred_at, device_category, visitor_hash, referred_by FROM scan_events WHERE business_id = ? AND occurred_at >= ?',
    [businessId, from],
  );
  const clickRows = db.all(
    `SELECT c.occurred_at, c.device_category, c.kind, d.label FROM click_events c
       LEFT JOIN destinations d ON d.id = c.destination_id
      WHERE c.business_id = ? AND c.occurred_at >= ?`,
    [businessId, from],
  );

  const days = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : 365;
  const buckets = new Map<string, { scans: number; clicks: number }>();
  for (let i = days - 1; i >= 0; i--) buckets.set(localDayKey(startOfLocalDay(i)), { scans: 0, clicks: 0 });
  const devices = new Map<string, number>();
  const dests = new Map<string, { kind: string; label: string; clicks: number }>();
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, scans: 0 }));

  for (const row of scanRows) {
    const at = row.occurred_at as string;
    const key = localDayKey(at);
    const b = buckets.get(key);
    if (b) b.scans += 1;
    const device = (row.device_category as string) || 'unknown';
    devices.set(device, (devices.get(device) ?? 0) + 1);
    const hour = new Date(new Date(at).getTime() + IST_OFFSET_MIN * 60_000).getUTCHours();
    hours[hour].scans += 1;
  }
  for (const row of clickRows) {
    const at = row.occurred_at as string;
    const key = localDayKey(at);
    const b = buckets.get(key);
    if (b) b.clicks += 1;
    const kind = (row.kind as string) || 'unknown';
    const label = (row.label as string) || kind;
    const current = dests.get(`${kind}|${label}`) ?? { kind, label, clicks: 0 };
    current.clicks += 1;
    dests.set(`${kind}|${label}`, current);
    const device = (row.device_category as string) || 'unknown';
    devices.set(device, (devices.get(device) ?? 0) + 1);
  }

  const visitors = new Set<string>();
  let referralScans = 0;
  for (const row of scanRows) {
    if (row.visitor_hash) visitors.add(row.visitor_hash as string);
    if (row.referred_by) referralScans += 1;
  }
  const reviewClicks = clickRows.filter((c) => c.kind === 'google_review').length;
  return {
    range,
    totals: {
      scans: scanRows.length,
      clicks: clickRows.length,
      visitors: visitors.size,
      reviewClicks,
      referralScans,
    },
    referrals: referralTraffic(db, businessId),
    series: [...buckets.entries()].map(([date, v]) => ({ date, ...v })),
    devices: [...devices.entries()].map(([device, count]) => ({ device, count })).sort((a, b) => b.count - a.count),
    destinations: [...dests.values()].sort((a, b) => b.clicks - a.clicks),
    hours,
  };
}

export function deviceCategory(userAgent: string): 'mobile' | 'tablet' | 'desktop' | 'unknown' {
  const ua = (userAgent || '').toLowerCase();
  if (!ua) return 'unknown';
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|windows phone/.test(ua)) return 'mobile';
  return 'desktop';
}

export function osFamily(userAgent: string): string {
  const ua = (userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'Android';
  if (/iphone|ipad|ipod|ios/.test(ua)) return 'iOS';
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('mac os')) return 'macOS';
  if (ua.includes('linux')) return 'Linux';
  return 'Other';
}

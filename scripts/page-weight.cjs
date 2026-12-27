// Baseline numbers for the public page before any redesign work.
// Throttled to a cheap-Android-on-3G profile so the budget is set against a real phone, not a laptop.
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8787';
const MODE = process.env.MODE || 'throttled'; // 'throttled' = cheap Android on 3G, 'desktop' = unthrottled
const SLUG = process.env.SLUG || 'chai-junction';

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: MODE === 'desktop' ? { width: 1280, height: 900 } : { width: 390, height: 844 },
    deviceScaleFactor: MODE === 'desktop' ? 1 : 2,
  });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);

  // ~400 kbps, 400 ms round trip: a small Indian city on a cheap handset, not a laptop on wifi.
  await client.send('Network.enable');
  if (MODE === 'throttled') {
    await client.send('Network.emulateNetworkConditions', {
      offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8,
    });
    await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }

  const requests = [];
  page.on('response', async (res) => {
    const headers = res.headers();
    requests.push({
      url: res.url().replace(BASE, ''),
      type: res.request().resourceType(),
      status: res.status(),
      bytes: Number(headers['content-length'] || 0),
    });
  });

  await page.addInitScript(() => {
    window.__marks = {};
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') window.__marks.fcp = Math.round(entry.startTime);
      }
    }).observe({ type: 'paint', buffered: true });
  });

  const started = Date.now();
  await page.goto(`${BASE}/b/${SLUG}`, { waitUntil: 'load' });
  const load = Date.now() - started;
  await page.waitForTimeout(1500);
  const marks = await page.evaluate(() => window.__marks);

  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return {
      ttfb: Math.round(n.responseStart),
      domContentLoaded: Math.round(n.domContentLoadedEventEnd),
      load: Math.round(n.loadEventEnd),
      transferSize: n.transferSize,
    };
  });
  const doc = await page.evaluate(() => document.documentElement.outerHTML.length);

  const byType = requests.reduce((acc, r) => {
    acc[r.type] = acc[r.type] || { count: 0, bytes: 0 };
    acc[r.type].count += 1;
    acc[r.type].bytes += r.bytes;
    return acc;
  }, {});
  const totalBytes = requests.reduce((sum, r) => sum + r.bytes, 0);

  console.log(JSON.stringify({
    mode: MODE,
    slug: SLUG,
    fcp_ms: marks.fcp ?? null,
    ttfb_ms: nav.ttfb,
    dom_content_loaded_ms: nav.domContentLoaded,
    load_ms: nav.load,
    wall_load_ms: load,
    rendered_html_bytes: doc,
    requests: requests.length,
    transfer_bytes_total: totalBytes,
    by_type: byType,
    largest: requests.sort((a, b) => b.bytes - a.bytes).slice(0, 8),
  }, null, 2));

  await browser.close();
})().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});

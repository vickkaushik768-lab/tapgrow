import { addDays, nowIso, qrCodeValue, randomPassword, slugify, uuid } from '../lib/ids';
import { hashPassword, verifyPassword } from '../lib/password';
import type { Db } from './index';

const id = () => uuid();

/** Demo data is flagged is_demo = 1 and only shown on the public sample page. */
export function seedDemo(db: Db, opts: { adminEmail?: string; adminPassword?: string } = {}) {
  const t = nowIso();
  // Never a literal default password in the source tree. The operator's own ADMIN_PASSWORD wins;
  // failing that a random one is generated and printed once to this process's log so a fresh local
  // install can still sign in.
  const suppliedAdminPassword = opts.adminPassword || process.env.ADMIN_PASSWORD || '';
  const adminPassword = suppliedAdminPassword || randomPassword();
  const existing = db.get("SELECT id FROM profiles WHERE role = 'admin' LIMIT 1");
  let adminId = existing?.id as string | undefined;
  if (!adminId) {
    adminId = id();
    db.run(
      `INSERT INTO profiles (id, email, password_hash, full_name, role, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'admin', 1, ?, ?)`,
      [adminId, opts.adminEmail || 'admin@tapgrow.local', hashPassword(adminPassword), 'TapGrow Admin', t, t],
    );
  }

  if (!existing && !suppliedAdminPassword) {
    console.log(`[seed] no ADMIN_PASSWORD was set: the admin account was created with the generated password below. Set ADMIN_PASSWORD to choose your own.\n[seed] admin password: ${adminPassword}`);
  }

  // The operator's ADMIN_PASSWORD is the source of truth, not the hash frozen at the first boot.
  // Without this, rotating the password in the host's dashboard never took effect, and the saved
  // credential for the admin was rejected with "Email or password is incorrect" forever.
  if (existing && suppliedAdminPassword) {
    const current = db.get('SELECT password_hash FROM profiles WHERE id = ?', [adminId]);
    if (!verifyPassword(suppliedAdminPassword, current?.password_hash as string | undefined)) {
      db.run('UPDATE profiles SET password_hash = ?, updated_at = ? WHERE id = ?', [
        hashPassword(suppliedAdminPassword),
        t,
        adminId,
      ]);
      console.log('[seed] ADMIN_PASSWORD no longer matched the stored admin hash: the admin password now matches the configured value');
    }
  }

  const demoBusinesses = [
    {
      name: 'Royal Cafe', category: 'cafe',
      description: 'A slow-brew coffee room in the heart of Patna. Single-origin beans, a quiet courtyard, and breakfast served until noon.',
      address: '12 Boring Road, Patna, Bihar 800001', phone: '+919876500001',
      // No review link, website or Instagram on the sample business: a demo button that leads to a
      // placeholder account is the first thing a prospective owner taps, and it fails.
      instagram: null as string | null, google: null as string | null,
      website: null as string | null, headline: 'Coffee worth slowing down for.',
    },
    {
      name: 'Sharma Salon', category: 'salon',
      description: 'Unisex salon for cuts, colour and bridal styling. Walk in or book on WhatsApp.',
      address: '5 Fraser Road, Patna, Bihar 800001', phone: '+919876500002',
      instagram: null as string | null, google: null as string | null,
      website: null, headline: 'Look sharp. Feel settled.',
    },
    {
      name: 'City Dental Clinic', category: 'clinic',
      description: 'Family dentistry, same-day appointments, digital X-rays on site.',
      address: '88 Exhibition Road, Patna, Bihar 800001', phone: '+919876500003',
      instagram: null, google: null as string | null,
      website: null, headline: 'Dental care without the waiting room.',
    },
  ];

  for (const demo of demoBusinesses) {
    const slug = slugify(demo.name);
    if (db.get('SELECT id FROM businesses WHERE slug = ?', [slug])) continue;
    const bId = id();
    db.run(
      `INSERT INTO businesses (id, owner_id, name, slug, category, description, address, phone, instagram_url,
        google_review_url, website_url, status, published, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, 1, ?, ?)`,
      [bId, adminId, demo.name, slug, demo.category, demo.description, demo.address, demo.phone,
        demo.instagram, demo.google, demo.website, t, t],
    );
    db.run(
      `INSERT INTO landing_pages (id, business_id, slug, headline, subheadline, theme, published, published_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'champagne', 1, ?, ?, ?)`,
      [id(), bId, slug, demo.headline, demo.description.split('.')[0] + '.', t, t, t],
    );
    db.run('INSERT INTO qr_codes (id, business_id, code, status, created_at) VALUES (?, ?, ?, ?, ?)', [
      id(), bId, qrCodeValue(), 'active', t,
    ]);
    // No WhatsApp destination on the sample business. The demo phone number is made up, so the
    // button opened a chat with whoever really owns that number: the same defect as the dead review
    // and Instagram links, and worse, because it reaches a stranger.
    const dests = [
      demo.google ? { kind: 'google_review', label: 'Leave a Google review', url: demo.google } : null,
      demo.website ? { kind: 'website', label: 'Website', url: demo.website } : null,
    ].filter(Boolean) as { kind: string; label: string; url: string }[];
    dests.forEach((d, i) =>
      db.run(
        `INSERT INTO destinations (id, business_id, kind, label, url, position, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id(), bId, d.kind, d.label, d.url, i, t, t],
      ),
    );
    const devices = ['mobile', 'mobile', 'mobile', 'tablet', 'desktop'];
    for (let d = 0; d < 14; d++) {
      const day = addDays(t, -d);
      const count = 6 + ((d * 7) % 11);
      for (let i = 0; i < count; i++) {
        db.run(
          `INSERT INTO scan_events (id, business_id, qr_code_id, occurred_at, device_category, os_family, country_code, source)
           VALUES (?, ?, (SELECT id FROM qr_codes WHERE business_id = ?), ?, ?, ?, 'IN', 'qr')`,
          [id(), bId, bId, new Date(new Date(day).getTime() - i * 600_000).toISOString(), devices[i % devices.length], 'Android'],
        );
      }
    }
    db.run(
      `INSERT INTO subscriptions (id, business_id, plan_id, status, trial_started_at, trial_ends_at, current_period_start, current_period_end, created_at, updated_at)
       VALUES (?, ?, 'plan_tapgrow_standard', 'active', ?, ?, ?, ?, ?, ?)`,
      [id(), bId, addDays(t, -30), addDays(t, -23), addDays(t, -1), addDays(t, 29), t, t],
    );
  }

  // Repair pass: every demo business must have its owner membership. The dashboard lists
  // businesses through memberships, and databases seeded before this fix had none.
  const demoRows = db.all('SELECT id, owner_id FROM businesses WHERE is_demo = 1');
  for (const row of demoRows) {
    const has = db.get('SELECT id FROM memberships WHERE business_id = ? AND profile_id = ?', [row.id, row.owner_id]);
    if (!has) {
      db.run("INSERT INTO memberships (id, business_id, profile_id, role, created_at) VALUES (?, ?, ?, 'owner', ?)", [
        id(), row.id, row.owner_id, t,
      ]);
    }
  }

  if (!db.get('SELECT id FROM suppliers LIMIT 1')) {
    db.run('INSERT INTO suppliers (id, name, contact_email, contact_phone, address, active, created_at) VALUES (?,?,?,?,?,1,?)', [
      id(), 'Patna Print Works', 'orders@patnaprintworks.example', '+919876500099', 'Kankarbagh Industrial Area, Patna 800020', t,
    ]);
  }
  db.run('INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING', [
    'support_email', 'support@tapgrow.in', t,
  ]);
  return { adminId };
}

-- Row Level Security policies for the Postgres target.
--
-- STATUS: NOT APPLIED, AND NOT PROTECTING ANYTHING TODAY. The live service runs SQLite, and the
-- app connects as the database owner, which bypasses RLS even on Postgres. These policies become
-- real protection only after (a) the app runs on Postgres, and (b) it connects as a non-owner role
-- with RLS enforced. Until then, isolation is enforced in server-side code (requireBusiness +
-- requireAdmin) and covered by tests in tests/api/journey.test.ts.
--
-- The policies assume a request-scoped setting: the app would run
--   SET LOCAL app.current_profile = '<profile id>';
-- inside a transaction for each request, and the policies read it back with current_setting().

CREATE OR REPLACE FUNCTION current_profile_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_profile', true), '')::uuid
$$;

ALTER TABLE businesses      ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships     ENABLE ROW LEVEL SECURITY;
ALTER TABLE landing_pages   ENABLE ROW LEVEL SECURITY;
ALTER TABLE destinations    ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_codes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE scan_events     ENABLE ROW LEVEL SECURITY;
ALTER TABLE click_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback        ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_codes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals       ENABLE ROW LEVEL SECURITY;
ALTER TABLE reward_credits  ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_orders     ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_ticket_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles        ENABLE ROW LEVEL SECURITY;

CREATE POLICY businesses_owner ON businesses
  USING (owner_id = current_profile_id()
         OR EXISTS (SELECT 1 FROM memberships m WHERE m.business_id = id AND m.profile_id = current_profile_id()));

CREATE POLICY memberships_self ON memberships
  USING (profile_id = current_profile_id()
         OR business_id IN (SELECT business_id FROM memberships WHERE profile_id = current_profile_id()));

CREATE POLICY profiles_self ON profiles
  USING (id = current_profile_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['landing_pages','destinations','qr_codes','scan_events','click_events',
                           'feedback','referral_codes','referrals','reward_credits','subscriptions',
                           'payments','payment_intents','card_orders','support_tickets']
  LOOP
    EXECUTE format($f$
      CREATE POLICY %1$s_member ON %1$s
        USING (business_id IN (SELECT business_id FROM memberships WHERE profile_id = current_profile_id()))
    $f$, t);
  END LOOP;
END $$;

CREATE POLICY feedback_replies_member ON feedback_replies
  USING (feedback_id IN (
    SELECT f.id FROM feedback f
     WHERE f.business_id IN (SELECT business_id FROM memberships WHERE profile_id = current_profile_id())
  ));

CREATE POLICY support_ticket_replies_member ON support_ticket_replies
  USING (ticket_id IN (
    SELECT t.id FROM support_tickets t
     WHERE t.business_id IN (SELECT business_id FROM memberships WHERE profile_id = current_profile_id())
  ));

-- Public reads and the public feedback/referral-visit inserts run on the server with the service
-- role, which is exempt from these policies. That is deliberate: no anonymous client talks to Postgres.

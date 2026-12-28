import React from 'react';
import { Alert } from '../../components/ui';

function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="container-page max-w-3xl py-16 sm:py-24">
      <p className="eyebrow">Legal</p>
      <h1 className="display-2 mt-4">{title}</h1>
      <p className="mt-3 text-sm text-muted">Last updated {updated}</p>
      <div className="mt-8">
        <Alert tone="warn" title="Draft, not legal advice">
          This page is a working draft written by the product team. It has not been reviewed by a lawyer and is not legal advice. TapGrow must have it reviewed and finalised by a qualified Indian lawyer before customers rely on it.
        </Alert>
      </div>
      <div className="mt-10 space-y-8 text-[0.95rem] leading-relaxed text-ink/80">{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-2xl text-ink">{title}</h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy Policy" updated="27 December 2026">
      <Section title="What we collect">
        <p>Business account details: your name, email address, a hashed password, and the business information you enter (name, category, logo, description, address, phone and destination links).</p>
        <p>Activity: when somebody scans a business QR code we record the time, the business, the device category (mobile, tablet or desktop) and the operating system family. We do not store the visitor's name, phone number, precise location or raw IP address.</p>
        <p>Payments: the UPI reference you submit, the amount, the billing period, and the UPI ID the money was paid to. We do not receive or store your bank credentials, card numbers or UPI PIN.</p>
      </Section>
      <Section title="Why we collect it">
        <p>To run your account, publish your page, show you your own scan and click counts, record and verify subscription payments, and answer support requests.</p>
      </Section>
      <Section title="What we do not do">
        <p>We do not sell personal data. We do not show one business another business's data. We do not use scanning visitors for advertising, and we do not try to identify individual customers who scan a code.</p>
      </Section>
      <Section title="Who can see your data">
        <p>You and the people you add to your business. TapGrow administrators can see business and subscription records to run the service and verify payments, and their actions are written to an audit log.</p>
      </Section>
      <Section title="Retention and deletion">
        <p>Business data is kept while the account is active. You can ask for your data to be exported or deleted by contacting support; financial records are kept for the period Indian tax law requires.</p>
      </Section>
      <Section title="Contact">
        <p>Privacy questions: support@tapgrow.in.</p>
      </Section>
    </LegalPage>
  );
}

export function Terms() {
  return (
    <LegalPage title="Terms and Conditions" updated="27 December 2026">
      <Section title="The service">
        <p>TapGrow provides one QR code, one public landing page and one private dashboard per business, for ₹999 per month per business after a seven-day free trial. The QR code is yours to print: a PNG, an SVG and a print-ready PDF are in your dashboard.</p>
      </Section>
      <Section title="One subscription per business">
        <p>Each business needs its own subscription. A subscription for one business does not unlock another, even when the same person manages both.</p>
      </Section>
      <Section title="Your responsibilities">
        <p>You are responsible for the accuracy of the information you publish, for having the right to use your logo and links, and for complying with Google's review policies. You must not offer incentives for reviews, filter customers by expected rating, or ask staff to write reviews.</p>
      </Section>
      <Section title="Payments">
        <p>Payments are made by UPI to the account shown in your dashboard. A paid month begins only after the payment reference is verified. TapGrow never charges you automatically and never moves money out of your account.</p>
      </Section>
      <Section title="Availability and changes">
        <p>We aim to keep the service available but do not guarantee uninterrupted access. We may change features; we will not remove a working feature without telling you.</p>
      </Section>
      <Section title="Suspension">
        <p>We may suspend a business that publishes unlawful content, impersonates another business, or abuses the platform. Where possible we tell you why and how to fix it.</p>
      </Section>
      <Section title="Governing law">
        <p>These terms are intended to be governed by the laws of India, with courts in Bihar having jurisdiction. This clause needs confirmation by a lawyer.</p>
      </Section>
    </LegalPage>
  );
}

export function Refund() {
  return (
    <LegalPage title="Refund and Cancellation Policy" updated="27 December 2026">
      <Section title="Free trial">
        <p>Every business gets seven days free. No payment details are taken for the trial, so nothing is charged when it ends.</p>
      </Section>
      <Section title="Cancelling">
        <p>You can cancel from the Subscription page at any time. Your public page and QR keep working wherever possible, and your data is kept. Premium dashboard features lock when the paid period ends.</p>
      </Section>
      <Section title="Refunds">
        <p>Monthly subscription payments are not refunded for a period already started. If a payment was made twice for the same month, or sent to a UPI ID that is not TapGrow's, contact support with the reference and we will correct or refund it.</p>
      </Section>
      <Section title="Nothing is posted to you">
        <p>TapGrow does not print or ship anything. Your QR code is in your dashboard as a PNG, an SVG and a print-ready PDF, and you print it yourself wherever you want it: the counter, the till, the door or the menu. There is no card to order, deliver, replace or lose in transit.</p>
      </Section>
      <Section title="How to ask">
        <p>Raise a ticket from Help &amp; Support in your dashboard, or email support@tapgrow.in with your business name and payment reference.</p>
      </Section>
    </LegalPage>
  );
}

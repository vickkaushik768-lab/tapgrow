import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Field, Input, SectionHeading, Textarea } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { formatPaise } from '../../lib/api';

function PageShell({ children }: { children: React.ReactNode }) {
  return <div className="container-page py-16 sm:py-24">{children}</div>;
}

export function HowItWorks() {
  const steps = [
    { title: 'Register and describe your business', body: 'Sign up with an email address, then tell TapGrow your business name and category. Upload a logo if you have one. No technical knowledge needed.' },
    { title: 'Add the destinations that matter', body: 'Google review link, Instagram, WhatsApp number, website, Facebook, YouTube and a menu or catalogue link. Every link is validated before it can go live.' },
    { title: 'Generate one permanent QR', body: 'The system creates a random, unguessable identifier and a page of your own. Download the QR as PNG, SVG or a print-ready PDF.' },
    { title: 'Start the 7-day trial', body: 'Every feature unlocks for seven days. Each business gets its own trial, and its own subscription after that.' },
    { title: 'Print your QR', body: 'Download the code as a PNG, an SVG or a print-ready PDF and put it where customers already look. Nothing is shipped, so there is nothing to wait for.' },
    { title: 'Renew by UPI each month', body: '₹999 per business per month. Pay to the UPI ID shown in your dashboard, submit the reference, and your receipt appears once it is verified.' },
  ];
  return (
    <PageShell>
      <SectionHeading eyebrow="How it works" title="From a blank profile to a code on your counter." subtitle="TapGrow is one product with one price. Here is the whole path, with nothing hidden between the steps." />
      <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <Card key={s.title} className="p-6">
            <p className="font-display text-3xl text-champagne">{String(i + 1).padStart(2, '0')}</p>
            <h3 className="mt-4 font-display text-xl">{s.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
          </Card>
        ))}
      </div>
      <div className="mt-14 rounded-2xl border border-hairline bg-white p-6 sm:p-8">
        <h3 className="font-display text-2xl">What the QR actually contains</h3>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">
          The QR encodes one short TapGrow address such as <span className="font-mono text-ink">tapgrow.in/q/TG8XK29P</span>. It never contains your database id, your phone number or a link straight to Instagram. When somebody scans it, TapGrow records a scan, finds your business, and opens your page. That is why a printed code never has to be replaced when a link changes.
        </p>
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link to="/register"><Button>Start 7-Day Free Trial</Button></Link>
        <Link to="/demo"><Button variant="secondary">See the live demo</Button></Link>
      </div>
    </PageShell>
  );
}

export function Features() {
  const groups = [
    { title: 'For your customers', items: ['One page with every way to reach you', 'One tap to Google reviews, Instagram, WhatsApp and your site', 'Loads fast on a phone and a weak connection', 'No app, no login, no form to fill in', 'A discount ticket that works once and expires, so the offer is real'] },
    { title: 'For you', items: ['A private dashboard for every business', 'Download the QR as PNG, SVG or print-ready PDF, to print yourself', 'Edit a destination without changing the QR', 'Scans and clicks counted per day and per device', 'The name and number of everyone who takes the ticket, with a separate consent tick for WhatsApp and SMS', 'Your list split by what each person allowed: WhatsApp, SMS, both or neither', 'Festival, birthday and win-back messages written for you, to send from your own WhatsApp'] },
    { title: 'For your records', items: ['One receipt per verified payment, with the UPI ID it was paid to', 'Billing history that never changes when the UPI ID changes', 'Every consent kept with the exact wording the customer agreed to', 'Support tickets kept with your business'] },
    { title: 'What TapGrow refuses to do', items: ['No preselected five-star reviews', 'No filtered or incentivised reviewers', 'No invented analytics', 'No marking a payment paid from the browser'] },
  ];
  return (
    <PageShell>
      <SectionHeading eyebrow="Features" title="Everything included, nothing metered." subtitle="One plan, so there is no feature list to compare. Every business gets all of it." />
      <div className="mt-12 grid gap-6 sm:grid-cols-2">
        {groups.map((g) => (
          <Card key={g.title} className="p-6">
            <h3 className="font-display text-xl">{g.title}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink/75">
              {g.items.map((i) => <li key={i} className="flex gap-2.5"><span className="text-champagne">—</span>{i}</li>)}
            </ul>
          </Card>
        ))}
      </div>
    </PageShell>
  );
}

export function Pricing() {
  const { data } = useApiData<{ plan: { amountPaise: number; trialDays: number } }>('/api/public/site');
  const price = data ? formatPaise(data.plan.amountPaise) : '₹999';
  return (
    <PageShell>
      <SectionHeading eyebrow="Pricing" title="One plan. One price." subtitle="No Basic, Premium or Pro. No product catalogue. Every business pays the same monthly amount and gets the same thing." />
      <div className="mx-auto mt-12 max-w-lg rounded-3xl border border-hairline bg-white p-8 shadow-card">
        <p className="eyebrow">TapGrow Standard</p>
        <p className="mt-4 font-display text-6xl leading-none">{price}<span className="font-sans text-base text-muted"> /month</span></p>
        <p className="mt-3 text-sm text-muted">Per business. First 7 days free.</p>
        <ul className="mt-6 space-y-2.5 text-sm text-ink/75">
          {['One permanent QR code per business', 'Your own landing page', 'Private dashboard and real analytics', 'Your QR as a PNG, SVG and print-ready PDF, to print yourself', 'Google review, Instagram, WhatsApp, website, menu links', 'A discount ticket for every customer who leaves a number: one use, and it expires', 'Their name and number, kept in your dashboard with the consent they gave', 'Your customer list split by what each person allowed: WhatsApp, SMS, both or neither', 'Festival, birthday and win-back messages written for you, to send from your own WhatsApp', 'Receipt for every verified payment'].map((i) => (
            <li key={i} className="flex gap-2.5"><span className="text-champagne">✓</span>{i}</li>
          ))}
        </ul>
        <Link to="/register" className="mt-7 block"><Button size="lg" className="w-full">Start 7-Day Free Trial</Button></Link>
        <div className="mt-6 rounded-xl bg-sand/60 p-4 text-xs leading-relaxed text-ink/70">
          Payments are collected by UPI to the TapGrow account shown in your dashboard. Each month's payment is recorded with the UPI reference you submit and the UPI ID it was paid to, then verified before your subscription is extended. TapGrow never moves money out of your account and never charges you automatically.
        </div>
      </div>
      <div className="mx-auto mt-10 max-w-2xl space-y-3 text-sm text-muted">
        {[
          ['Can I cancel?', 'Yes. Cancel from the Subscription page. Your data and public page stay; the dashboard locks when the paid period ends.'],
          ['Do I need to print anything for the trial?', 'No. The trial starts from the dashboard with no payment details, and the code is ready to print whenever you want it.'],
          ['What happens after seven days?', 'Premium dashboard features lock until a payment is verified. Your public page and QR keep working wherever possible, and nothing is deleted.'],
        ].map(([q, a]) => (
          <div key={q} className="rounded-xl border border-hairline bg-white p-5">
            <p className="font-medium text-ink">{q}</p>
            <p className="mt-1.5 leading-relaxed">{a}</p>
          </div>
        ))}
      </div>
    </PageShell>
  );
}

export function Contact() {
  const { data } = useApiData<{ supportEmail: string }>('/api/public/site');
  const [form, setForm] = useState({ name: '', email: '', message: '' });
  const mailto = `mailto:${data?.supportEmail || 'support@tapgrow.in'}?subject=${encodeURIComponent(`TapGrow enquiry from ${form.name || 'a business'}`)}&body=${encodeURIComponent(`${form.message}\n\nFrom: ${form.name} <${form.email}>`)}`;
  return (
    <PageShell>
      <div className="grid gap-10 lg:grid-cols-2">
        <div>
          <SectionHeading eyebrow="Contact" title="Talk to a person." subtitle="Questions about your page, a payment, or whether TapGrow suits your business. We answer in English and Hindi." />
          <div className="mt-8 space-y-4 text-sm">
            <p className="text-ink/70">Email: <a className="link-quiet" href={`mailto:${data?.supportEmail || 'support@tapgrow.in'}`}>{data?.supportEmail || 'support@tapgrow.in'}</a></p>
            <p className="text-ink/70">Already a customer? Raise a ticket from <Link to="/app/help" className="link-quiet">Help &amp; Support</Link> so it stays attached to your business.</p>
            <Alert tone="info">This form opens your own email app with the message filled in. Nothing is sent until you press send there.</Alert>
          </div>
        </div>
        <Card className="p-6">
          <div className="space-y-4">
            <Field label="Your name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" /></Field>
            <Field label="Your email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@business.com" /></Field>
            <Field label="Message"><Textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="What would you like to know?" /></Field>
            <a href={mailto} className="block"><Button className="w-full">Open in email app</Button></a>
          </div>
        </Card>
      </div>
    </PageShell>
  );
}

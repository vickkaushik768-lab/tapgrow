import React from 'react';
import { Link } from 'react-router-dom';
import { Button, SectionHeading } from '../../components/ui';

const steps = [
  { n: '01', title: 'Create your profile', body: 'Name, category, logo, and the links your customers actually want: reviews, Instagram, WhatsApp, website, menu.' },
  { n: '02', title: 'Generate your QR', body: 'One permanent code, one page of your own. Edit a link any time; the code you printed never has to be replaced.' },
  { n: '03', title: 'Put your QR where they look', body: 'Download the code and put it where customers already stop: the counter, the till, the door, the menu. They scan it with the camera they already have.' },
  { n: '04', title: 'Watch what works', body: 'Scans and button taps counted per day, per device, per destination. No invented numbers.' },
];

const features = [
  { title: 'One permanent QR', body: 'Your code points at TapGrow, not at Instagram. Change any destination and the printed code keeps working.' },
  { title: 'A page of your own', body: 'Category-aware layouts for cafes, salons, clinics, gyms and shops. Your logo, your colours, your links.' },
  { title: 'Google reviews, done properly', body: 'The button opens the real review flow. No five-star preselection, no filtered customers, no fake text.' },
  { title: 'Honest analytics', body: 'Every scan and tap comes from a recorded event. If nothing happened, the dashboard shows nothing.' },
  { title: 'WhatsApp in one tap', body: 'Customers land on your chat with one tap instead of hunting for your number.' },
  { title: 'Your QR, print-ready', body: 'Download your code as a PNG, an SVG or a print-ready PDF and put it wherever your customers look. Nothing to order, nothing to wait for.' },
];

export default function Home() {
  return (
    <div>
      <section className="relative overflow-hidden noise">
        <div className="container-page grid items-center gap-14 py-16 sm:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:py-28">
          <div className="animate-rise">
            <p className="eyebrow">For Indian businesses · ₹999 a month</p>
            <h1 className="display-1 mt-5 text-balance">Turn Every Scan Into a Customer Connection.</h1>
            <p className="mt-6 max-w-xl text-[1.05rem] leading-relaxed text-muted">
              One QR code for your business. Customers scan it and land on a single page with your reviews, social media, website and contact details.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/register"><Button size="lg" className="w-full sm:w-auto">Start 7-Day Free Trial</Button></Link>
              <Link to="/demo"><Button size="lg" variant="secondary" className="w-full sm:w-auto">See Live Demo</Button></Link>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted">
              <span className="flex items-center gap-2"><span className="h-1 w-1 rounded-full bg-champagne" /> Seven days free</span>
              <span className="flex items-center gap-2"><span className="h-1 w-1 rounded-full bg-champagne" /> ₹999/month after</span>
              <span className="flex items-center gap-2"><span className="h-1 w-1 rounded-full bg-champagne" /> Print your QR yourself</span>
              <span className="flex items-center gap-2"><span className="h-1 w-1 rounded-full bg-champagne" /> Cancel any time</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[360px] animate-rise" style={{ animationDelay: '120ms' }}>
            <div className="absolute -inset-6 rounded-[2rem] bg-champagne/10 blur-2xl" />
            <div className="relative rounded-[1.6rem] bg-ink p-6 shadow-lift ring-1 ring-champagne/30">
              <div className="flex items-center justify-between">
                <p className="text-[0.6rem] uppercase tracking-brand text-champagne">TapGrow</p>
                <p className="text-[0.55rem] uppercase tracking-[0.2em] text-cream/35">Your QR, printed</p>
              </div>
              <div className="mt-6 rounded-xl bg-cream p-4">
                <img src="/api/public/demo/qr.png" alt="Sample TapGrow QR code" className="mx-auto h-44 w-44" />
              </div>
              <div className="mt-5 text-center">
                <p className="font-display text-2xl text-cream">Royal Cafe</p>
                <p className="mt-1 text-[0.6rem] uppercase tracking-[0.2em] text-champagne/80">Cafe · Patna</p>
                <p className="mt-3 text-xs text-cream/50">Scan to see our page, reviews and contact</p>
              </div>
            </div>
            <p className="mt-4 text-center text-[0.7rem] text-muted">This is the QR you print and put on your counter. It really scans: try it with your phone.</p>
          </div>
        </div>
      </section>

      <section className="border-y border-hairline bg-white">
        <div className="container-page grid gap-6 py-8 text-center sm:grid-cols-2 lg:grid-cols-4">
          {['One QR per business', 'One landing page per business', 'One private dashboard', 'One ₹999/month subscription'].map((item) => (
            <p key={item} className="text-[0.82rem] font-medium tracking-wide text-ink/70">{item}</p>
          ))}
        </div>
      </section>

      <section className="container-page py-20 sm:py-24">
        <SectionHeading eyebrow="How it works" title="Four steps, then it works quietly in the background." subtitle="No app for your customers to install, no new habit to teach them. They scan what is already on your counter." />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <div key={s.n} className="rounded-2xl border border-hairline bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
              <p className="font-display text-3xl text-champagne">{s.n}</p>
              <h3 className="mt-4 font-display text-xl">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-ink py-20 text-cream sm:py-24">
        <div className="container-page">
          <div className="max-w-2xl">
            <p className="eyebrow text-champagne/70">What you get</p>
            <h2 className="display-2 mt-4 text-cream">Built for a shop counter, not a demo day.</h2>
            <p className="mt-4 text-cream/60">Every business on TapGrow gets its own QR, its own page, its own dashboard, its own customer list and its own subscription. Never shared, never pooled.</p>
          </div>
          <div className="mt-12 grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="bg-ink p-6">
                <h3 className="font-display text-xl text-cream">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-cream/55">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container-page py-20 sm:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <SectionHeading eyebrow="See it working" title="This is what your customer sees." subtitle="A real, live sample page. Scan the code, tap a button, and watch the dashboard count it." />
            <ul className="mt-8 space-y-3 text-sm text-ink/70">
              {['Your logo, name and category at the top', 'One tap to Google reviews, Instagram, WhatsApp and your site', 'Opens fast on a phone, on a slow connection', 'Every tap counted for you, privately'].map((line) => (
                <li key={line} className="flex gap-3"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-champagne" />{line}</li>
              ))}
            </ul>
            <div className="mt-8 flex gap-3">
              <Link to="/demo"><Button>Open the live demo</Button></Link>
              <Link to="/register"><Button variant="secondary">Start free trial</Button></Link>
            </div>
          </div>
          <div className="mx-auto w-full max-w-[340px]">
            <div className="rounded-[2rem] border border-hairline bg-white p-3 shadow-lift">
              <div className="overflow-hidden rounded-[1.6rem]">
                <div className="bg-ink px-6 pb-8 pt-10 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-champagne/30 bg-ink font-display text-2xl text-champagne">RC</div>
                  <p className="mt-4 font-display text-2xl text-cream">Royal Cafe</p>
                  <p className="mt-1 text-[0.6rem] uppercase tracking-[0.2em] text-champagne/70">Cafe</p>
                  <p className="mt-3 text-xs leading-relaxed text-cream/50">A slow-brew coffee room in the heart of Patna.</p>
                </div>
                <div className="space-y-2.5 bg-cream p-4">
                  {['Leave a Google review', 'Instagram', 'WhatsApp us', 'Website'].map((label) => (
                    <div key={label} className="flex items-center justify-between rounded-xl border border-hairline bg-white px-4 py-3 text-sm">
                      <span>{label}</span>
                      <span className="text-muted">›</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-hairline bg-white py-20 sm:py-24">
        <div className="container-page">
          <SectionHeading align="center" eyebrow="Pricing" title="One plan. ₹999 a month." subtitle="Seven days free, then ₹999 per month per business. Your QR, your page and your dashboard, with the code ready to print. No tiers, no add-ons, no catalogue." />
          <div className="mx-auto mt-10 max-w-md rounded-3xl border border-hairline bg-cream p-8 text-center shadow-card">
            <p className="eyebrow">TapGrow Standard</p>
            <p className="mt-4 font-display text-6xl leading-none">₹999<span className="text-base font-sans text-muted"> /month</span></p>
            <p className="mt-3 text-sm text-muted">First 7 days free. Per business.</p>
            <ul className="mt-6 space-y-2.5 text-left text-sm text-ink/75">
              {['One permanent QR code', 'Your own landing page', 'Private dashboard and analytics', 'Your QR as a PNG, an SVG and a print-ready PDF, to print yourself', 'Google review, Instagram, WhatsApp, website and menu links', 'A discount ticket for every customer who leaves a number: one use, and it expires', 'Their name and number, kept in your dashboard with the consent they gave', 'Your customer list split by what each person allowed: WhatsApp, SMS, both or neither', 'Festival, birthday and win-back messages written for you, to send from your own WhatsApp'].map((i) => (
                <li key={i} className="flex gap-2.5"><span className="text-champagne">✓</span>{i}</li>
              ))}
            </ul>
            <Link to="/register" className="mt-7 block"><Button size="lg" className="w-full">Start 7-Day Free Trial</Button></Link>
            <p className="mt-3 text-xs text-muted">Pay by UPI when the trial ends.</p>
          </div>
        </div>
      </section>

      <section className="container-page py-20">
        <div className="rounded-3xl bg-ink px-6 py-14 text-center text-cream sm:px-14">
          <h2 className="display-2 mx-auto max-w-2xl text-cream text-balance">Your counter already has a queue. Give it somewhere to go.</h2>
          <p className="mx-auto mt-4 max-w-xl text-cream/60">Set up your page in a few minutes. Seven days free, then ₹999 a month.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/register"><Button variant="gold" size="lg">Start 7-Day Free Trial</Button></Link>
            <Link to="/demo"><Button size="lg" variant="secondary" className="border-white/25 bg-transparent text-cream hover:bg-white/10">See Live Demo</Button></Link>
          </div>
        </div>
      </section>
    </div>
  );
}

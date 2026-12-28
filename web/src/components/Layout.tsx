import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Badge, Button, Spinner } from './ui';

export function Brand({ to = '/', tone = 'dark' }: { to?: string; tone?: 'dark' | 'light' }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-2.5">
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl border ${tone === 'dark' ? 'border-ink bg-ink text-champagne' : 'border-champagne/40 bg-ink text-champagne'}`}>
        <span className="font-display text-lg leading-none">T</span>
      </span>
      <span className="leading-none">
        <span className={`block font-display text-[1.35rem] tracking-[0.08em] ${tone === 'dark' ? 'text-ink' : 'text-cream'}`}>TAPGROW</span>
        <span className={`mt-1 block text-[0.55rem] uppercase tracking-brand ${tone === 'dark' ? 'text-muted' : 'text-champagne/80'}`}>Scan. Connect. Grow.</span>
      </span>
    </Link>
  );
}

/* ---------------- Public shell ---------------- */
export function PublicLayout() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  // The demo is a business page rendered inside this marketing chrome. That page brings its own
  // dark footer, so the marketing footer's top margin left a band of page background between them.
  const embeddedPage = location.pathname === '/demo';

  const links = [
    { to: '/how-it-works', label: 'How it works' },
    { to: '/features', label: 'Features' },
    { to: '/pricing', label: 'Pricing' },
    { to: '/contact', label: 'Contact' },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-hairline/80 bg-cream/85 backdrop-blur">
        <div className="container-page flex h-[74px] items-center justify-between">
          <Brand />
          <nav className="hidden items-center gap-8 md:flex">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => `nav-link ${isActive ? 'text-ink' : ''}`}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <Link to={user.role === 'admin' ? '/admin' : '/app'}>
                <Button size="sm">Dashboard</Button>
              </Link>
            ) : (
              <>
                <Link to="/login" className="nav-link">Sign in</Link>
                <Link to="/register"><Button size="sm" variant="primary">Start 7-Day Free Trial</Button></Link>
              </>
            )}
          </div>
          <button className="rounded-lg p-2 md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        </div>
        {open ? (
          <div className="border-t border-hairline bg-cream px-5 py-4 md:hidden">
            <div className="flex flex-col gap-3">
              {links.map((l) => <Link key={l.to} to={l.to} className="py-1 text-sm text-ink/80">{l.label}</Link>)}
              <div className="mt-2 flex gap-3">
                {user ? <Link to="/app" className="flex-1"><Button className="w-full" size="sm">Dashboard</Button></Link> : (
                  <>
                    <Link to="/login" className="flex-1"><Button variant="secondary" size="sm" className="w-full">Sign in</Button></Link>
                    <Link to="/register" className="flex-1"><Button size="sm" className="w-full">Start trial</Button></Link>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className={`${embeddedPage ? '' : 'mt-20 '}border-t border-hairline bg-ink text-cream/70`}>
        <div className="container-page grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Brand tone="light" />
            <p className="mt-5 max-w-xs text-sm leading-relaxed text-cream/60">
              One QR code for your business. Reviews, social media, website and contact details in one page you can print and put on the counter.
            </p>
          </div>
          <div>
            <p className="eyebrow text-champagne/70">Product</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li><Link to="/how-it-works" className="hover:text-cream">How it works</Link></li>
              <li><Link to="/features" className="hover:text-cream">Features</Link></li>
              <li><Link to="/pricing" className="hover:text-cream">Pricing</Link></li>
              <li><Link to="/demo" className="hover:text-cream">See live demo</Link></li>
            </ul>
          </div>
          <div>
            <p className="eyebrow text-champagne/70">Company</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li><Link to="/contact" className="hover:text-cream">Contact</Link></li>
              <li><Link to="/legal/privacy" className="hover:text-cream">Privacy Policy</Link></li>
              <li><Link to="/legal/terms" className="hover:text-cream">Terms &amp; Conditions</Link></li>
              <li><Link to="/legal/refund" className="hover:text-cream">Refund &amp; Cancellation</Link></li>
            </ul>
          </div>
          <div>
            <p className="eyebrow text-champagne/70">Get started</p>
            <p className="mt-4 text-sm text-cream/60">Seven days free, then ₹999 per month per business. Your QR, ready to print.</p>
            <Link to="/register" className="mt-4 inline-block"><Button variant="gold" size="sm">Start 7-Day Free Trial</Button></Link>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="container-page flex flex-col gap-2 py-5 text-xs text-cream/45 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} TapGrow. Made in India.</p>
            <p>Legal pages are drafts pending review by a qualified lawyer.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ---------------- Business context (dashboard) ---------------- */
export interface BusinessSummary {
  id: string;
  name: string;
  slug: string;
  category: string;
  status: string;
  published: boolean;
  isDemo: boolean;
  logoUrl?: string | null;
  qrCode?: string | null;
  publicPath?: string | null;
  entitlement: { status: string; entitled: boolean; inTrial: boolean; daysLeft: number | null; reason: string };
}

interface BusinessCtx {
  businesses: BusinessSummary[];
  current: BusinessSummary | null;
  setCurrentId: (id: string) => void;
  reload: () => Promise<void>;
  loading: boolean;
}
const Ctx = createContext<BusinessCtx>(null as unknown as BusinessCtx);
export const useBusiness = () => useContext(Ctx);

export function RequireAuth({ admin = false }: { admin?: boolean }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner className="h-6 w-6 text-champagne" /></div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  // A signed-in account without the admin role is told the truth here, on the route, rather than
  // being redirected to /app. The admin app opens /admin, so sending a business owner to their own
  // dashboard is what made the operator's app look like the cafe app.
  if (admin && user.role !== 'admin') return <NotAnAdministrator email={user.email} />;
  return <Outlet />;
}

/**
 * What a non-admin account sees on an admin route.
 *
 * The admin app opens /admin, so a business owner who signs in there lands here: one honest line
 * about the account, and a way to sign in as the operator instead. Nothing on this screen changes
 * the account or its business.
 */
function NotAnAdministrator({ email }: { email: string }) {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);

  async function switchAccount() {
    setBusy(true);
    try {
      await logout();
    } finally {
      window.location.replace('/login?next=%2Fadmin');
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-cream px-5 py-14">
      <div className="w-full max-w-md text-center">
        <p className="eyebrow text-muted">TapGrow administration</p>
        <h1 className="display-2 mt-3 text-[1.9rem]">This account is not an administrator.</h1>
        <p className="mt-3 text-sm text-muted">
          You are signed in as <span className="text-ink">{email}</span>. That is a business account, so the
          administration console is not available to it.
        </p>
        <Button type="button" className="mt-6 w-full" size="lg" loading={busy} onClick={switchAccount}>
          Sign in as the operator
        </Button>
        <p className="mt-4 text-xs text-muted">
          Signing out here ends this session on this device only. Your business account and its data are untouched.
        </p>
      </div>
    </div>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  overview: <><rect x="3" y="3" width="7" height="7" rx="1.6" /><rect x="14" y="3" width="7" height="7" rx="1.6" /><rect x="3" y="14" width="7" height="7" rx="1.6" /><rect x="14" y="14" width="7" height="7" rx="1.6" /></>,
  qr: <><rect x="3" y="3" width="7" height="7" rx="1.2" /><rect x="14" y="3" width="7" height="7" rx="1.2" /><rect x="3" y="14" width="7" height="7" rx="1.2" /><path d="M14 14h3v3h-3zM20 14v3M14 20h3" /></>,
  page: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  details: <><path d="M12 3l8 4v6c0 4.5-3.2 7.3-8 8-4.8-.7-8-3.5-8-8V7l8-4z" /><path d="M9.5 12l1.8 1.8L15 10" /></>,
  analytics: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  subscription: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19" /><path d="M6 15h4" /></>,
  card: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="8" cy="12" r="2" /><path d="M13 10h5M13 14h3" /></>,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.2 7l1.9 1.1M17.9 15.9l1.9 1.1M4.2 17l1.9-1.1M17.9 8.1l1.9-1.1" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.2a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.2 1-1.2 1.9M12 17.2h.01" /></>,
  users: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><path d="M16 5.2a3.2 3.2 0 0 1 0 6.1M18 20c0-2.4-.9-4-2.3-5" /></>,
  orders: <><path d="M4 7h16l-1.5 12.5a1.5 1.5 0 0 1-1.5 1.3H7a1.5 1.5 0 0 1-1.5-1.3L4 7z" /><path d="M9 7V5a3 3 0 0 1 6 0v2" /></>,
  ticket: <><path d="M3 8.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1.7a2 2 0 0 0 0 3.6v1.7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1.7a2 2 0 0 0 0-3.6V8.5z" /><path d="M12 9.5v5" strokeDasharray="2 2" /></>,
  audit: <><path d="M5 3.5h11l3 3V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" /><path d="M8 9h8M8 13h8M8 17h5" /></>,
};

export function Icon({ name, className = 'h-[18px] w-[18px]' }: { name: keyof typeof ICONS | string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name] ?? ICONS.overview}
    </svg>
  );
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [businesses, setBusinesses] = useState<BusinessSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(() => localStorage.getItem('tg_business'));
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  const reload = useCallback(async () => {
    const res = await api.get<{ businesses: BusinessSummary[] }>('/api/businesses');
    setBusinesses(res.businesses);
    setCurrentId((prev) => (prev && res.businesses.some((b) => b.id === prev) ? prev : res.businesses[0]?.id ?? null));
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (currentId) localStorage.setItem('tg_business', currentId);
  }, [currentId]);

  const current = useMemo(() => businesses.find((b) => b.id === currentId) ?? null, [businesses, currentId]);
  const ctx = useMemo<BusinessCtx>(() => ({ businesses, current, setCurrentId, reload, loading }), [businesses, current, reload, loading]);

  const nav = [
    { to: '/app', label: 'Overview', icon: 'overview', end: true },
    { to: '/app/redeem', label: 'Redeem a ticket', icon: 'ticket' },
    { to: '/app/qr', label: 'My QR', icon: 'qr' },
    { to: '/app/page', label: 'My Digital Page', icon: 'page' },
    { to: '/app/details', label: 'Business Details', icon: 'details' },
    { to: '/app/analytics', label: 'Analytics', icon: 'analytics' },
    { to: '/app/customers', label: 'Customers', icon: 'users' },
    { to: '/app/feedback', label: 'Feedback', icon: 'help' },
    { to: '/app/subscription', label: 'Subscription', icon: 'subscription' },
    { to: '/app/settings', label: 'Settings', icon: 'settings' },
    { to: '/app/help', label: 'Help & Support', icon: 'help' },
  ];

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-5 pt-5">
        <Brand />
      </div>
      {businesses.length > 1 ? (
        <div className="px-3 pb-4">
          <label className="label px-1">Business</label>
          <select
            className="input py-2 text-sm"
            value={currentId ?? ''}
            onChange={(e) => {
              setCurrentId(e.target.value);
              navigate('/app');
            }}
          >
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      ) : null}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3">
        {nav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end as any} className={({ isActive }) => `sidebar-link ${isActive ? 'sidebar-link-active' : ''}`}>
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-hairline p-3">
        <Link to="/app/onboarding" className="sidebar-link">
          <span className="text-lg leading-none">+</span> Add a business
        </Link>
        <button
          className="sidebar-link w-full text-left"
          onClick={async () => {
            await logout();
            navigate('/');
          }}
        >
          <Icon name="settings" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <Ctx.Provider value={ctx}>
      <div className="min-h-screen bg-sand/40">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[268px] border-r border-hairline bg-white lg:block">{sidebar}</aside>
        {menuOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-ink/40" onClick={() => setMenuOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-[280px] bg-white shadow-lift">{sidebar}</div>
          </div>
        ) : null}

        <div className="lg:pl-[268px]">
          <header className="sticky top-0 z-20 border-b border-hairline bg-sand/85 backdrop-blur">
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <button className="rounded-lg p-2 hover:bg-white lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
                </button>
                <div className="min-w-0">
                  <p className="truncate font-display text-lg leading-tight">{current?.name ?? 'Your business'}</p>
                  <p className="text-xs text-muted">{user?.email}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {current ? (
                  <>
                    <Badge tone={current.entitlement.status}>{current.entitlement.inTrial ? `Trial · ${current.entitlement.daysLeft}d` : current.entitlement.status}</Badge>
                    <a href={`/b/${current.slug}`} target="_blank" rel="noreferrer" className="hidden sm:block">
                      <Button variant="secondary" size="sm">View page</Button>
                    </a>
                  </>
                ) : null}
              </div>
            </div>
            {current && !current.entitlement.entitled ? (
              <div className="border-t border-danger/15 bg-danger/5 px-4 py-2 text-xs text-danger sm:px-6">
                {current.entitlement.reason}{' '}
                <Link to="/app/subscription" className="font-medium underline">Renew now</Link>
              </div>
            ) : null}
          </header>
          <div className="px-4 py-6 sm:px-6 sm:py-8">
            <Outlet />
          </div>
        </div>
      </div>
    </Ctx.Provider>
  );
}

export function AdminLayout() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const nav = [
    { to: '/admin', label: 'Overview', icon: 'overview', end: true },
    { to: '/admin/businesses', label: 'Businesses', icon: 'details' },
    { to: '/admin/customers', label: 'Customers', icon: 'users' },
    { to: '/admin/payments', label: 'Payments', icon: 'subscription' },
    { to: '/admin/users', label: 'Users', icon: 'users' },
    { to: '/admin/whatsapp', label: 'WhatsApp', icon: 'message' },
    { to: '/admin/campaigns', label: 'Campaigns', icon: 'orders' },
    { to: '/admin/tickets', label: 'Support', icon: 'help' },
    { to: '/admin/feedback', label: 'Feedback', icon: 'page' },
    { to: '/admin/audit', label: 'Audit Logs', icon: 'audit' },
    { to: '/admin/settings', label: 'Settings', icon: 'settings' },
  ];
  return (
    <div className="min-h-screen bg-ink text-cream">
      <aside className="fixed inset-y-0 left-0 hidden w-[248px] border-r border-white/10 bg-ink lg:block">
        <div className="px-5 py-5"><Brand tone="light" /></div>
        <p className="px-5 pb-3 text-[0.6rem] uppercase tracking-brand text-champagne/60">Super admin</p>
        <nav className="space-y-1 px-3">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end as any} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${isActive ? 'bg-white/10 text-cream' : 'text-cream/60 hover:bg-white/5 hover:text-cream'}`}>
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="absolute bottom-4 left-0 w-full px-3">
          <button className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-cream/60 hover:bg-white/5 hover:text-cream" onClick={async () => { await logout(); navigate('/'); }}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 border-b border-white/10 bg-ink/90 px-4 py-4 backdrop-blur sm:px-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 lg:hidden"><Brand tone="light" /></div>
            <p className="hidden text-sm text-cream/50 lg:block">Platform administration</p>
            <Link to="/app"><Button variant="secondary" size="sm" className="border-white/20 bg-transparent text-cream hover:bg-white/10">Business view</Button></Link>
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {nav.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end as any} className={({ isActive }) => `whitespace-nowrap rounded-lg px-3 py-1.5 text-xs ${isActive ? 'bg-white/15 text-cream' : 'text-cream/50'}`}>{item.label}</NavLink>
            ))}
          </div>
        </header>
        <div className="px-4 py-6 sm:px-8 sm:py-8">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

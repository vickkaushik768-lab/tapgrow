import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout, DashboardLayout, PublicLayout, RequireAuth } from './components/Layout';
import { useAuth } from './lib/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import BusinessPage from './pages/public/BusinessPage';
import QrNotFound from './pages/public/QrNotFound';

/**
 * The public page a customer reaches from a QR code is the only route that has to be fast, so it is
 * the only page loaded up front. Everything else is fetched on the route that needs it.
 *
 * Before this, one 778 KB bundle carried the admin dashboard and the charts library to every scan,
 * and the page took seventeen seconds to paint on a throttled phone. The split is what makes the
 * page usable; the design work sits on top of it.
 *
 * The layouts stay eager: they are small, and a route that has to wait for its own shell before it
 * can paint a placeholder looks broken on a cold load.
 */

const Home = lazy(() => import('./pages/public/Home'));
const HowItWorks = lazy(() => import('./pages/public/Marketing').then((m) => ({ default: m.HowItWorks })));
const Features = lazy(() => import('./pages/public/Marketing').then((m) => ({ default: m.Features })));
const Pricing = lazy(() => import('./pages/public/Marketing').then((m) => ({ default: m.Pricing })));
const Contact = lazy(() => import('./pages/public/Marketing').then((m) => ({ default: m.Contact })));
const Privacy = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.Privacy })));
const Terms = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.Terms })));
const Refund = lazy(() => import('./pages/public/Legal').then((m) => ({ default: m.Refund })));
const Login = lazy(() => import('./pages/public/Auth').then((m) => ({ default: m.Login })));
const Register = lazy(() => import('./pages/public/Auth').then((m) => ({ default: m.Register })));
const VerifyEmail = lazy(() => import('./pages/public/Auth').then((m) => ({ default: m.VerifyEmail })));
const ForgotPassword = lazy(() => import('./pages/public/Auth').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/public/Auth').then((m) => ({ default: m.ResetPassword })));

const Onboarding = lazy(() => import('./pages/app/Onboarding'));
const Overview = lazy(() => import('./pages/app/Overview'));
const MyQr = lazy(() => import('./pages/app/MyQr'));
const MyPage = lazy(() => import('./pages/app/MyPage'));
const BusinessDetails = lazy(() => import('./pages/app/BusinessDetails'));
const AnalyticsPage = lazy(() => import('./pages/app/Analytics'));
const SubscriptionPage = lazy(() => import('./pages/app/Subscription'));
const SettingsPage = lazy(() => import('./pages/app/Settings'));
const HelpPage = lazy(() => import('./pages/app/Help'));
const FeedbackPage = lazy(() => import('./pages/app/Feedback'));
const CustomersPage = lazy(() => import('./pages/app/Customers'));

const AdminOverview = lazy(() => import('./pages/admin/AdminOverview'));
const AdminBusinesses = lazy(() => import('./pages/admin/AdminBusinesses'));
const AdminCustomers = lazy(() => import('./pages/admin/AdminCustomers'));
const AdminPayments = lazy(() => import('./pages/admin/AdminPayments'));
const AdminCampaigns = lazy(() => import('./pages/admin/AdminCampaigns'));
const AdminWhatsApp = lazy(() => import('./pages/admin/AdminWhatsApp'));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'));
const AdminTickets = lazy(() => import('./pages/admin/AdminTickets'));
const AdminFeedback = lazy(() => import('./pages/admin/AdminFeedback'));
const RedeemPage = lazy(() => import('./pages/app/Redeem'));
const AdminAudit = lazy(() => import('./pages/admin/AdminAudit'));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings'));

/**
 * The root, for someone who already has an account.
 *
 * The Android shell opens the site root, so a business owner who is signed in was being shown the
 * page that sells TapGrow to people who are not. The marketing page stays the root for everyone
 * else; a signed-in visitor goes straight to the dashboard. Nothing is rendered until the session
 * check has answered, because flashing the sales page at a customer and then replacing it is the
 * same bug with a shorter duration.
 */
function RootRoute() {
  const { user, loading } = useAuth();
  if (loading) return <RouteFallback />;
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/app'} replace />;
  return <Home />;
}

/** Held still while a page arrives, so a cold route does not flash white and shift the layout. */
function RouteFallback() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center" role="status" aria-live="polite">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-hairline border-t-ink/60" aria-label="Loading" />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<RootRoute />} />
          <Route path="/how-it-works" element={<HowItWorks />} />
          <Route path="/features" element={<Features />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/legal/privacy" element={<Privacy />} />
          <Route path="/legal/terms" element={<Terms />} />
          <Route path="/legal/refund" element={<Refund />} />
          <Route path="/demo" element={<BusinessPage demo />} />
          <Route path="/qr-not-found" element={<QrNotFound />} />
        </Route>

        <Route path="/b/:slug" element={<BusinessPage />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        <Route element={<RequireAuth />}>
          <Route path="/app" element={<DashboardLayout />}>
            <Route index element={<Overview />} />
            <Route path="qr" element={<MyQr />} />
            <Route path="page" element={<MyPage />} />
            <Route path="details" element={<BusinessDetails />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="subscription" element={<SubscriptionPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="feedback" element={<FeedbackPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="redeem" element={<RedeemPage />} />
          </Route>
          <Route path="/app/onboarding" element={<Onboarding />} />
        </Route>

        <Route element={<RequireAuth admin />}>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminOverview />} />
            <Route path="businesses" element={<AdminBusinesses />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="payments" element={<AdminPayments />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="whatsapp" element={<AdminWhatsApp />} />
            <Route path="campaigns" element={<AdminCampaigns />} />
            <Route path="tickets" element={<AdminTickets />} />
            <Route path="feedback" element={<AdminFeedback />} />
            <Route path="audit" element={<AdminAudit />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

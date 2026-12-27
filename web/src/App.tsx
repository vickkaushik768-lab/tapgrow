import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout, DashboardLayout, PublicLayout, RequireAuth } from './components/Layout';
import Home from './pages/public/Home';
import { Contact, Features, HowItWorks, Pricing } from './pages/public/Marketing';
import { ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from './pages/public/Auth';
import { Privacy, Refund, Terms } from './pages/public/Legal';
import BusinessPage from './pages/public/BusinessPage';
import QrNotFound from './pages/public/QrNotFound';
import Onboarding from './pages/app/Onboarding';
import Overview from './pages/app/Overview';
import MyQr from './pages/app/MyQr';
import MyPage from './pages/app/MyPage';
import BusinessDetails from './pages/app/BusinessDetails';
import AnalyticsPage from './pages/app/Analytics';
import SubscriptionPage from './pages/app/Subscription';
import PhysicalCard from './pages/app/PhysicalCard';
import SettingsPage from './pages/app/Settings';
import HelpPage from './pages/app/Help';
import FeedbackPage from './pages/app/Feedback';
import CustomersPage from './pages/app/Customers';
import AdminOverview from './pages/admin/AdminOverview';
import AdminBusinesses from './pages/admin/AdminBusinesses';
import AdminCustomers from './pages/admin/AdminCustomers';
import AdminPayments from './pages/admin/AdminPayments';
import AdminOrders from './pages/admin/AdminOrders';
import AdminUsers from './pages/admin/AdminUsers';
import AdminTickets from './pages/admin/AdminTickets';
import AdminFeedback from './pages/admin/AdminFeedback';
import AdminAudit from './pages/admin/AdminAudit';
import AdminSettings from './pages/admin/AdminSettings';

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Home />} />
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
          <Route path="card" element={<PhysicalCard />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="help" element={<HelpPage />} />
          <Route path="feedback" element={<FeedbackPage />} />
          <Route path="customers" element={<CustomersPage />} />
        </Route>
        <Route path="/app/onboarding" element={<Onboarding />} />
      </Route>

      <Route element={<RequireAuth admin />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminOverview />} />
          <Route path="businesses" element={<AdminBusinesses />} />
          <Route path="customers" element={<AdminCustomers />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="tickets" element={<AdminTickets />} />
          <Route path="feedback" element={<AdminFeedback />} />
          <Route path="audit" element={<AdminAudit />} />
          <Route path="settings" element={<AdminSettings />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

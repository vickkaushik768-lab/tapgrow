import React, { useMemo, useState } from 'react';
import { Badge, Button, Card, CardHeader, Input, Select, Skeleton, Stat, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate, formatDateTime } from '../../lib/api';
import { AdminPanel } from './shared';

/**
 * Customers captured on each business's public page.
 *
 * Read-only on consent: a tick typed by an admin is not evidence that a customer agreed to anything,
 * so this screen cannot grant consent. It can filter, export, and put back a number whose owner has
 * since asked to be added again, which clears the block but leaves consent at zero.
 */

interface Customer {
  id: string;
  businessId: string;
  businessName: string | null;
  fullName: string;
  phone: string;
  birthDay: number | null;
  birthMonth: number | null;
  whatsappConsent: boolean;
  smsConsent: boolean;
  marketingEligible: boolean;
  unsubscribed: boolean;
  unsubscribedAt: string | null;
  offerCode: string | null;
  offerPercent: number | null;
  consentVersion: string | null;
  consentAt: string | null;
  source: string;
  captures: number;
  createdAt: string;
  lastCaptureAt: string | null;
}

interface Stats {
  total: number;
  eligible: number;
  whatsapp: number;
  sms: number;
  withBirthday: number;
  removed: number;
  withdrawalRequests: number;
  byBusiness: { id: string; name: string; total: number; eligible: number }[];
}

interface Page {
  customers: Customer[];
  count: number;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  stats: Stats;
}

/** Single digits in the serif display face read as a bare stroke, so counts stay in the sans face. */
const num = (n: number) => <span className="font-sans tabular-nums">{n.toLocaleString('en-IN')}</span>;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAGE_SIZE = 50;

export default function AdminCustomers() {
  const [businessId, setBusinessId] = useState('');
  const [q, setQ] = useState('');
  const [consent, setConsent] = useState('all');
  const [month, setMonth] = useState('');
  const [offset, setOffset] = useState(0);
  const toast = useToast();

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (businessId) params.set('businessId', businessId);
    if (q.trim()) params.set('q', q.trim());
    if (consent !== 'all') params.set('consent', consent);
    if (month) params.set('birthdayMonth', month);
    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(offset));
    return params.toString();
  }, [businessId, q, consent, month, offset]);

  const { data, loading, reload } = useApiData<Page>(`/api/admin/customers?${query}`);
  const businesses = useApiData<{ businesses: { id: string; name: string }[] }>('/api/admin/businesses');
  const withdrawals = useApiData<{ withdrawals: { id: string; businessName: string; phone: string; createdAt: string; honouredAt: string | null }[] }>(
    `/api/admin/customers/withdrawals${businessId ? `?businessId=${businessId}` : ''}`,
  );
  const stats = data?.stats;

  function filterChanged(setter: (value: string) => void) {
    return (value: string) => {
      setter(value);
      setOffset(0);
    };
  }

  /**
   * A stop the operator read on their own phone. It sets the customer's own flag, so the campaign
   * counts follow it immediately, and it does not pretend the customer filled in a form.
   */
  async function stop(customer: Customer) {
    const note = window.prompt('They asked to stop. Anything to record with it? (optional)') ?? '';
    try {
      await api.post(`/api/admin/customers/${customer.id}/stop`, { note: note.trim() });
      toast.push('Recorded as asked to stop. They are out of every campaign count.', 'success');
      void reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not record that.', 'error');
    }
  }

  async function restore(customer: Customer) {
    const note = window.prompt(`Why is ${customer.phone} being added back? The customer must have asked.`, 'Customer asked to be added again');
    if (!note || note.trim().length < 3) return;
    try {
      await api.post(`/api/admin/customers/${customer.id}/restore`, { note: note.trim() });
      toast.push('Number restored. It stays out of marketing until the customer ticks a box again.', 'success');
      reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not restore that number.', 'error');
    }
  }

  const first = data && data.count > 0 ? data.offset + 1 : 0;
  const last = data ? data.offset + data.count : 0;

  return (
    <AdminPanel
      title="Customers"
      subtitle="Numbers left by customers on a business's public page. A captured number is not marketing-eligible until the customer ticks a box."
      action={
        <a href={`/api/admin/customers.csv${businessId ? `?businessId=${businessId}` : ''}`}>
          <Button variant="secondary" size="sm">Export CSV</Button>
        </a>
      }
    >
      {stats ? (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label="Customers" value={num(stats.total)} />
          <Stat label="Marketing eligible" value={num(stats.eligible)} hint="At least one box ticked" />
          <Stat label="WhatsApp" value={num(stats.whatsapp)} />
          <Stat label="With a birthday" value={num(stats.withBirthday)} />
          <Stat label="Removed" value={num(stats.removed)} hint={`${stats.withdrawalRequests} request${stats.withdrawalRequests === 1 ? '' : 's'}`} />
        </div>
      ) : null}

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Select aria-label="Business" value={businessId} onChange={(e) => filterChanged(setBusinessId)(e.target.value)}>
          <option value="">All businesses</option>
          {(businesses.data?.businesses || []).map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </Select>
        <Input aria-label="Search" placeholder="Search name, number or code" value={q} onChange={(e) => filterChanged(setQ)(e.target.value)} />
        <Select aria-label="Consent" value={consent} onChange={(e) => filterChanged(setConsent)(e.target.value)}>
          <option value="all">Any consent</option>
          <option value="whatsapp">WhatsApp consented</option>
          <option value="sms">SMS consented</option>
          <option value="none">No marketing consent</option>
          <option value="removed">Removed (asked to stop)</option>
        </Select>
        <Select aria-label="Birthday month" value={month} onChange={(e) => filterChanged(setMonth)(e.target.value)}>
          <option value="">Any birthday</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </Select>
      </div>

      {loading ? <Skeleton className="h-40" /> : null}

      {!loading && data && data.customers.length === 0 ? (
        <div className="rounded-2xl border border-hairline bg-white p-8 text-center">
          <p className="font-display text-xl">No customers here yet</p>
          <p className="mt-2 text-sm text-muted">
            Open a business's public page and leave a number to see it appear here. Every row shows the exact consent wording version the customer agreed to.
          </p>
        </div>
      ) : null}

      {!loading && data && data.customers.length > 0 ? (
        <>
          <div className="space-y-2 sm:hidden">
            {data.customers.map((c) => (
              <div key={c.id} className="rounded-xl border border-hairline bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{c.fullName}</p>
                    <p className="font-mono text-xs text-muted">{c.phone}</p>
                  </div>
                  {c.unsubscribed ? <Badge tone="rejected">removed</Badge> : c.marketingEligible ? <Badge tone="active">eligible</Badge> : <Badge tone="none">not eligible</Badge>}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem] text-muted">
                  <span>WhatsApp {c.whatsappConsent ? 'yes' : 'no'}</span>
                  <span>SMS {c.smsConsent ? 'yes' : 'no'}</span>
                  {c.birthDay && c.birthMonth ? <span>Birthday {c.birthDay}/{c.birthMonth}</span> : null}
                  {!businessId && c.businessName ? <span>{c.businessName}</span> : null}
                  <span>{formatDate(c.createdAt)}</span>
                </div>
                {c.unsubscribed ? (
                  <button type="button" onClick={() => restore(c)} className="mt-2 text-[0.7rem] font-medium underline underline-offset-4">
                    Add back after the customer asks
                  </button>
                ) : (
                  <button type="button" onClick={() => stop(c)} className="mt-2 text-[0.7rem] font-medium underline underline-offset-4">
                    They asked to stop
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto sm:block">
            <table className="table-base min-w-[960px]">
              <thead>
                <tr>
                  <th>Name</th><th>Mobile</th><th>Birthday</th><th>Offer code</th><th>WhatsApp</th><th>SMS</th>
                  <th>Eligible</th><th>Consent</th><th>Captured</th><th />
                </tr>
              </thead>
              <tbody>
                {data.customers.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span className="font-medium">{c.fullName}</span>
                      {!businessId && c.businessName ? <span className="ml-2 text-xs text-muted">{c.businessName}</span> : null}
                      {c.captures > 1 ? <span className="ml-2 text-[0.65rem] text-muted">×{c.captures}</span> : null}
                    </td>
                    <td className="font-mono text-xs">{c.phone}</td>
                    <td className="text-xs">{c.birthDay && c.birthMonth ? `${c.birthDay}/${c.birthMonth}` : '—'}</td>
                    <td>
                      {c.offerCode ? <span className="font-mono text-xs tracking-[0.16em]">{c.offerCode}</span> : <span className="text-xs text-muted">—</span>}
                      {c.offerCode && c.offerPercent ? <span className="ml-1 text-[0.62rem] text-muted">{c.offerPercent}%</span> : null}
                    </td>
                    <td>{c.whatsappConsent ? <Badge tone="verified">yes</Badge> : <span className="text-xs text-muted">no</span>}</td>
                    <td>{c.smsConsent ? <Badge tone="verified">yes</Badge> : <span className="text-xs text-muted">no</span>}</td>
                    <td>{c.unsubscribed ? <Badge tone="rejected">removed</Badge> : c.marketingEligible ? <Badge tone="active">eligible</Badge> : <Badge tone="none">not eligible</Badge>}</td>
                    <td className="text-[0.68rem] text-muted">
                      {c.consentVersion || '—'}
                      {c.consentAt ? <span className="block">{formatDateTime(c.consentAt)}</span> : null}
                    </td>
                    <td className="text-xs">{formatDate(c.createdAt)}</td>
                    <td>
                      {c.unsubscribed ? (
                        <button type="button" onClick={() => restore(c)} className="text-[0.68rem] font-medium underline underline-offset-4">
                          Add back
                        </button>
                      ) : (
                        <button type="button" onClick={() => stop(c)} className="text-[0.68rem] font-medium underline underline-offset-4">
                          They asked to stop
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              Showing {first}–{last} of {data.total}. The export carries every row and the consent wording and hash per channel.
            </span>
            <span className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={data.offset === 0} onClick={() => setOffset(Math.max(0, data.offset - PAGE_SIZE))}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={!data.hasMore} onClick={() => setOffset(data.offset + PAGE_SIZE)}>
                Next
              </Button>
            </span>
          </div>
        </>
      ) : null}

      <div className="mt-6">
        <Card>
          <CardHeader
            title="Removal requests"
            subtitle="Every ask to stop, individually. A burst here is either a bad campaign or someone walking a list, and both need a person to look."
          />
          <div className="divide-y divide-hairline/70">
            {(withdrawals.data?.withdrawals || []).map((w) => (
              <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm sm:px-6">
                <div>
                  <p className="font-mono text-xs">{w.phone}</p>
                  <p className="text-[0.7rem] text-muted">{w.businessName} · {formatDateTime(w.createdAt)}</p>
                </div>
                <Badge tone={w.honouredAt ? 'verified' : 'rejected'}>{w.honouredAt ? 'added back' : 'removed'}</Badge>
              </div>
            ))}
            {!withdrawals.loading && (withdrawals.data?.withdrawals || []).length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted sm:px-6">No removal requests yet.</p>
            ) : null}
          </div>
        </Card>
      </div>
    </AdminPanel>
  );
}

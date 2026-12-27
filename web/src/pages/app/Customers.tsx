import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Input, Select, Skeleton, Stat } from '../../components/ui';
import { Card, CardHeader } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { formatDate, formatDateTime } from '../../lib/api';

/**
 * The owner's own customers, captured from their public page.
 *
 * Everything here is scoped to the business the owner is looking at: the id comes from the page's
 * current business, and the server only ever answers for that business after a membership check.
 * Consent is shown, never edited: only the customer can give it, on the public page.
 */

interface Customer {
  id: string;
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
  captures: number;
  createdAt: string;
}

interface Stats {
  total: number;
  eligible: number;
  whatsapp: number;
  sms: number;
  withBirthday: number;
  removed: number;
  withdrawalRequests: number;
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

interface Withdrawal {
  id: string;
  phone: string;
  createdAt: string;
  honouredAt: string | null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAGE_SIZE = 50;

export default function CustomersPage() {
  const { current } = useBusiness();
  const [q, setQ] = useState('');
  const [consent, setConsent] = useState('all');
  const [month, setMonth] = useState('');
  const [offset, setOffset] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (consent !== 'all') params.set('consent', consent);
    if (month) params.set('birthdayMonth', month);
    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(offset));
    return params.toString();
  }, [q, consent, month, offset]);

  const { data, loading } = useApiData<Page>(current ? `/api/businesses/${current.id}/customers?${query}` : null, [current?.id]);
  const withdrawals = useApiData<{ withdrawals: Withdrawal[] }>(
    current ? `/api/businesses/${current.id}/customers/withdrawals` : null,
    [current?.id],
  );

  if (!current) return null;
  const stats = data?.stats;

  function change(setter: (value: string) => void) {
    return (value: string) => {
      setter(value);
      setOffset(0);
    };
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Customers</p>
        <h1 className="mt-1 font-display text-3xl">People who left their number</h1>
        <p className="mt-2 text-sm text-muted">
          Captured from your public page. A number is only messaged about offers if the customer ticked a box, and anyone can ask to be removed.
        </p>
      </div>

      {stats ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Customers" value={<span className="font-sans tabular-nums">{stats.total}</span>} />
          <Stat label="Can be messaged" value={<span className="font-sans tabular-nums">{stats.eligible}</span>} hint="Ticked WhatsApp or SMS" />
          <Stat label="With a birthday" value={<span className="font-sans tabular-nums">{stats.withBirthday}</span>} />
          <Stat label="Asked to stop" value={<span className="font-sans tabular-nums">{stats.removed}</span>} hint="Never messaged again" />
        </div>
      ) : null}

      <Card>
        <CardHeader title="Your list" subtitle="Search by name, number or the code a customer shows at the counter, and check what each person agreed to." />
        <div className="px-5 pb-5 sm:px-6">
          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            <Input aria-label="Search" placeholder="Search name, number or code" value={q} onChange={(e) => change(setQ)(e.target.value)} />
            <Select aria-label="Consent" value={consent} onChange={(e) => change(setConsent)(e.target.value)}>
              <option value="all">Any consent</option>
              <option value="whatsapp">WhatsApp consented</option>
              <option value="sms">SMS consented</option>
              <option value="none">No marketing consent</option>
              <option value="removed">Asked to stop</option>
            </Select>
            <Select aria-label="Birthday month" value={month} onChange={(e) => change(setMonth)(e.target.value)}>
              <option value="">Any birthday</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </Select>
          </div>

          {loading ? <Skeleton className="h-40" /> : null}

          {!loading && data && data.customers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hairline bg-cream/60 px-4 py-8 text-center">
              <p className="text-sm font-medium">No customers yet</p>
              <p className="mt-1 text-xs text-muted">
                Share your QR. Everyone who leaves a number on your page appears here, with what they agreed to.
              </p>
              <Link to="/app/qr" className="mt-3 inline-block"><Button variant="secondary" size="sm">See your QR</Button></Link>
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
                      {c.unsubscribed ? <Badge tone="rejected">asked to stop</Badge> : c.marketingEligible ? <Badge tone="active">can be messaged</Badge> : <Badge tone="none">no consent</Badge>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem] text-muted">
                      <span>WhatsApp {c.whatsappConsent ? 'yes' : 'no'}</span>
                      <span>SMS {c.smsConsent ? 'yes' : 'no'}</span>
                      {c.birthDay && c.birthMonth ? <span>Birthday {c.birthDay}/{c.birthMonth}</span> : null}
                      {c.offerCode ? <span>Code <span className="font-mono tracking-wider text-ink/70">{c.offerCode}</span>{c.offerPercent ? ` (${c.offerPercent}%)` : ''}</span> : null}
                      <span>{formatDate(c.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto sm:block">
                <table className="table-base min-w-[720px]">
                  <thead>
                    <tr><th>Name</th><th>Mobile</th><th>Birthday</th><th>Offer code</th><th>WhatsApp</th><th>SMS</th><th>Status</th><th>Added</th></tr>
                  </thead>
                  <tbody>
                    {data.customers.map((c) => (
                      <tr key={c.id}>
                        <td className="font-medium">{c.fullName}{c.captures > 1 ? <span className="ml-2 text-[0.65rem] text-muted">×{c.captures}</span> : null}</td>
                        <td className="font-mono text-xs">{c.phone}</td>
                        <td className="text-xs">{c.birthDay && c.birthMonth ? `${c.birthDay}/${c.birthMonth}` : '—'}</td>
                        <td>
                          {c.offerCode ? (
                            <span className="font-mono text-sm tracking-[0.18em]">{c.offerCode}</span>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                          {c.offerCode && c.offerPercent ? <span className="ml-1 text-[0.65rem] text-muted">{c.offerPercent}%</span> : null}
                        </td>
                        <td>{c.whatsappConsent ? <Badge tone="verified">yes</Badge> : <span className="text-xs text-muted">no</span>}</td>
                        <td>{c.smsConsent ? <Badge tone="verified">yes</Badge> : <span className="text-xs text-muted">no</span>}</td>
                        <td>{c.unsubscribed ? <Badge tone="rejected">asked to stop</Badge> : c.marketingEligible ? <Badge tone="active">can be messaged</Badge> : <Badge tone="none">no consent</Badge>}</td>
                        <td className="text-xs">{formatDate(c.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>Showing {data.offset + 1}–{data.offset + data.count} of {data.total}.</span>
                <span className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={data.offset === 0} onClick={() => setOffset(Math.max(0, data.offset - PAGE_SIZE))}>Previous</Button>
                  <Button variant="secondary" size="sm" disabled={!data.hasMore} onClick={() => setOffset(data.offset + PAGE_SIZE)}>Next</Button>
                </span>
              </div>
            </>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Asked to stop"
          subtitle="Every request to be removed, newest first. If one of these was not your customer, tell us and we can add them back."
        />
        <div className="divide-y divide-hairline/70">
          {(withdrawals.data?.withdrawals || []).map((w) => (
            <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm sm:px-6">
              <div>
                <p className="font-mono text-xs">{w.phone}</p>
                <p className="text-[0.7rem] text-muted">{formatDateTime(w.createdAt)}</p>
              </div>
              <Badge tone={w.honouredAt ? 'verified' : 'rejected'}>{w.honouredAt ? 'added back' : 'removed'}</Badge>
            </div>
          ))}
          {!withdrawals.loading && (withdrawals.data?.withdrawals || []).length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted sm:px-6">Nobody has asked to be removed.</p>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

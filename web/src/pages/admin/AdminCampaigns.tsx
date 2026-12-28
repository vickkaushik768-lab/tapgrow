import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Card, Field, Input, Select, Skeleton, Textarea, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDate, formatDateTime } from '../../lib/api';
import { AdminPanel } from './shared';

/**
 * Campaigns, dry run only.
 *
 * The audience is counted before the message is written, split by what each customer actually agreed
 * to, because the number that matters is not how many numbers a shop has collected but how many it
 * may legally message. Nothing on this screen sends: there is no send button, and the only thing a
 * campaign can become in this phase is a draft with a preview.
 */

type Kind = 'festival' | 'birthday' | 'win_back' | 'loyalty';

const KINDS: { value: Kind; label: string; hint: string; occasion: string }[] = [
  { value: 'festival', label: 'Festival', hint: 'A greeting for a date on the calendar.', occasion: 'Diwali' },
  { value: 'birthday', label: 'Birthday', hint: 'Only customers who gave a day and month.', occasion: '' },
  { value: 'win_back', label: 'Win-back', hint: 'Someone who has not been back in a while.', occasion: '' },
  { value: 'loyalty', label: 'Loyalty', hint: 'A thank-you for coming back.', occasion: '' },
];

interface Audience {
  total: number;
  whatsappOnly: number;
  smsOnly: number;
  both: number;
  neither: number;
  removed: number;
  reachable: number;
  forKind: number;
  kindNeedsBirthday: boolean;
  winbackDays: number;
  lapsed: number;
  lapsedWithoutVisit: number;
  returning: number;
}

interface Recipient {
  id: string;
  name: string;
  phone: string;
  offerCode: string | null;
  rendered: string;
}

export default function AdminCampaigns() {
  const businesses = useApiData<{ businesses: any[] }>('/api/admin/businesses?limit=200');
  const [businessId, setBusinessId] = useState('');
  const [kind, setKind] = useState<Kind>('festival');
  // Null until the stored window has been read back from the server: a hard-coded 30 here would
  // overwrite a saved value on every reload.
  const [lapsedDays, setLapsedDays] = useState<string | null>(null);
  const [occasion, setOccasion] = useState('Diwali');
  const [name, setName] = useState('Diwali greeting');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<Audience | null>(null);
  const [preview, setPreview] = useState<{ count: number; recipients: Recipient[] } | null>(null);
  const [wallet, setWallet] = useState<{ balance: number; costPaise: number; balanceValuePaise: number; queued: number; blocked: number } | null>(null);
  const [topUp, setTopUp] = useState('50');
  const [queue, setQueue] = useState<{ queued: number; blocked: number; wouldSpendPaise: number; connected: boolean; rows: any[] } | null>(null);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [copiedRow, setCopiedRow] = useState<string | null>(null);
  const [markBusy, setMarkBusy] = useState<string | null>(null);
  const [audienceTick, setAudienceTick] = useState(0);
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [bodyTouched, setBodyTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const list = businesses.data?.businesses ?? [];
  const requestSeq = useRef(0);
  // A window belongs to a business: when the business changes, forget the field so the next read
  // comes from the server instead of carrying the previous business's number across.
  useEffect(() => {
    setLapsedDays(null);
  }, [businessId]);
  useEffect(() => {
    if (!businessId && list.length > 0) setBusinessId(list[0].id);
  }, [list, businessId]);

  // Count the audience whenever the business or the kind changes, before any message is written.
  useEffect(() => {
    if (!businessId) return;
    const myRequest = ++requestSeq.current;
    void (async () => {
      try {
        // With no window in state the request carries none, so the server answers with the stored
        // window and that window's counts. Once the field holds it, the request carries it.
        const window = lapsedDays === null ? '' : `&lapsedDays=${lapsedDays}`;
        const res = await api.get<{ audience: Audience; winbackDays: number }>(`/api/admin/campaigns/audience?businessId=${businessId}&kind=${kind}${window}`);
        const w = await api.get<{ wallet: any }>(`/api/admin/whatsapp/wallet?businessId=${businessId}`);
        if (myRequest !== requestSeq.current) return; // a newer request has already answered
        setAudience(res.audience);
        setWallet(w.wallet);
        if (lapsedDays === null) setLapsedDays(String(res.winbackDays));
      } catch {
        if (myRequest === requestSeq.current) setAudience(null);
      }
    })();
  }, [businessId, kind, lapsedDays, audienceTick]);

  // The blank box is where a bad message comes from, so the field opens with a suggestion for the
  // selected kind and occasion and the others are one click away. Typing takes it over.
  useEffect(() => {
    if (!businessId) return;
    let alive = true;
    void (async () => {
      try {
        const res = await api.get<{ suggestions: string[] }>(
          `/api/admin/campaigns/copy?businessId=${businessId}&kind=${kind}&occasion=${encodeURIComponent(occasion)}`,
        );
        if (!alive) return;
        setSuggestions(res.suggestions);
        if (!bodyTouched) setBody(res.suggestions[0] ?? '');
      } catch {
        if (alive) setSuggestions([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [businessId, kind, occasion, bodyTouched]);

  useEffect(() => {
    setPreview(null);
  }, [businessId, kind, body]);

  async function runPreview() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ count: number; recipients: Recipient[] }>('/api/admin/campaigns/preview', { businessId, kind, body, lapsedDays: Number(lapsedDays ?? 0) || undefined });
      setPreview(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not build the preview.');
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    setSaving(true);
    setError(null);
    try {
      const res = await api.post<{ campaign: { id: string } }>('/api/admin/campaigns', { businessId, kind, name, occasion: occasion.trim() || null, body });
      setCampaignId(res.campaign.id);
      toast.push('Draft saved. Nothing was sent.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the draft.');
    } finally {
      setSaving(false);
    }
  }

  async function saveWindow(days: number) {
    try {
      const res = await api.put<{ winbackDays: number }>('/api/admin/campaigns/settings', { businessId, winbackDays: days });
      // Take the server's value, not the typed one, so the field cannot disagree with what is stored.
      setLapsedDays(String(res.winbackDays));
      toast.push(`Win-back window saved: ${res.winbackDays} days.`, 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the win-back window.');
    }
  }

  async function queueNow() {
    setSaving(true);
    setError(null);
    try {
      let id = campaignId;
      if (!id) {
        const res = await api.post<{ campaign: { id: string } }>('/api/admin/campaigns', { businessId, kind, name, occasion: occasion.trim() || null, body });
        id = res.campaign.id;
        setCampaignId(id);
      }
      const res = await api.post<any>(`/api/admin/campaigns/${id}/queue`);
      setQueue(res);
      const w = await api.get<{ wallet: any }>(`/api/admin/whatsapp/wallet?businessId=${businessId}`);
      setWallet(w.wallet);
      toast.push(`Queued ${res.rows.length}: ${res.blocked} for you to send by hand. Nothing sent.`, 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not queue the campaign.');
    } finally {
      setSaving(false);
    }
  }

  /**
   * Copying is the delivery mechanism while TapGrow has no WhatsApp sending: the number first, then
   * the exact text, so one paste into the chat is all it takes.
   */
  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRow(key);
      window.setTimeout(() => setCopiedRow(null), 2000);
    } catch {
      setError('The browser would not let the page copy. Select the text and copy it by hand.');
    }
  }

  function copyRow(row: any) {
    return copy(`${row.phone}\n${row.rendered}`, row.id);
  }

  function copyAll() {
    if (!queue) return;
    return copy(queue.rows.map((r: any) => `${r.phone}\n${r.rendered}`).join('\n\n'), 'all');
  }

  async function toggleSent(row: any) {
    if (!campaignId) return;
    setMarkBusy(row.id);
    try {
      const res = await api.post<{ rows: any[] }>(`/api/admin/campaigns/${campaignId}/queue/${row.id}/marked-sent`, {
        sent: !row.markedSentAt,
      });
      setQueue((q) => (q ? { ...q, rows: res.rows } : q));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record that.');
    } finally {
      setMarkBusy(null);
    }
  }

  /**
   * A stop read off a reply on the operator's phone. It sets the customer's own flag, so every count
   * on this screen follows it; the audience is reloaded immediately rather than on the next visit.
   */
  async function stopRow(row: any) {
    if (!campaignId) return;
    setMarkBusy(row.id);
    try {
      const res = await api.post<{ rows: any[] }>(`/api/admin/campaigns/${campaignId}/queue/${row.id}/asked-to-stop`, {
        note: replyDraft[row.id] || '',
      });
      setQueue((q) => (q ? { ...q, rows: res.rows } : q));
      setAudienceTick((n) => n + 1);
      toast.push('Recorded as asked to stop. They are out of every count now.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record that.');
    } finally {
      setMarkBusy(null);
    }
  }

  async function saveReply(row: any) {
    if (!campaignId) return;
    const note = (replyDraft[row.id] ?? '').trim();
    setMarkBusy(row.id);
    try {
      const res = await api.post<{ rows: any[] }>(`/api/admin/campaigns/${campaignId}/queue/${row.id}/reply`, { note });
      setQueue((q) => (q ? { ...q, rows: res.rows } : q));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save that note.');
    } finally {
      setMarkBusy(null);
    }
  }

  async function addMessages() {
    const messages = Number(topUp);
    if (!Number.isInteger(messages) || messages === 0) return;
    try {
      const res = await api.post<{ wallet: any }>('/api/admin/whatsapp/wallet', { businessId, messages });
      setWallet(res.wallet);
      toast.push(`${messages} messages added.`, 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the balance.');
    }
  }

  const split = useMemo(() => {
    if (!audience) return [];
    return [
      { label: 'WhatsApp only', value: audience.whatsappOnly },
      { label: 'SMS only', value: audience.smsOnly },
      { label: 'Both', value: audience.both },
      { label: 'Neither', value: audience.neither },
      { label: 'Asked to stop', value: audience.removed },
    ];
  }, [audience]);

  return (
    <AdminPanel
      title="Campaigns"
      subtitle="TapGrow does not send these. You write the campaign, queue it, then send each message from your own WhatsApp."
    >
      {businesses.loading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business">
              <Select value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
                {list.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Kind">
              <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </Select>
            </Field>
          </div>

          {/* The audience, before the message: what the shop collected, and what it may use. */}
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-display text-xl leading-tight">The audience</p>
                <p className="mt-1 text-sm text-muted">
                  One number for this campaign, one picture of the business behind it.
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-3xl leading-none">{audience ? audience.forKind : '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">this campaign reaches</p>
              </div>
            </div>
            <p className="mt-5 text-[10px] uppercase tracking-[0.12em] text-muted">Everyone captured, by what each one ticked</p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-xl border border-hairline bg-white px-3 py-2">
                <p className="font-display text-xl leading-none">{audience?.total ?? '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">captured</p>
              </div>
              {split.map((s) => (
                <div key={s.label} className="rounded-xl border border-hairline bg-white px-3 py-2">
                  <p className="font-display text-xl leading-none">{s.value}</p>
                  <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">{s.label}</p>
                </div>
              ))}
            </div>
            {kind === 'win_back' ? (
              <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-hairline bg-white px-3 py-3">
                <Field label="Lapsed after" hint="Days since the last recorded visit.">
                  <Input
                    value={lapsedDays ?? ''}
                    onChange={(e) => setLapsedDays(e.target.value)}
                    className="w-24"
                    aria-label="Win-back window in days"
                  />
                </Field>
                <Button size="sm" variant="secondary" onClick={() => void saveWindow(Number(lapsedDays ?? 0))}>Save window</Button>
                <p className="text-xs text-muted">
                  {audience ? `${audience.lapsed} of ${audience.reachable} reachable customers have not been back in ${lapsedDays ?? audience.winbackDays} days.` : ''}
                </p>
              </div>
            ) : null}

            {kind === 'win_back' && audience && audience.lapsedWithoutVisit > 0 ? (
              <p className="mt-3 rounded-xl bg-sand/60 px-3 py-2 text-xs text-muted">
                {audience.lapsedWithoutVisit} of those {audience.lapsed} have no recorded visit at all. They count as lapsed from when
                they were added, and they are the weakest case for a win-back: there is no evidence they ever came in.
              </p>
            ) : null}

            {kind === 'loyalty' && audience ? (
              <p className="mt-3 rounded-xl bg-sand/60 px-3 py-2 text-xs text-muted">
                {audience.returning} of {audience.reachable} reachable customers have been captured more than once, which is the only
                evidence of a return this product records.
              </p>
            ) : null}

            {/* One figure for the business, one for this campaign, and never the same label on both:
                the big number is what this campaign reaches, and the reachable total is stated once
                here in words so nobody has to subtract one from the other. */}
            {audience ? (
              <p className="mt-3 text-xs text-muted">
                {audience.total} captured, {audience.reachable} can be messaged on WhatsApp at all
                {audience.total > audience.reachable ? ' (the rest ticked nothing, ticked SMS only, or asked to stop)' : ''}.
                {' '}
                {audience.reachable === 0
                  ? 'Nobody is reachable yet'
                  : audience.forKind === audience.reachable
                    ? `This campaign reaches all ${audience.reachable} of them`
                    : `This campaign reaches ${audience.forKind} of those ${audience.reachable}`}
                {kind === 'birthday' ? ', because it needs a birthday' : ''}
                {kind === 'win_back' ? `, because only they have been away longer than ${lapsedDays ?? audience.winbackDays} days` : ''}
                {kind === 'loyalty' ? ', because only they have been captured more than once' : ''}.
              </p>
            ) : null}
          </Card>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Campaign name">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Diwali greeting" />
            </Field>
            <Field label="Occasion" hint="Free text, shown on the campaign only.">
              <Input value={occasion} onChange={(e) => setOccasion(e.target.value)} placeholder="Diwali" />
            </Field>
          </div>

          <Field
            label="Message"
            hint="Variables: {{name}}, {{business}}, {{offer}}, {{birthday}}. Only what the customer data can fill."
          >
            <Textarea
              rows={4}
              value={body}
              onChange={(e) => { setBodyTouched(true); setBody(e.target.value); }}
            />
          </Field>

          {suggestions.length > 0 ? (
            <div className="rounded-xl border border-hairline bg-white p-3">
              <p className="text-[10px] uppercase tracking-[0.12em] text-muted">
                Suggested copy for this kind and occasion
              </p>
              <div className="mt-2 space-y-1.5">
                {suggestions.map((s, i) => (
                  <button
                    key={`${i}-${s.slice(0, 24)}`}
                    type="button"
                    onClick={() => { setBodyTouched(true); setBody(s); }}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition ${
                      body === s ? 'border-champagne bg-sand/60' : 'border-hairline hover:bg-sand/40'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">
                Pick one and edit it. Nothing is saved until you save the draft, and nothing is sent.
              </p>
            </div>
          ) : null}

          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-display text-xl leading-tight">Message balance</p>
                <p className="mt-1 text-sm text-muted">
                  Bought as messages, not rupees, so a later price change cannot rewrite what was already bought.
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-3xl leading-none">{wallet ? wallet.balance : '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">messages left</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border border-hairline bg-white px-3 py-2">
                <p className="font-display text-xl leading-none">{wallet ? `₹${(wallet.costPaise / 100).toFixed(2)}` : '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">per message</p>
              </div>
              <div className="rounded-xl border border-hairline bg-white px-3 py-2">
                <p className="font-display text-xl leading-none">{wallet ? `₹${(wallet.balanceValuePaise / 100).toFixed(2)}` : '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">balance value</p>
              </div>
              <div className="rounded-xl border border-hairline bg-white px-3 py-2">
                <p className="font-display text-xl leading-none">{audience && wallet ? `₹${((audience.forKind * wallet.costPaise) / 100).toFixed(2)}` : '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">this campaign would use</p>
              </div>
              <div className="rounded-xl border border-hairline bg-white px-3 py-2">
                <p className="font-display text-xl leading-none">{wallet ? `${wallet.queued} / ${wallet.blocked}` : '—'}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">queued / blocked</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Input value={topUp} onChange={(e) => setTopUp(e.target.value)} className="w-24" aria-label="Messages to add" />
              <Button variant="secondary" size="sm" onClick={() => void addMessages()}>Add messages</Button>
              <span className="text-xs text-muted">Admin top-up. A negative number takes messages away.</span>
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => void runPreview()} loading={busy}>Preview audience and message</Button>
            <Button onClick={() => void saveDraft()} loading={saving}>Save draft</Button>
            <Button variant="secondary" onClick={() => void queueNow()} loading={saving}>Queue this campaign</Button>
            <span className="text-xs text-muted">Nothing is sent. A queue row is a record of an intended send, not a send.</span>
          </div>

          {queue ? (
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-display text-xl leading-tight">Queue</p>
                  <p className="mt-1 text-sm text-muted">
                    {queue.rows.length} message{queue.rows.length === 1 ? '' : 's'} in this queue
                    {queue.blocked
                      ? `: ${queue.blocked} for you to send by hand, because TapGrow cannot send${queue.connected ? '' : ' (this business is not connected)'}.`
                      : '.'}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void copyAll()}>
                  {copiedRow === 'all' ? 'Copied the list' : `Copy all ${queue.rows.length}`}
                </Button>
              </div>

              {/* The honest line. A cafe owner told "it sends automatically" when it does not is the
                  one thing that costs the sale, so the screen says who sends and why. */}
              <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                <strong>You send these, not TapGrow.</strong> Sending needs a Meta Business account with
                WhatsApp Business Platform access and money for per-message charges, and neither is set up
                yet. Tap one Copy, open WhatsApp on your phone, tap the number and paste: the number comes
                first, then the exact text. Replies come to the phone that sent them and are not recorded
                here, so when someone answers, write it on the row, and if they ask you to stop, mark it:
                that takes them out of every count on this screen.
              </div>

              <ul className="mt-4 divide-y divide-hairline/70">
                {queue.rows.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <div className="min-w-0 w-full flex-1">
                      <p className="font-mono text-xs">{r.phone}</p>
                      <p className="mt-1 text-sm text-ink/80">{r.rendered}</p>
                      {r.reason ? <p className="mt-1 text-xs text-muted">{r.reason}</p> : null}
                      {r.markedSentAt ? (
                        <p className="mt-1 text-xs text-emerald-700">
                          You marked this sent {formatDateTime(r.markedSentAt)}. Your own note, not proof TapGrow sent it.
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={r.status === 'queued' ? 'active' : 'neutral'}>{r.status === 'queued' ? 'ready' : 'by hand'}</Badge>
                        {r.stopped ? <Badge tone="neutral">asked to stop</Badge> : null}
                        <Button variant="secondary" size="sm" onClick={() => void copyRow(r)}>
                          {copiedRow === r.id ? 'Copied' : 'Copy'}
                        </Button>
                        <Button
                          variant={r.markedSentAt ? 'ghost' : 'secondary'}
                          size="sm"
                          loading={markBusy === r.id}
                          onClick={() => void toggleSent(r)}
                        >
                          {r.markedSentAt ? 'Undo sent' : 'Mark sent'}
                        </Button>
                        {r.stopped ? null : (
                          <Button variant="ghost" size="sm" loading={markBusy === r.id} onClick={() => void stopRow(r)}>
                            They asked to stop
                          </Button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          className="input h-8 w-40 text-xs"
                          placeholder="They replied…"
                          value={replyDraft[r.id] ?? r.replyNote ?? ''}
                          onChange={(e) => setReplyDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void saveReply(r);
                            }
                          }}
                        />
                        <Button variant="ghost" size="sm" onClick={() => void saveReply(r)}>
                          Save note
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">
                A tick here is your record of what you sent. Nothing is transmitted by TapGrow, and nothing
                is claimed on your behalf.
              </p>
            </Card>
          ) : null}

          {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

          {preview ? (
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-display text-xl leading-tight">What each of them would read</p>
                  <p className="mt-1 text-sm text-muted">
                    {preview.count} message{preview.count === 1 ? '' : 's'} on WhatsApp{preview.count > preview.recipients.length ? `, first ${preview.recipients.length} shown` : ''}.
                  </p>
                </div>
                <Badge tone="neutral">dry run</Badge>
              </div>
              {preview.recipients.length === 0 ? (
                <p className="mt-4 rounded-xl bg-sand/50 px-3 py-6 text-center text-sm text-muted">
                  Nobody in this business can be messaged for this kind yet. That is consent working, not an error.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-hairline/70">
                  {preview.recipients.slice(0, 25).map((r) => (
                    <li key={r.id} className="py-3">
                      <p className="text-sm font-medium">{r.name} <span className="font-mono text-xs text-muted">{r.phone}</span></p>
                      <p className="mt-1 rounded-lg bg-white px-3 py-2 text-sm text-ink/80">{r.rendered}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </div>
      )}
    </AdminPanel>
  );
}

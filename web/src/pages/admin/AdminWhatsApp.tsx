import React, { useState } from 'react';
import { Badge, Button, Field, Input, Select, Skeleton, Textarea, useToast } from '../../components/ui';
import { useApiData } from '../../lib/auth';
import { api, ApiError, formatDateTime } from '../../lib/api';
import { AdminPanel } from './shared';

/**
 * The connection screen.
 *
 * Every business sends from its own WhatsApp number, and a number can only send once it is registered
 * on the WhatsApp Business Platform with at least one approved message template. Automating WhatsApp
 * Web on a business number gets that number banned, so this is not a shortcut to skip: a business
 * without a connection cannot send, and the screen says so instead of offering a send that will fail.
 */

type Status = 'not_connected' | 'pending' | 'connected' | 'failed';
type TemplateStatus = 'none' | 'submitted' | 'approved' | 'rejected';

interface Row {
  businessId: string;
  name: string;
  category: string;
  isDemo: boolean;
  connection: null | {
    id: string;
    number: string | null;
    displayName: string | null;
    wabaId: string | null;
    phoneNumberId: string | null;
    status: Status;
    templateStatus: TemplateStatus;
    lastError: string | null;
    note: string | null;
    connectedAt: string | null;
    statusChangedAt: string;
  };
}

interface Data {
  connections: Row[];
  summary: { businesses: number; connected: number; pending: number; failed: number; notConnected: number; templatesApproved: number };
  statuses: Status[];
  templateStatuses: TemplateStatus[];
}

const STATUS_LABEL: Record<Status, string> = {
  not_connected: 'Not connected',
  pending: 'Pending',
  connected: 'Connected',
  failed: 'Failed',
};

const TEMPLATE_LABEL: Record<TemplateStatus, string> = {
  none: 'No templates',
  submitted: 'Submitted to Meta',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** What the person operating this has to do next, in the order Meta requires it. */
function nextStep(row: Row): string {
  const c = row.connection;
  if (!c || c.status === 'not_connected') return 'Take the business’s WhatsApp number and start the Meta Business verification.';
  if (c.status === 'failed') return 'Read the last error, fix it on the Meta side, then set the status back to pending.';
  if (c.status === 'pending') {
    if (c.templateStatus === 'none') return 'Submit the message templates for approval.';
    if (c.templateStatus === 'submitted') return 'Waiting on Meta to approve the templates.';
    if (c.templateStatus === 'rejected') return 'Meta rejected the templates. Rewrite them and submit again.';
    return 'Templates approved. Mark the connection connected.';
  }
  return 'Nothing to do. This business can send.';
}

export default function AdminWhatsApp() {
  const { data, loading, reload } = useApiData<Data>('/api/admin/whatsapp');
  const [editing, setEditing] = useState<Row | null>(null);
  const toast = useToast();

  return (
    <AdminPanel
      title="WhatsApp connections"
      subtitle="One number per business, registered on the WhatsApp Business Platform. A business that is not connected cannot send."
    >
      {loading || !data ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Businesses', value: data.summary.businesses },
              { label: 'Connected', value: data.summary.connected },
              { label: 'Pending', value: data.summary.pending },
              { label: 'Failed', value: data.summary.failed },
              { label: 'Not connected', value: data.summary.notConnected },
              { label: 'Templates approved', value: data.summary.templatesApproved },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-hairline bg-white px-3 py-3">
                <p className="font-display text-2xl leading-none">{s.value}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">{s.label}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="table-base min-w-[860px]">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Number</th>
                  <th>Connection</th>
                  <th>Templates</th>
                  <th>Last change</th>
                  <th>Next step</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.connections.map((row) => {
                  const c = row.connection;
                  const status: Status = c?.status ?? 'not_connected';
                  return (
                    <tr key={row.businessId}>
                      <td>
                        <p className="font-medium">{row.name}</p>
                        <p className="text-xs text-muted">{row.category}{row.isDemo ? ' · demo' : ''}</p>
                      </td>
                      <td className="font-mono text-xs">{c?.number ? `+${c.number}` : '—'}</td>
                      <td><Badge tone={status === 'connected' ? 'active' : status === 'failed' ? 'danger' : 'neutral'}>{STATUS_LABEL[status]}</Badge></td>
                      <td className="text-xs">{TEMPLATE_LABEL[c?.templateStatus ?? 'none']}</td>
                      <td className="text-xs text-muted">{c ? formatDateTime(c.statusChangedAt) : '—'}</td>
                      <td className="max-w-[280px] text-xs text-muted">{nextStep(row)}</td>
                      <td className="text-right">
                        <Button size="sm" variant="secondary" onClick={() => setEditing(row)}>Edit</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-hairline bg-sand/40 p-4 text-sm text-muted">
            Sending from a business number needs that number registered on the WhatsApp Business Platform with approved
            templates. Automating WhatsApp Web on a business number gets it banned, so a business that has not connected
            is a business that cannot send.
          </div>
        </div>
      )}

      {editing ? (
        <EditConnection
          row={editing}
          statuses={data?.statuses ?? ['not_connected', 'pending', 'connected', 'failed']}
          templateStatuses={data?.templateStatuses ?? ['none', 'submitted', 'approved', 'rejected']}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
            toast.push('Connection updated.', 'success');
          }}
        />
      ) : null}
    </AdminPanel>
  );
}

function EditConnection({
  row,
  statuses,
  templateStatuses,
  onClose,
  onSaved,
}: {
  row: Row;
  statuses: Status[];
  templateStatuses: TemplateStatus[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const c = row.connection;
  const [number, setNumber] = useState(c?.number ?? '');
  const [displayName, setDisplayName] = useState(c?.displayName ?? '');
  const [wabaId, setWabaId] = useState(c?.wabaId ?? '');
  const [phoneNumberId, setPhoneNumberId] = useState(c?.phoneNumberId ?? '');
  const [status, setStatus] = useState<Status>(c?.status ?? 'not_connected');
  const [templateStatus, setTemplateStatus] = useState<TemplateStatus>(c?.templateStatus ?? 'none');
  const [note, setNote] = useState(c?.note ?? '');
  const [lastError, setLastError] = useState(c?.lastError ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.put(`/api/admin/whatsapp/${row.businessId}`, {
        number: number.trim() || null,
        displayName: displayName.trim() || null,
        wabaId: wabaId.trim() || null,
        phoneNumberId: phoneNumberId.trim() || null,
        status,
        templateStatus,
        note: note.trim() || null,
        lastError: lastError.trim() || null,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-lift sm:rounded-2xl sm:p-6">
        <h2 className="font-display text-xl">{row.name}</h2>
        <p className="mt-1 text-sm text-muted">The number this business sends from, and where the Meta registration stands.</p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="WhatsApp number" hint="Country code, digits only.">
            <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="919876543210" />
          </Field>
          <Field label="Display name on WhatsApp">
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Chai Junction" />
          </Field>
          <Field label="WABA ID" hint="Meta's WhatsApp Business Account id.">
            <Input value={wabaId} onChange={(e) => setWabaId(e.target.value)} placeholder="102345678901234" />
          </Field>
          <Field label="Phone number ID" hint="The Cloud API id for this number.">
            <Input value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} placeholder="123456789012345" />
          </Field>
          <Field label="Connection status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              {statuses.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </Select>
          </Field>
          <Field label="Template approval">
            <Select value={templateStatus} onChange={(e) => setTemplateStatus(e.target.value as TemplateStatus)}>
              {templateStatuses.map((s) => <option key={s} value={s}>{TEMPLATE_LABEL[s]}</option>)}
            </Select>
          </Field>
        </div>

        <div className="mt-4 grid gap-4">
          <Field label="Last error from Meta" hint="Shown to whoever works the connection next.">
            <Input value={lastError} onChange={(e) => setLastError(e.target.value)} placeholder="Template rejected: promotional wording" />
          </Field>
          <Field label="Note">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Spoke to the owner on the phone; verification pending." />
          </Field>
        </div>

        {status === 'connected' && (!number.trim() || templateStatus !== 'approved') ? (
          <p className="mt-4 rounded-xl bg-sand/60 px-3 py-2 text-xs text-muted">
            A connection cannot be marked connected until the number is filled in and at least one template is approved.
          </p>
        ) : null}
        {error ? <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} loading={busy}>Save connection</Button>
        </div>
      </div>
    </div>
  );
}

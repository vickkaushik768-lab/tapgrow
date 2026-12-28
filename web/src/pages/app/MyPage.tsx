import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { MenuPhotos } from '../../components/MenuPhotos';
import { OfferSettings } from '../../components/OfferSettings';
import { Alert, Badge, Button, Card, CardHeader, Skeleton, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError } from '../../lib/api';

/**
 * The page screen owns what is page-level: whether it is published, its colour, the offer, the menu
 * photographs, and which destinations show and in what order. The business's own facts — name,
 * category, description, logo, address, phone, links, cover, hours — live on Business Details only,
 * because two forms editing one record is how a shopkeeper saves the wrong one.
 */
export default function MyPage() {
  const { current, reload } = useBusiness();
  const { data, loading, reload: reloadDetail } = useApiData<any>(current ? `/api/businesses/${current.id}` : null, [current?.id]);
  const [busy, setBusy] = useState(false);
  const [accentBusy, setAccentBusy] = useState(false);
  const [accentDraft, setAccentDraft] = useState('#4a2545');
  const [destBusy, setDestBusy] = useState<string | null>(null);
  const toast = useToast();

  if (!current) return null;
  if (loading || !data) return <Skeleton className="h-80 w-full" />;

  const b = data.business;
  const destinations: any[] = data.destinations || [];

  async function togglePublish() {
    setBusy(true);
    try {
      await api.post(`/api/businesses/${current!.id}/publish`, { published: !data.page.published });
      toast.push(data.page.published ? 'Page unpublished.' : 'Page published.', 'success');
      reloadDetail();
      await reload();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not change publication.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function patchDestination(id: string, body: Record<string, unknown>, key: string) {
    setDestBusy(key);
    try {
      await api.patch(`/api/businesses/${current!.id}/destinations/${id}`, body);
      reloadDetail();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not change that link.', 'error');
    } finally {
      setDestBusy(null);
    }
  }

  /** Positions are rewritten from the two rows being swapped, so a stale pair still lands in order. */
  async function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= destinations.length) return;
    const here = destinations[index];
    const there = destinations[target];
    setDestBusy(`move-${here.id}`);
    try {
      await api.patch(`/api/businesses/${current!.id}/destinations/${here.id}`, { position: target });
      await api.patch(`/api/businesses/${current!.id}/destinations/${there.id}`, { position: index });
      reloadDetail();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not reorder the links.', 'error');
    } finally {
      setDestBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">My digital page</p>
          <h1 className="mt-1 font-display text-3xl">What customers see</h1>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={data.page.published ? 'active' : 'neutral'}>{data.page.published ? 'published' : 'draft'}</Badge>
          <a href={`/b/${b.slug}`} target="_blank" rel="noreferrer"><Button variant="secondary" size="sm">Preview</Button></a>
          <Button size="sm" loading={busy} onClick={togglePublish}>{data.page.published ? 'Unpublish' : 'Publish'}</Button>
        </div>
      </div>

      {!data.entitlement.entitled ? (
        <Alert tone="danger" title="Editing is locked" action={<Link to="/app/subscription"><Button size="sm" variant="danger">Renew</Button></Link>}>
          {data.entitlement.reason} Your public page stays live where possible.
        </Alert>
      ) : null}

      <Card className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <div className="min-w-0">
          <p className="font-display text-xl leading-tight">Name, logo, address and links</p>
          <p className="mt-1 text-sm text-muted">
            Your name, category, description, logo, address, phone, links, cover image and opening hours are edited in
            Business Details, so there is one place to change them.
          </p>
        </div>
        <Link to="/app/details"><Button variant="secondary" size="sm">Open Business Details</Button></Link>
      </Card>

      <Card>
        <CardHeader
          title="Page colour"
          subtitle="Your public page takes its colour from your cover photograph. Pick one here to use your own instead."
        />
        <div className="flex flex-wrap items-center gap-3 px-5 pb-6 sm:px-6">
          <input
            type="color"
            aria-label="Page colour"
            value={accentDraft}
            onChange={(e) => setAccentDraft(e.target.value)}
            className="h-11 w-16 cursor-pointer rounded-lg border border-hairline bg-white p-1"
          />
          <Button
            size="sm"
            loading={accentBusy}
            onClick={async () => {
              setAccentBusy(true);
              try {
                await api.patch(`/api/businesses/${current!.id}`, { themeAccent: accentDraft });
                toast.push('Page colour saved.', 'success');
                reloadDetail();
              } catch (err) {
                toast.push(err instanceof ApiError ? err.message : 'Could not save that colour.', 'error');
              } finally {
                setAccentBusy(false);
              }
            }}
          >
            Save colour
          </Button>
          <button
            type="button"
            onClick={async () => {
              setAccentBusy(true);
              try {
                await api.patch(`/api/businesses/${current!.id}`, { themeAccent: null });
                toast.push('Back to the colour from your photograph.', 'success');
                reloadDetail();
              } catch (err) {
                toast.push(err instanceof ApiError ? err.message : 'Could not reset that.', 'error');
              } finally {
                setAccentBusy(false);
              }
            }}
            className="text-xs text-muted underline underline-offset-4"
          >
            Use my photograph&apos;s colour
          </button>
        </div>
      </Card>

      <OfferSettings
        businessId={current.id}
        value={data.captureOffer || { enabled: false, percent: 20 }}
        disabled={!data.entitlement.entitled}
        onChange={() => {
          reloadDetail();
        }}
      />

      <MenuPhotos
        businessId={current.id}
        images={data.menuImages || []}
        disabled={!data.entitlement.entitled}
        onChange={() => {
          reloadDetail();
        }}
      />

      <Card>
        <CardHeader
          title="Links on your page"
          subtitle="Built from the links in Business Details. Hide one to take it off the page; the arrows change the order customers see."
        />
        <div className="divide-y divide-hairline/70">
          {destinations.map((d: any, index: number) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{d.label}</p>
                <p className="truncate text-xs text-muted">{d.url}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={`Move ${d.label} up`}
                  disabled={index === 0 || destBusy !== null}
                  onClick={() => void move(index, -1)}
                  className="rounded-lg border border-hairline px-2 py-1 text-xs text-ink disabled:opacity-40"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`Move ${d.label} down`}
                  disabled={index === destinations.length - 1 || destBusy !== null}
                  onClick={() => void move(index, 1)}
                  className="rounded-lg border border-hairline px-2 py-1 text-xs text-ink disabled:opacity-40"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => void patchDestination(d.id, { enabled: !d.enabled }, d.id)}
                  disabled={destBusy !== null}
                  className="ml-1 rounded-lg border border-hairline px-2.5 py-1 text-xs font-medium text-ink disabled:opacity-40"
                >
                  {d.enabled ? 'Hide' : 'Show'}
                </button>
                <Badge tone={d.enabled ? 'active' : 'neutral'}>{d.enabled ? 'visible' : 'hidden'}</Badge>
              </div>
            </div>
          ))}
          {destinations.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted">
              No links yet. Add them in <Link to="/app/details" className="underline underline-offset-4">Business Details</Link>.
            </p>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

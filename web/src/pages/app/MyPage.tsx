import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BusinessForm, type BusinessFormValues } from '../../components/BusinessForm';
import { MenuPhotos } from '../../components/MenuPhotos';
import { OfferSettings } from '../../components/OfferSettings';
import { Alert, Badge, Button, Card, CardHeader, Skeleton, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, ApiError } from '../../lib/api';

export default function MyPage() {
  const { current, reload } = useBusiness();
  const { data, loading, reload: reloadDetail } = useApiData<any>(current ? `/api/businesses/${current.id}` : null, [current?.id]);
  const [busy, setBusy] = useState(false);
  const [accentBusy, setAccentBusy] = useState(false);
  const [accentDraft, setAccentDraft] = useState('#4a2545');
  const toast = useToast();

  if (!current) return null;
  if (loading || !data) return <Skeleton className="h-80 w-full" />;

  const b = data.business;
  const initial: BusinessFormValues = {
    name: b.name, category: b.category, description: b.description || '', logoUrl: b.logoUrl || '',
    address: b.address || '', phone: b.phone || '', websiteUrl: b.websiteUrl || '', instagramUrl: b.instagramUrl || '',
    facebookUrl: b.facebookUrl || '', youtubeUrl: b.youtubeUrl || '', whatsappNumber: b.whatsappNumber || '',
    googleReviewUrl: b.googleReviewUrl || '', menuUrl: b.menuUrl || '',
    coverImageUrl: b.coverImageUrl || '', mapsUrl: b.mapsUrl || '',
    openingHours: b.openingHours && b.openingHours.length
      ? b.openingHours
      : [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '21:00', closed: false })),
  };

  async function save(values: BusinessFormValues) {
    const payload = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === '' ? null : v]));
    await api.patch(`/api/businesses/${current!.id}`, payload);
    toast.push('Page updated.', 'success');
    reloadDetail();
    await reload();
  }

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

      <Card className="p-6 sm:p-8">
        <BusinessForm
          initial={initial}
          submitLabel="Save changes"
          onSubmit={save}
          onLogoUploaded={async (url) => {
            await api.patch(`/api/businesses/${current!.id}`, { logoUrl: url });
            reloadDetail();
            await reload();
          }}
        />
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
        <CardHeader title="Destinations on your page" subtitle="Generated from the links above, in the order customers see them." />
        <div className="divide-y divide-hairline/70">
          {data.destinations.map((d: any) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
              <div className="min-w-0">
                <p className="font-medium">{d.label}</p>
                <p className="truncate text-xs text-muted">{d.url}</p>
              </div>
              <Badge tone={d.enabled ? 'active' : 'neutral'}>{d.enabled ? 'visible' : 'hidden'}</Badge>
            </div>
          ))}
          {data.destinations.length === 0 ? <p className="px-5 py-6 text-sm text-muted">No destinations yet. Add a link above.</p> : null}
        </div>
      </Card>
    </div>
  );
}

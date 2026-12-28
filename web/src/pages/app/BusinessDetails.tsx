import React from 'react';
import { BusinessForm, type BusinessFormValues } from '../../components/BusinessForm';
import { Alert, Card, Skeleton, useToast } from '../../components/ui';
import { useBusiness } from '../../components/Layout';
import { useApiData } from '../../lib/auth';
import { api, formatDate } from '../../lib/api';

export default function BusinessDetails() {
  const { current, reload } = useBusiness();
  const { data, loading, reload: reloadDetail } = useApiData<any>(current ? `/api/businesses/${current.id}` : null, [current?.id]);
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
    toast.push('Business details saved.', 'success');
    reloadDetail();
    await reload();
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Business details</p>
        <h1 className="mt-1 font-display text-3xl">The facts behind the page</h1>
        <p className="mt-2 text-sm text-muted">Created {formatDate(b.createdAt)} · QR {data.qr?.code} · {b.published ? 'published' : 'not published'}</p>
      </div>
      {!data.entitlement.entitled ? <Alert tone="danger">{data.entitlement.reason}</Alert> : null}
      <Card className="p-6 sm:p-8">
        <BusinessForm
          initial={initial}
          submitLabel="Save details"
          onSubmit={save}
          stickySave
          onLogoUploaded={async (url) => {
            await api.patch(`/api/businesses/${current!.id}`, { logoUrl: url });
            reloadDetail();
            await reload();
          }}
        />
      </Card>
    </div>
  );
}

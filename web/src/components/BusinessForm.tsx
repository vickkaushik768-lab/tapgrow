import React, { useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { Alert, Button, Field, Input, Select, Textarea, useToast } from './ui';
import { CATEGORY_LABELS } from '../lib/api';

export interface BusinessFormValues {
  name: string;
  category: string;
  description: string;
  logoUrl: string;
  address: string;
  phone: string;
  websiteUrl: string;
  instagramUrl: string;
  facebookUrl: string;
  youtubeUrl: string;
  whatsappNumber: string;
  googleReviewUrl: string;
  menuUrl: string;
}

export const emptyBusiness: BusinessFormValues = {
  name: '', category: 'cafe', description: '', logoUrl: '', address: '', phone: '',
  websiteUrl: '', instagramUrl: '', facebookUrl: '', youtubeUrl: '', whatsappNumber: '', googleReviewUrl: '', menuUrl: '',
};

const fields: { key: keyof BusinessFormValues; label: string; placeholder: string; hint?: string; required?: boolean }[] = [
  { key: 'googleReviewUrl', label: 'Google review link', placeholder: 'https://g.page/r/your-business/review', hint: 'From your Google Business Profile. The button opens the real review flow.' },
  { key: 'instagramUrl', label: 'Instagram profile', placeholder: 'https://instagram.com/yourbusiness' },
  { key: 'whatsappNumber', label: 'WhatsApp number', placeholder: '919876543210', hint: 'Country code, digits only.' },
  { key: 'websiteUrl', label: 'Website', placeholder: 'https://yourbusiness.in' },
  { key: 'menuUrl', label: 'Menu or catalogue', placeholder: 'https://yourbusiness.in/menu' },
  { key: 'facebookUrl', label: 'Facebook page', placeholder: 'https://facebook.com/yourbusiness' },
  { key: 'youtubeUrl', label: 'YouTube channel', placeholder: 'https://youtube.com/@yourbusiness' },
];

export function BusinessForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: BusinessFormValues;
  submitLabel: string;
  onSubmit: (values: BusinessFormValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<BusinessFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const set = (key: keyof BusinessFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  async function uploadLogo(file: File) {
    if (file.size > 512 * 1024) {
      setError('That logo is larger than 512 KB. Please upload a smaller image.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.readAsDataURL(file);
      });
      const res = await api.post<{ url: string }>('/api/uploads/logo', { dataUrl });
      setValues((v) => ({ ...v, logoUrl: res.url }));
      toast.push('Logo uploaded.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not upload that logo.');
    } finally {
      setUploading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cleaned: BusinessFormValues = { ...values };
      (Object.keys(cleaned) as (keyof BusinessFormValues)[]).forEach((k) => {
        if (typeof cleaned[k] === 'string') cleaned[k] = (cleaned[k] as string).trim();
      });
      await onSubmit(cleaned);
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) {
        setError(err.details.map((d: any) => d.message).join(' '));
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not save those details.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Business name" required>
          <Input value={values.name} onChange={set('name')} placeholder="Royal Cafe" required />
        </Field>
        <Field label="Category" required>
          <Select value={values.category} onChange={set('category')}>
            {Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
      </div>

      <Field label="Description" hint="Two or three lines about the business. Shown at the top of your page.">
        <Textarea value={values.description} onChange={set('description')} placeholder="A slow-brew coffee room in the heart of Patna." maxLength={1200} />
      </Field>

      <div>
        <p className="label">Logo</p>
        <div className="flex items-center gap-4">
          {values.logoUrl ? (
            <img src={values.logoUrl} alt="Business logo" className="h-16 w-16 rounded-xl border border-hairline object-cover" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-hairline text-xs text-muted">No logo</div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
              {values.logoUrl ? 'Replace logo' : 'Upload logo'}
            </Button>
            {values.logoUrl ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setValues((v) => ({ ...v, logoUrl: '' }))}>Remove</Button>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadLogo(file);
              e.target.value = '';
            }}
          />
        </div>
        <p className="mt-1.5 text-xs text-muted">PNG, JPEG or WebP, up to 512 KB.</p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Address"><Input value={values.address} onChange={set('address')} placeholder="12 Boring Road, Patna, Bihar 800001" /></Field>
        <Field label="Phone"><Input value={values.phone} onChange={set('phone')} placeholder="+91 98765 43210" /></Field>
      </div>

      <div className="rounded-xl border border-hairline bg-sand/40 p-4">
        <p className="text-sm font-medium">Your destinations</p>
        <p className="mt-1 text-xs text-muted">At least one link is needed so the page has something to offer. Every link is validated before it goes live.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {fields.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              <Input value={values[f.key]} onChange={set(f.key)} placeholder={f.placeholder} />
            </Field>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-3 pt-2">
        {onCancel ? <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button> : null}
        <Button type="submit" loading={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

import React, { useEffect, useId, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { downscaleImage } from '../lib/image';
import { Alert, Button, Field, Input, Select, Spinner, Textarea, useToast } from './ui';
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
  coverImageUrl: string;
  mapsUrl: string;
  openingHours: { day: number; open: string; close: string; closed: boolean }[];
}

export const emptyBusiness: BusinessFormValues = {
  name: '', category: 'cafe', description: '', logoUrl: '', address: '', phone: '',
  websiteUrl: '', instagramUrl: '', facebookUrl: '', youtubeUrl: '', whatsappNumber: '', googleReviewUrl: '', menuUrl: '',
  coverImageUrl: '', mapsUrl: '',
  openingHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '21:00', closed: false })),
};

type StringKey = { [K in keyof BusinessFormValues]: BusinessFormValues[K] extends string ? K : never }[keyof BusinessFormValues];

const fields: { key: StringKey; label: string; placeholder: string; hint?: string; required?: boolean }[] = [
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
  onLogoUploaded,
  stickySave,
}: {
  initial: BusinessFormValues;
  submitLabel: string;
  onSubmit: (values: BusinessFormValues) => Promise<void>;
  onCancel?: () => void;
  /** Called as soon as a logo upload succeeds (or is removed), so the dashboard can persist it. */
  onLogoUploaded?: (url: string | null) => void | Promise<void>;
  /** Keep the save button on screen while the form is long, so it never sits 2,700px below the field. */
  stickySave?: boolean;
}) {
  const [values, setValues] = useState<BusinessFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [storage, setStorage] = useState<{ backend: string; ephemeral: boolean; note: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const logoInputId = useId();
  const coverInputId = useId();
  const toast = useToast();

  useEffect(() => {
    api
      .get<{ storage: { backend: string; ephemeral: boolean; note: string } }>('/api/uploads/config')
      .then((r) => setStorage(r.storage))
      .catch(() => setStorage(null));
  }, []);

  const set = (key: StringKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];

  // The file is shrunk before it is sent, so a normal phone photograph is accepted and the 512 KB
  // limit applies to what goes over the network, not to what the owner picked.
  const MAX_INPUT_BYTES = 20 * 1024 * 1024;

  function validate(file: File): string | null {
    if (!ACCEPTED.includes(file.type)) return 'Choose a PNG, JPG or WebP image.';
    if (file.size > MAX_INPUT_BYTES) return `That image is ${Math.round(file.size / 1024 / 1024)} MB. The limit is 20 MB.`;
    return null;
  }

  function uploadWithProgress(dataUrl: string, onProgress: (pct: number) => void): Promise<{ url: string; note?: string }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/uploads/logo');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        try {
          const body = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) resolve(body);
          else reject(new ApiError(xhr.status, body?.error?.code || 'upload_failed', body?.error?.message || 'Upload failed.'));
        } catch {
          reject(new Error('Upload failed.'));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload. Check your connection and retry.'));
      xhr.send(JSON.stringify({ dataUrl }));
    });
  }

  async function handleFile(file: File, target: 'logo' | 'cover' = 'logo') {
    const problem = validate(file);
    if (problem) {
      setError(problem);
      setFailedFile(null);
      return;
    }
    setError(null);
    setFailedFile(null);
    if (target === 'cover') setCoverPreview(URL.createObjectURL(file));
    else setPreview(URL.createObjectURL(file));
    setUploading(true);
    setProgress(1);
    try {
      // Cover: wide enough for a desktop card, no larger. Logo: a square mark, never bigger.
      const sized = await downscaleImage(file, target === 'cover'
        ? { maxWidth: 1600, maxHeight: 1200, quality: 0.82 }
        : { maxWidth: 512, maxHeight: 512, quality: 0.9 });
      if (sized.bytes > 512 * 1024) throw new ApiError(400, 'too_large', 'That image is still too large after resizing. Try a smaller one.');
      const res = await uploadWithProgress(sized.dataUrl, setProgress);
      if (target === 'cover') {
        setValues((v) => ({ ...v, coverImageUrl: res.url }));
        setCoverPreview(null);
        toast.push('Cover image uploaded. Save to publish it.', 'success');
      } else {
        setValues((v) => ({ ...v, logoUrl: res.url }));
        setPreview(null);
        await onLogoUploaded?.(res.url);
        toast.push('Logo uploaded.', 'success');
      }
    } catch (err) {
      setFailedFile(file);
      setError(err instanceof ApiError ? err.message : 'Could not upload that logo. Try again.');
    } finally {
      setUploading(false);
      setProgress(0);
    }
  }

  async function removeLogo() {
    setValues((v) => ({ ...v, logoUrl: '' }));
    setPreview(null);
    setFailedFile(null);
    await onLogoUploaded?.(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cleaned: BusinessFormValues = { ...values };
      (Object.keys(cleaned) as (keyof BusinessFormValues)[]).forEach((k) => {
        const value = cleaned[k];
        if (typeof value === 'string') (cleaned as unknown as Record<string, unknown>)[k] = value.trim();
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
          {preview || values.logoUrl ? (
            <img src={preview || values.logoUrl} alt="Business logo preview" className="h-16 w-16 rounded-xl border border-hairline bg-white object-cover" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-hairline text-xs text-muted">No logo</div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {/* A <label> tied to the input opens the device picker natively on Android and desktop.
                A programmatic click on a hidden input is ignored by some mobile and in-app browsers,
                which is why the upload button did nothing there. */}
            <label
              htmlFor={logoInputId}
              className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-ink/15 bg-white px-3.5 py-2 text-[0.82rem] font-medium text-ink shadow-soft transition hover:border-ink/35 hover:bg-sand/60 ${uploading ? 'pointer-events-none opacity-60' : ''}`}
            >
              {uploading ? <Spinner className="h-4 w-4" /> : null}
              {values.logoUrl || preview ? 'Replace logo' : 'Upload logo'}
            </label>
            {values.logoUrl || preview ? (
              <Button type="button" variant="ghost" size="sm" onClick={removeLogo} disabled={uploading}>
                Remove
              </Button>
            ) : null}
            {failedFile ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => handleFile(failedFile)}>
                Retry upload
              </Button>
            ) : null}
            <input
              id={logoInputId}
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>
        {uploading ? (
          <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-sand">
            <div className="h-full bg-champagne transition-all" style={{ width: `${Math.max(progress, 8)}%` }} />
          </div>
        ) : null}
        <p className="mt-1.5 text-xs text-muted">PNG, JPG or WebP. Shrunk before upload, so a phone photo is fine.</p>
        {storage?.ephemeral ? (
          <p className="mt-1 text-xs text-[#8a6d2f]">
            Demo instance: images are stored on this server&apos;s local disk and are lost when the free instance restarts.
          </p>
        ) : null}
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

      <div>
        <p className="label">Cover image</p>
        <div className="flex items-center gap-4">
          {coverPreview || values.coverImageUrl ? (
            <img src={coverPreview || values.coverImageUrl} alt="Cover preview" className="h-16 w-28 rounded-xl border border-hairline object-cover" />
          ) : (
            <div className="flex h-16 w-28 items-center justify-center rounded-xl border border-dashed border-hairline text-xs text-muted">No cover</div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={coverInputId}
              className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-ink/15 bg-white px-3.5 py-2 text-[0.82rem] font-medium text-ink shadow-soft transition hover:border-ink/35 hover:bg-sand/60 ${uploading ? 'pointer-events-none opacity-60' : ''}`}
            >
              {values.coverImageUrl || coverPreview ? 'Replace cover' : 'Upload cover'}
            </label>
            {values.coverImageUrl || coverPreview ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => { setValues((v) => ({ ...v, coverImageUrl: '' })); setCoverPreview(null); }}>
                Remove
              </Button>
            ) : null}
            <input
              id={coverInputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file, 'cover');
                e.target.value = '';
              }}
            />
          </div>
        </div>
        <p className="mt-1.5 text-xs text-muted">Wide image for the top of your public page. Shrunk to 1600 pixels wide before upload, so a phone photo is fine.</p>
      </div>

      <Field label="Google Maps link" hint="Optional. Leave blank and we build a Maps link from your address.">
        <Input value={values.mapsUrl} onChange={set('mapsUrl')} placeholder="https://maps.app.goo.gl/..." />
      </Field>

      <div className="rounded-xl border border-hairline bg-sand/40 p-4">
        <p className="text-sm font-medium">Opening hours</p>
        <p className="mt-1 text-xs text-muted">Shown on your public page, with an open or closed badge in IST.</p>
        <div className="mt-3 space-y-2">
          {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, day) => {
            const row = values.openingHours.find((h) => h.day === day) ?? { day, open: '09:00', close: '21:00', closed: false };
            const update = (patch: Partial<typeof row>) =>
              setValues((v) => ({ ...v, openingHours: v.openingHours.map((h) => (h.day === day ? { ...h, ...patch } : h)) }));
            return (
              <div key={label} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-24 text-muted">{label}</span>
                <input
                  type="time"
                  aria-label={`${label} opening time`}
                  className="rounded-lg border border-hairline px-2 py-1"
                  value={row.open}
                  disabled={row.closed}
                  onChange={(e) => update({ open: e.target.value })}
                />
                <span className="text-muted">to</span>
                <input
                  type="time"
                  aria-label={`${label} closing time`}
                  className="rounded-lg border border-hairline px-2 py-1"
                  value={row.close}
                  disabled={row.closed}
                  onChange={(e) => update({ close: e.target.value })}
                />
                <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
                  <input type="checkbox" checked={row.closed} onChange={(e) => update({ closed: e.target.checked })} className="h-3.5 w-3.5" />
                  Closed
                </label>
              </div>
            );
          })}
        </div>
      </div>

      <div
        className={
          stickySave
            ? 'sticky bottom-0 z-10 -mx-6 flex flex-wrap justify-end gap-3 border-t border-hairline bg-white/95 px-6 py-3 backdrop-blur sm:-mx-8 sm:px-8'
            : 'flex flex-wrap justify-end gap-3 pt-2'
        }
      >
        {onCancel ? <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button> : null}
        <Button type="submit" loading={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

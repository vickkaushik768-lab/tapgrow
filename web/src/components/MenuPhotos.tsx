import React, { useRef, useState } from 'react';
import { Alert, Button, Card, CardHeader, useToast } from './ui';
import { api, ApiError } from '../lib/api';
import { prepareMenuImage } from '../lib/menuUpload';

/**
 * Menu photos on the owner's page editor.
 *
 * A menu is a photo of a printed card, so the owner uploads one or more images and sets the order
 * customers read them in. The file input is a real <input type="file"> so the Android WebView opens
 * the system chooser, which offers the gallery and the camera.
 */

export interface MenuImage {
  id: string;
  url: string;
  width: number | null;
  height: number | null;
  bytes: number;
  position: number;
  createdAt: string;
}

const MAX_IMAGES = 12;

export function MenuPhotos({
  businessId,
  images,
  disabled,
  onChange,
}: {
  businessId: string;
  images: MenuImage[];
  disabled?: boolean;
  onChange: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    const room = MAX_IMAGES - images.length;
    const chosen = Array.from(files).slice(0, Math.max(room, 0));
    if (room <= 0) {
      setError(`A business can have up to ${MAX_IMAGES} menu photos. Remove one first.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      for (let index = 0; index < chosen.length; index += 1) {
        setProgress(`Uploading ${index + 1} of ${chosen.length}…`);
        const prepared = await prepareMenuImage(chosen[index]);
        await api.post(`/api/businesses/${businessId}/menu-images`, {
          dataUrl: prepared.dataUrl,
          width: prepared.width,
          height: prepared.height,
        });
      }
      toast.push(chosen.length === 1 ? 'Menu photo added.' : `${chosen.length} menu photos added.`, 'success');
      onChange();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : (err as Error).message || 'Could not upload that photo.';
      setError(message);
    } finally {
      setProgress(null);
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function move(index: number, direction: -1 | 1) {
    const next = images.slice();
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/api/businesses/${businessId}/menu-images/order`, { ids: next.map((image) => image.id) });
      onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the order.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(image: MenuImage) {
    setBusy(true);
    setError(null);
    try {
      await api.del(`/api/businesses/${businessId}/menu-images/${image.id}`);
      toast.push('Menu photo removed.', 'success');
      onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove that photo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Menu photos"
        subtitle="Photos of your printed menu, in the order customers should read them. They appear on your page as images, not a link."
        action={
          <Button
            size="sm"
            variant="secondary"
            loading={busy}
            disabled={disabled || images.length >= MAX_IMAGES}
            onClick={() => inputRef.current?.click()}
          >
            {images.length === 0 ? 'Add menu photos' : 'Add more'}
          </Button>
        }
      />
      <div className="px-5 pb-5 sm:px-6">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-label="Choose menu photos"
          onChange={(e) => upload(e.target.files)}
        />

        {disabled ? (
          <Alert tone="warn" title="Editing is locked">Renew your plan to change the page. What is already published stays live.</Alert>
        ) : null}

        {progress ? <p className="mb-3 text-xs text-muted">{progress}</p> : null}
        {error ? <p className="mb-3 text-xs text-danger">{error}</p> : null}

        {images.length === 0 ? (
          <div className="rounded-xl border border-dashed border-hairline bg-cream/60 px-4 py-6 text-center">
            <p className="text-sm font-medium">No menu photos yet</p>
            <p className="mt-1 text-xs text-muted">
              Photograph your printed menu card and add it here. A link to a menu still works if you have one.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((image, index) => (
              <div key={image.id} className="overflow-hidden rounded-xl border border-hairline bg-white">
                <div className="relative">
                  <img src={image.url} alt={`Menu page ${index + 1}`} className="h-40 w-full object-cover" />
                  <span className="absolute left-2 top-2 rounded-md bg-ink/80 px-1.5 py-0.5 text-[0.62rem] text-cream">
                    {index + 1}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 px-2 py-2">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      aria-label={`Move menu page ${index + 1} earlier`}
                      disabled={busy || disabled || index === 0}
                      onClick={() => move(index, -1)}
                      className="rounded-md border border-hairline px-2 py-1 text-xs disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move menu page ${index + 1} later`}
                      disabled={busy || disabled || index === images.length - 1}
                      onClick={() => move(index, 1)}
                      className="rounded-md border border-hairline px-2 py-1 text-xs disabled:opacity-40"
                    >
                      ↓
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove menu page ${index + 1}`}
                    disabled={busy || disabled}
                    onClick={() => remove(image)}
                    className="text-xs text-danger underline underline-offset-4 disabled:opacity-40"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="mt-3 text-xs text-muted">
          {images.length} of {MAX_IMAGES} photos. Photos are resized before upload so they load quickly on a phone.
        </p>
      </div>
    </Card>
  );
}

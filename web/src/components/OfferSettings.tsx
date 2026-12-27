import React, { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { Button, Card, CardHeader, Checkbox, Field, Input, useToast } from './ui';

/**
 * The discount a business offers for leaving a number, set by the owner.
 *
 * Off by default, and off has to behave exactly like the page did before this existed: no badge, no
 * copy, no code. The preview is the server's own wording rather than text typed here, so what the
 * owner reads is what the customer will read and what goes into the consent evidence.
 */

const PRESETS = [10, 15, 20, 25, 30];

export interface CaptureOfferSettings {
  enabled: boolean;
  percent: number;
  preview?: string;
}

export function OfferSettings({
  businessId, value, disabled, onChange,
}: {
  businessId: string;
  value: CaptureOfferSettings;
  disabled?: boolean;
  onChange: () => void;
}) {
  const [enabled, setEnabled] = useState(value.enabled);
  const [percent, setPercent] = useState(String(value.percent ?? 20));
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const percentNumber = Number(percent);
  const percentValid = Number.isInteger(percentNumber) && percentNumber >= 5 && percentNumber <= 90;
  const dirty = enabled !== value.enabled || (enabled && percentValid && percentNumber !== value.percent);

  async function save() {
    setBusy(true);
    try {
      await api.patch(`/api/businesses/${businessId}/capture-offer`, {
        enabled,
        percent: percentValid ? percentNumber : null,
      });
      toast.push(enabled ? `Offer saved: ${percentNumber}% off.` : 'Offer switched off.', 'success');
      onChange();
    } catch (err) {
      toast.push(err instanceof ApiError ? err.message : 'Could not save the offer.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card id="capture-offer">
      <CardHeader
        title="Discount for leaving a number"
        subtitle="Shown on your page, above the form. People are more likely to give a number and a birthday when something comes back to them."
        action={<span className={`text-xs font-medium ${value.enabled ? 'text-success' : 'text-muted'}`}>{value.enabled ? 'on' : 'off'}</span>}
      />
      <div className="space-y-5 px-5 pb-6 sm:px-6">
        <Checkbox
          checked={enabled}
          disabled={disabled}
          onChange={setEnabled}
          label={
            <span>
              Offer a discount on the next order
              <span className="mt-0.5 block text-xs text-muted">
                Off means your page looks and works exactly as it does now.
              </span>
            </span>
          }
        />

        {enabled ? (
          <div className="space-y-4 rounded-xl border border-hairline bg-cream/50 p-4">
            <Field label="How much off" hint="Between 5 and 90 percent. Twenty is the usual.">
              <div className="flex items-center gap-2">
                <div className="relative w-28">
                  <Input
                    value={percent}
                    onChange={(e) => setPercent(e.target.value.replace(/[^\d]/g, '').slice(0, 2))}
                    inputMode="numeric"
                    aria-label="Discount percent"
                    className="pr-8"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">%</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPercent(String(preset))}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        percentNumber === preset
                          ? 'border-ink bg-ink text-cream'
                          : 'border-hairline bg-white text-ink/70 hover:border-ink/30'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
            </Field>
            {!percentValid ? <p className="text-xs text-danger">Choose a whole number from 5 to 90.</p> : null}

            <div>
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">Your customer will read</p>
              <p className="mt-2 rounded-lg border border-dashed border-champagne/60 bg-white px-3 py-2 text-sm text-ink/80">
                {percentValid ? `${percentNumber}% off your next order` : '—'}
              </p>
              <p className="mt-2 text-xs text-muted">
                Every signup gets a short code on the thank-you screen. Look the code up in Customers to honour it. The
                two message boxes stay separate: ticking one is never the price of the discount.
              </p>
            </div>
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <Button size="sm" loading={busy} disabled={disabled || !dirty || (enabled && !percentValid)} onClick={save}>
            Save offer
          </Button>
          {dirty ? <span className="text-xs text-muted">Unsaved change</span> : null}
        </div>
      </div>
    </Card>
  );
}

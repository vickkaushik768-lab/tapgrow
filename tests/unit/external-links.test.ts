import { afterEach, describe, expect, it, vi } from 'vitest';
import { openExternally } from '../../web/src/pages/public/BusinessPage';

/**
 * Where an outside link goes, which is the whole of bf2a036's link fix.
 *
 * Inside the Android shell, window.open is dropped by older app builds, so the tap has to navigate
 * the same window and let Capacitor hand the foreign origin to Android. In a browser it must stay a
 * new tab, so the page a customer is reading does not disappear under them.
 */

const original = (globalThis as { window?: unknown }).window;

function fakeWindow(capacitor: boolean) {
  const open = vi.fn();
  const location = { href: 'https://tapgrow.onrender.com/b/chai-junction' };
  const fake = {
    open,
    location,
    Capacitor: capacitor ? { isNativePlatform: () => true } : undefined,
  };
  (globalThis as { window?: unknown }).window = fake;
  return { open, location };
}

afterEach(() => {
  (globalThis as { window?: unknown }).window = original;
});

describe('openExternally', () => {
  it('navigates the same window inside the native shell', () => {
    const { open, location } = fakeWindow(true);
    openExternally('https://www.google.com/maps/search/?api=1&query=Patna');
    expect(location.href).toBe('https://www.google.com/maps/search/?api=1&query=Patna');
    expect(open).not.toHaveBeenCalled();
  });

  it('opens a new tab in a browser and leaves the page where it was', () => {
    const { open, location } = fakeWindow(false);
    openExternally('https://instagram.com/chaijunction');
    expect(open).toHaveBeenCalledWith('https://instagram.com/chaijunction', '_blank', 'noopener,noreferrer');
    expect(location.href).toBe('https://tapgrow.onrender.com/b/chai-junction');
  });
});

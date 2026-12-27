import React from 'react';

/**
 * Catches a route that failed to arrive.
 *
 * The code split means a page is fetched when its route is opened, and a Suspense fallback only
 * covers a page that is still loading. A page that fails to load - a stale index.html asking for a
 * chunk a deploy has replaced, or one flaky request on a bad connection - unmounts the tree and
 * leaves a white screen with no message and no way back. This reloads once, then says what happened
 * and offers the reload again rather than showing nothing.
 */

const RELOADED_KEY = 'tapgrow:chunk-reload';

function isChunkFailure(error: unknown): boolean {
  const message = String((error as Error)?.message ?? error ?? '');
  return /Loading chunk|Loading CSS chunk|dynamically imported module|Importing a module script failed|Failed to fetch dynamically imported module/i.test(message);
}

interface State {
  failed: boolean;
  chunkFailure: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false, chunkFailure: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, chunkFailure: isChunkFailure(error) };
  }

  componentDidCatch(error: unknown): void {
    // One reload per tab for a chunk failure: if the reload does not fix it, the page is genuinely
    // broken and looping would only hide that.
    if (!isChunkFailure(error)) return;
    try {
      if (sessionStorage.getItem(RELOADED_KEY) === '1') return;
      sessionStorage.setItem(RELOADED_KEY, '1');
      window.location.reload();
    } catch {
      // Private mode or no storage: fall through to the message, never to a blank page.
    }
  }

  componentDidMount(): void {
    try {
      sessionStorage.removeItem(RELOADED_KEY);
    } catch {
      // Nothing to clear.
    }
  }

  render(): React.ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream px-6">
        <div className="w-full max-w-md rounded-2xl border border-hairline bg-white p-6 text-center shadow-soft">
          <p className="font-display text-xl">This page did not load.</p>
          <p className="mt-2 text-sm text-ink/70">
            {this.state.chunkFailure
              ? 'A part of the app could not be fetched. That is usually a connection dropping out, and a reload fixes it.'
              : 'Something went wrong on this screen. Reloading is the quickest way back.'}
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem(RELOADED_KEY);
              } catch {
                // Nothing to clear.
              }
              window.location.reload();
            }}
            className="mt-4 w-full rounded-xl bg-ink px-4 py-3 text-sm font-medium text-cream"
          >
            Reload the page
          </button>
          <a href="/" className="mt-3 inline-block text-xs text-muted underline underline-offset-4">
            Go to the home page
          </a>
        </div>
      </div>
    );
  }
}

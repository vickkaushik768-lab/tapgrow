/**
 * Where the app keeps its session token.
 *
 * The browser has a cookie and does not need this. The Android shell does: its WebView keeps cookies
 * in a store that is not reliably written to disk before Android kills the process, so a cold start
 * lands on the sign-in screen even though the session row on the server is still valid. localStorage
 * is written synchronously and survives, so the token is kept here and sent as a bearer token.
 *
 * One module owns the key. Nothing else reads or writes it, so clearing the session cannot miss a
 * copy, and the token never appears in a URL, a log line or an error message.
 */
const KEY = 'tg.session.token';

export function readSessionToken(): string | null {
  try {
    const value = localStorage.getItem(KEY);
    return value && value.length >= 20 ? value : null;
  } catch {
    // Private mode, or storage disabled: the cookie is still there for this session.
    return null;
  }
}

export function writeSessionToken(token: string | null | undefined): void {
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    /* nothing to do: the cookie still authenticates this browsing session */
  }
}

export function clearSessionToken(): void {
  writeSessionToken(null);
}

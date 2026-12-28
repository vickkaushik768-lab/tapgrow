import type { CapacitorConfig } from '@capacitor/cli';

/**
 * TapGrow Android shell.
 *
 * The app loads the live TapGrow web app over HTTPS instead of a frozen copy of
 * the built assets. TapGrow is a single Node process that serves the SPA and the
 * /api routes from one origin, with cookie sessions (SameSite=Lax) and a strict
 * same-origin check on state-changing requests. Loading https://tapgrow.onrender.com
 * keeps the WebView on that exact origin, so cookies, CSP, the origin check and
 * every server-side authorization rule behave exactly as they do in a browser.
 *
 * This build is the platform operator's console, not the business app: it opens on
 * /admin so the administration screen (with its sidebar) is what the operator sees.
 * Same host and scheme as before, so the origin, the cookie and the /api routes are
 * unchanged; only the start path differs.
 */
const config: CapacitorConfig = {
  appId: 'com.tapgrow.app',
  appName: 'TapGrow',
  webDir: 'web/dist',
  server: {
    url: 'https://tapgrow.onrender.com/admin',
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: ['tapgrow.onrender.com'],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0B0B0C',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      launchAutoHide: true,
      backgroundColor: '#0B0B0C',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#FAF7F2',
      overlaysWebView: false,
    },
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
  },
};

export default config;

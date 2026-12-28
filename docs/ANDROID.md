# Android app (Capacitor)

The Android app is a thin shell around the live TapGrow site. It is not a second copy of
the product: there is no Android-specific UI, no duplicated API client and no bundled
credentials. Everything the phone shows is served by the same Node process the website uses.

- App name: **TapGrow**
- Application ID: **com.tapgrow.app**
- versionName **1.0.2**, versionCode **3**
- minSdk **23** (Android 6), targetSdk **35** (Android 15)
- Capacitor **7.6.11**

## Why the app loads the live site instead of bundled assets

`capacitor.config.ts` sets `server.url` to `https://tapgrow.onrender.com`, so the WebView's
origin is the real site.

TapGrow is one Express process that serves both the SPA and `/api` from a single origin.
Sessions are cookies with `SameSite=Lax`, every state-changing request is rejected when its
`Origin` is not `APP_URL`, and the CSP is `connect-src 'self'`. Bundling `web/dist` into the
APK would put the WebView on `https://localhost`, which turns every API call into a
cross-origin request: the cookie would not be sent, CORS and the origin check would answer
403, and the CSP would block the fetch. Making that work would mean loosening the server's
own security model, which is exactly what the brief forbids.

Loading the live site keeps the app on the same origin a browser uses, so authentication,
row-level rules and server-side authorization are untouched, and every future change to the
web app appears in the app without rebuilding or reinstalling anything.

The costs, honestly: the app needs an internet connection, and on Render's free tier the
first open after the service has slept takes 20-40 seconds (the splash screen covers part
of that).

## What is native code, and why

`android/app/src/main/java/com/tapgrow/app/MainActivity.java` contains four pieces of glue.
Nothing else in the app's own code is Android-specific.

| Piece | Why it is needed |
| --- | --- |
| `window.open` handling (`onCreateWindow`) | The public business page opens WhatsApp, Google review and map links with `window.open(url, '_blank')`. A WebView drops those silently unless multiple windows are enabled and the popup is handed to the system. It now opens the link in whatever app owns it. |
| Download listener | QR PNG/SVG/PDF and invoice PDFs are served with `Content-Disposition: attachment`, which a WebView cannot render. Downloads go through `DownloadManager` with the session cookie attached, into the phone's Downloads folder. |
| Back button | Back walks the web history, and leaves the app only at the start screen. |
| (none) External link clicks | Capacitor already routes clicks on other hosts to the system, so WhatsApp and Google review links open in their own apps. |

No other app code was changed. `web/` and `server/` are untouched by this work.

## Permissions and secrets

Only `android.permission.INTERNET` is declared, plus `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
which `androidx.core` adds automatically (it is self-scoped and lets the app register its own
receivers on Android 14+). The logo picker uses the system file chooser, which needs no
storage permission, and downloads use `DownloadManager`, which needs none either.

`android:allowBackup="false"` keeps the WebView session out of cloud backups.
`network_security_config.xml` refuses cleartext traffic, so the app can only talk to the
site over HTTPS.

The APK contains no Supabase service-role key, no database password, no payment secret and no
UPI credential. The client bundle it carries is the same public one the website serves, and
the app's only network peer is the TapGrow API.

## Building

Requirements: JDK 21 and the Android SDK (platform 35, build-tools 35.0.0).

```bash
npm ci
npm run android:sync    # builds web/dist and copies it into the Android project
cd android && ./gradlew assembleDebug      # debug APK
cd android && ./gradlew assembleRelease    # release APK, signed if android/keystore.properties exists
```

`android/local.properties` (gitignored) points at the SDK: `sdk.dir=/path/to/android-sdk`.

### Signing

`android/keystore.properties` and the keystore are gitignored and must never be committed.
Without them `assembleRelease` produces an unsigned APK and only `assembleDebug` works.
The APK handed to the first phone was signed with a keystore generated for this build; keep
that keystore safe. Android refuses to install an update signed with a different key, so
losing it means uninstalling the app before installing a newer build.

## Installing on a phone

1. Copy `TapGrow-1.0.0.apk` to the phone (USB, Drive, or send it to yourself).
2. Open it. Android will say the file is from an unknown source. Allow "Install unknown apps"
   for the app you opened it from (Files, Chrome, WhatsApp), then install.
3. Play Protect may show "Unsafe app blocked" or ask to scan it, because the APK is signed by
   a developer key rather than distributed through Play. Choose "Install anyway".
4. Open TapGrow and sign in with the same account used on the website.

## Known gaps

- Not run on a device or emulator by the build agent: this environment has no KVM, so there
  was no emulator to run it on. Everything above is verified by the Android build itself,
  `aapt`/`apksigner` inspection of the APK, and the web test suites, not by a human or an
  agent tapping through the app.
- No push notifications. The app has no notification plugin, so feedback and payment alerts
  arrive by email only.
- No offline mode. The app is the website; without a connection it shows the browser's error
  page inside the app.
- The app is not on the Play Store. Sideloading is the distribution route, which needs no fee.

## The app opens on the admin console

This build is the platform operator's console. `server.url` points at
`https://tapgrow.onrender.com/admin`, the same host as before, so the WebView origin, the
session cookie and every `/api` route are unchanged; only the start path is different. The
operator lands on the administration screen with its sidebar.

Three session states have to end up in the right place:

| Session on the phone | What happens |
| --- | --- |
| None | `/admin` renders `RequireAuth`, which redirects to `/login?next=%2Fadmin`. The sign-in form is the first screen, and signing in there returns to `/admin`. |
| Signed in as an admin | `/admin` renders the console. |
| Still signed in as a business owner | `RequireAuth` would send it to `/app`, the business dashboard. The shell prevents that: `MainActivity` asks the app which account the session belongs to, drops a session that is not an admin, and shows `/login?next=%2Fadmin` instead. |

That last case is why `MainActivity` carries a small start guard. It is injected into the
loaded page (the web app restores its cookie from a localStorage token on a cold start, so
only the page itself sees the real session), it only calls `GET /api/auth/me`, which the web
app already calls, and it never changes server behaviour. It watches the route for the life
of the document, so a business account that signs in later cannot leave the app parked on
the business dashboard either.

Nothing in the server was changed for any of this. A phone with no emulator cannot be
tested here, so the install-and-open check stays with the operator.

# Keeping the session alive in the Android app

The web app signs a user in with one cookie, `tg_session` (HttpOnly, Secure, SameSite=Lax,
Path=/, 30 days). Sessions are rows in the server's database, so they survive a Render restart:
that was tested by signing in, restarting the service from the dashboard, and reusing the same
cookie (HTTP 200).

What does not survive is Android's handling of the WebView cookie jar. Android keeps it in memory
and writes it to disk on its own schedule, so a cookie set just before the app is closed or killed
by the system can be lost, and the next launch shows the sign-in screen again.

## What the app needs

In `MainActivity.onCreate`, after `bridge.getWebView()`:

```java
CookieManager cookies = CookieManager.getInstance();
cookies.setAcceptCookie(true);
cookies.setAcceptThirdPartyCookies(webView, false);
```

and on the activity:

```java
@Override
protected void onPause() {
    super.onPause();
    CookieManager.getInstance().flush();
}
```

Do not try to manage the cookie from JavaScript: it is HttpOnly on purpose, and the native
CookieManager already carries it for every request the WebView makes.

## How to test a build

1. Install, sign in, force-stop the app from Android settings, reopen: the dashboard should appear
   with no sign-in.
2. Sign in, reload the page inside the app: still signed in.
3. Leave the app closed until the free Render instance sleeps (about fifteen minutes), reopen:
   still signed in. The first request after a sleep can take about fifty seconds.

## Diagnosing a "signed out again" report

Add a debug-only log of whether the cookie is present (never its value):

```java
if (BuildConfig.DEBUG) {
    Log.d("tapgrow", "session cookie present: " + (CookieManager.getInstance()
        .getCookie("https://tapgrow.onrender.com") != null));
}
```

Cookie missing points at this file. Cookie present but the app still shows the sign-in screen points
at the server, and the Render log will show the sign-in request.

package com.tapgrow.app;

import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * TapGrow Android shell.
 *
 * The WebView loads the live TapGrow site, so the app and the API share one origin and
 * authentication, CSP and server-side authorization behave exactly as in a browser.
 * Everything here is Android-side glue for the four things a WebView does not do on its own:
 * window.open() popups, file downloads, the hardware back button, and links that belong in
 * another app.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = bridge.getWebView();
        if (webView == null) return;

        // The session cookie (tg_session) is HttpOnly and carried natively by the WebView, so
        // accept cookies here and keep third-party cookies off. Android holds the cookie jar in
        // memory and writes it to disk on its own schedule; onPause flushes it so a cookie set
        // just before the app is closed is not lost.
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, false);

        if (BuildConfig.DEBUG) {
            Log.d("tapgrow", "session cookie present: " + (CookieManager.getInstance()
                .getCookie("https://tapgrow.onrender.com") != null));
        }

        // window.open(url, '_blank') is how the public business page opens WhatsApp,
        // Google review and map links. A WebView only reports those when multiple
        // windows are enabled; the popup is then handed to the system (see below).
        WebSettings settings = webView.getSettings();
        settings.setSupportMultipleWindows(true);

        webView.setWebChromeClient(new ExternalLinkChromeClient(bridge));
        webView.setDownloadListener(new TapGrowDownloadListener(this));

        // Back goes through the web history first and leaves the app at the start screen.
        // Capacitor's App plugin also registers a back callback that only goes back, so this
        // one is registered afterwards (callbacks run newest first) to add the exit step.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView view = bridge == null ? null : bridge.getWebView();
                if (view != null && view.canGoBack()) {
                    view.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    public void onPause() {
        super.onPause();
        // Persist the in-memory WebView cookie jar so the session survives the app being closed.
        CookieManager.getInstance().flush();
    }

    /** Opens a URL in whatever app owns it: WhatsApp, the browser, Google Maps, the dialer. */
    static void openExternally(Context context, Uri uri) {
        if (uri == null) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(context, "No app installed can open this link.", Toast.LENGTH_SHORT).show();
        }
    }

    /**
     * Capacitor routes ordinary link clicks (wa.me, Google review URLs) to the system already.
     * It has no handler for window.open() popups, which would otherwise be dropped silently.
     */
    static class ExternalLinkChromeClient extends BridgeWebChromeClient {

        ExternalLinkChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            final WebView popup = new WebView(view.getContext());
            popup.setWebViewClient(
                new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        openExternally(v.getContext(), request.getUrl());
                        discard(v);
                        return true;
                    }

                    @Override
                    @SuppressWarnings("deprecation")
                    public boolean shouldOverrideUrlLoading(WebView v, String url) {
                        openExternally(v.getContext(), Uri.parse(url));
                        discard(v);
                        return true;
                    }

                    private void discard(final WebView v) {
                        v.postDelayed(
                            () -> {
                                try {
                                    v.destroy();
                                } catch (Exception ignored) {
                                    // the popup is already gone
                                }
                            },
                            2000
                        );
                    }
                }
            );
            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
            transport.setWebView(popup);
            resultMsg.sendToTarget();
            return true;
        }
    }

    /**
     * QR PNG/SVG/PDF and invoice PDFs are served with Content-Disposition: attachment, which a
     * WebView cannot render and does not handle. Downloads go through DownloadManager with the
     * session cookie attached, so the file lands in the phone's Downloads folder.
     */
    static class TapGrowDownloadListener implements DownloadListener {

        private final Context context;

        TapGrowDownloadListener(Context context) {
            this.context = context;
        }

        @Override
        public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
            try {
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
                if (mimeType != null) request.setMimeType(mimeType);
                request.setTitle(fileName);
                request.setDescription("TapGrow");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                } else {
                    request.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName);
                }
                DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
                if (manager == null) throw new IllegalStateException("no download manager");
                manager.enqueue(request);
                Toast.makeText(context, "Saving " + fileName, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(context, "Download failed. Try again from a browser.", Toast.LENGTH_LONG).show();
            }
        }
    }
}

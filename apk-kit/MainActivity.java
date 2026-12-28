package com.xzchat.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;

/**
 * Hardened Android WebView shell for XZChat.
 * - Replace APP_URL with your deployed HTTPS URL.
 * - Keeps Google Sign-In working by stripping "; wv" from User-Agent.
 * - Opens official WhatsApp Channel links via native Android Intent.
 * - Blocks screenshots / screen capture using FLAG_SECURE.
 */
public class MainActivity extends AppCompatActivity {
    private static final String APP_URL = "https://GANTI-DENGAN-DOMAIN-XZCHAT.pages.dev";
    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Prevent screenshots & app switcher previews
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );

        // Disable WebView remote debugging in production
        WebView.setWebContentsDebuggingEnabled(false);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        // Strip "; wv" so Google Sign-In treats WebView reliably
        String ua = settings.getUserAgentString();
        if (ua != null) {
            settings.setUserAgentString(ua.replace("; wv", ""));
        }

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String url = uri.toString();
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                // Open official WhatsApp Channel & external links via system browser / WhatsApp app
                if (url.startsWith("https://whatsapp.com/channel/") ||
                    url.startsWith("whatsapp://") ||
                    host.endsWith("whatsapp.com")) {
                    Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                    startActivity(intent);
                    return true;
                }

                // Allow app origin and Google OAuth / Turnstile hosts inside WebView
                Uri appUri = Uri.parse(APP_URL);
                String appHost = appUri.getHost() != null ? appUri.getHost().toLowerCase() : "";
                if (host.equals(appHost) ||
                    host.endsWith("accounts.google.com") ||
                    host.endsWith("googleusercontent.com") ||
                    host.endsWith("challenges.cloudflare.com")) {
                    return false;
                }

                Intent external = new Intent(Intent.ACTION_VIEW, uri);
                startActivity(external);
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    finish();
                }
            }
        });

        webView.loadUrl(APP_URL);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}

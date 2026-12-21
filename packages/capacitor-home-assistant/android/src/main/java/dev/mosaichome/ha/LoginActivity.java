package dev.mosaichome.ha;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * Shows Home Assistant's own login page and hands back the OAuth redirect. The redirect URL is
 * caught before it loads, so nothing outside the user's Home Assistant is contacted (the official
 * HA app logs in the same way).
 */
public class LoginActivity extends Activity {

    public static final String EXTRA_URL = "url";
    public static final String EXTRA_REDIRECT = "redirect";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_RESULT = "result";
    public static final String EXTRA_ERROR = "error";

    private WebView web;
    private String redirect;
    private boolean finished = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String url = getIntent().getStringExtra(EXTRA_URL);
        redirect = getIntent().getStringExtra(EXTRA_REDIRECT);
        String title = getIntent().getStringExtra(EXTRA_TITLE);
        if (url == null || redirect == null) {
            fail("Missing login address");
            return;
        }

        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int background = dark ? Color.parseColor("#0f1013") : Color.parseColor("#f7f7f5");
        int foreground = dark ? Color.parseColor("#eceef2") : Color.parseColor("#17181c");
        int muted = dark ? Color.parseColor("#858a96") : Color.parseColor("#747883");
        getWindow().setStatusBarColor(background);
        getWindow().setNavigationBarColor(background);
        if (!dark && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(background);
        root.setFitsSystemWindows(true);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(4), dp(4), dp(16), dp(4));

        ImageButton close = new ImageButton(this);
        close.setImageResource(R.drawable.mh_ha_close);
        close.setColorFilter(foreground);
        close.setContentDescription("Cancel");
        TypedValue ripple = new TypedValue();
        getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true);
        close.setBackgroundResource(ripple.resourceId);
        close.setOnClickListener(v -> cancel());
        bar.addView(close, new LinearLayout.LayoutParams(dp(48), dp(48)));

        LinearLayout titles = new LinearLayout(this);
        titles.setOrientation(LinearLayout.VERTICAL);
        titles.setPadding(dp(8), 0, 0, 0);
        TextView heading = new TextView(this);
        heading.setText("Log in to Home Assistant");
        heading.setTextColor(foreground);
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        heading.setTypeface(heading.getTypeface(), android.graphics.Typeface.BOLD);
        TextView host = new TextView(this);
        Uri uri = Uri.parse(url);
        boolean secure = "https".equals(uri.getScheme());
        host.setText((secure ? "🔒 " : "") + (title != null && !title.isEmpty() ? title : uri.getHost()));
        host.setTextColor(muted);
        host.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        titles.addView(heading);
        titles.addView(host);
        bar.addView(titles, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setIndeterminate(false);
        progress.getProgressDrawable().setTint(Color.parseColor("#6b93ff"));
        root.addView(progress, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2)));

        FrameLayout holder = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(background);
        holder.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(holder, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress >= 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return intercept(request.getUrl().toString());
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                if (intercept(url)) view.stopLoading();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && !finished && !isRedirect(request.getUrl().toString())) {
                    fail("Couldn't open the login page: " + error.getDescription());
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                fail("This Home Assistant's certificate is not trusted by this device. Install the certificate on it, or use its http address on your home network.");
            }
        });
        web.loadUrl(url);
        // With a remote or a keyboard the page is the start, not the cancel button above it.
        web.requestFocus();
    }

    private boolean isRedirect(String url) {
        if (url == null) return false;
        Uri target = Uri.parse(url);
        Uri expected = Uri.parse(redirect);
        return expected.getScheme() != null
                && expected.getScheme().equals(target.getScheme())
                && expected.getHost() != null
                && expected.getHost().equals(target.getHost())
                && expected.getPath() != null
                && expected.getPath().equals(target.getPath());
    }

    private boolean intercept(String url) {
        if (!isRedirect(url) || finished) return isRedirect(url);
        finished = true;
        Intent data = new Intent();
        data.putExtra(EXTRA_RESULT, url);
        setResult(RESULT_OK, data);
        finish();
        return true;
    }

    private void fail(String message) {
        if (finished) return;
        finished = true;
        Intent data = new Intent();
        data.putExtra(EXTRA_ERROR, message);
        setResult(RESULT_CANCELED, data);
        finish();
    }

    private void cancel() {
        if (finished) return;
        finished = true;
        Intent data = new Intent();
        data.putExtra(EXTRA_ERROR, "Login cancelled");
        setResult(RESULT_CANCELED, data);
        finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else cancel();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.stopLoading();
            web.destroy();
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}

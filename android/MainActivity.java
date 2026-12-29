package app.omnix.viewer;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.widget.Toast;
import java.io.InputStream;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import android.os.Bundle;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK = 41;
    private ValueCallback<Uri[]> pending;
    private WebView viewer;

    private static final String INDEX = "https://" + HOST + "/index.html";
    private static final String INBOX = "/incoming/";
    private final ConcurrentHashMap<String, Uri> incoming = new ConcurrentHashMap<>();
    private final ArrayList<String> waiting = new ArrayList<>();
    private boolean ready;

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receive(intent);
    }

    private void receive(Intent intent) {
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            try {
                Object stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream instanceof Uri) uri = (Uri) stream;
                ClipData clip = intent.getClipData();
                if (uri == null && clip != null && clip.getItemCount() > 0)
                    uri = clip.getItemAt(0).getUri();
            } catch (RuntimeException invalid) {
                uri = null;
            }
        } else return;

        if (uri == null || !"content".equals(uri.getScheme()) ||
            !"application/pdf".equalsIgnoreCase(intent.resolveType(this))) {
            Toast.makeText(this, "Select a PDF using Open files.", Toast.LENGTH_LONG).show();
            return;
        }
        // Pass only a one-use random handle into the local page. Never interpolate sender data.
        String path = INBOX + UUID.randomUUID();
        incoming.put(path, uri);
        if (ready) deliver(path);
        else waiting.add(path);
    }

    private void deliver(String path) {
        viewer.evaluateJavascript("window.dispatchEvent(new CustomEvent('omnix-pdf',{detail:'"
            + path + "'}))", null);
    }

    // WebView runs interception off the UI thread. Stream from the temporary URI grant.
    private WebResourceResponse openPdf(String path) {
        Uri uri = incoming.remove(path);
        if (uri != null) {
            String name = "Document.pdf";
            try (Cursor row = getContentResolver().query(uri,
                    new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (row != null && row.moveToFirst() && !row.isNull(0))
                    name = row.getString(0);
            } catch (RuntimeException ignored) { }
            try {
                InputStream stream = getContentResolver().openInputStream(uri);
                if (stream != null) {
                    java.util.Map<String, String> headers = new java.util.HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("X-Omnix-Name", Uri.encode(name));
                    return new WebResourceResponse("application/pdf", null, 200, "OK", headers, stream);
                }
            } catch (IOException | RuntimeException ignored) { }
        }
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Unavailable", null, null);
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        viewer = new WebView(this);
        root.addView(viewer);
        setContentView(root);
        WebSettings settings = viewer.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        viewer.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (!INDEX.equals(url)) return;
                ready = true;
                for (String path : waiting) deliver(path);
                waiting.clear();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) &&
                    path != null && path.startsWith("/") && !path.contains("..")) {
                    try {
                        if (path.startsWith(INBOX)) return openPdf(path);
                        String ext = path.substring(path.lastIndexOf('.') + 1);
                        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                        switch (ext) {
                            case "js": case "mjs": type = "text/javascript"; break;
                            case "css": type = "text/css"; break;
                            case "svg": type = "image/svg+xml"; break;
                            case "wasm": type = "application/wasm"; break;
                            case "woff2": type = "font/woff2"; break;
                            case "html": type = "text/html"; break;
                        }
                        if (type == null) type = "application/octet-stream";
                        return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                            200, "OK", Collections.singletonMap("Content-Security-Policy",
                            "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; " +
                            "style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'"),
                            getAssets().open(path.substring(1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Missing", null, null);
            }
        });
        viewer.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                if (pending != null) pending.onReceiveValue(null);
                pending = callback;
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(open, PICK);
                } catch (android.content.ActivityNotFoundException e) {
                    pending = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        receive(getIntent());
        viewer.loadUrl(INDEX);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK || pending == null) return;
        ArrayList<Uri> chosen = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++)
                    addDocument(chosen, clip.getItemAt(i).getUri());
            } else addDocument(chosen, data.getData());
        }
        ValueCallback<Uri[]> callback = pending;
        pending = null;
        callback.onReceiveValue(chosen.isEmpty() ? null : chosen.toArray(new Uri[0]));
    }

    private void addDocument(ArrayList<Uri> chosen, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme())) chosen.add(uri);
    }

    @Override protected void onDestroy() {
        if (pending != null) pending.onReceiveValue(null);
        viewer.destroy();
        super.onDestroy();
    }
}

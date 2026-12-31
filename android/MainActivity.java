package app.omnix.viewer;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageManager;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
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
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK = 41;
    private ValueCallback<Uri[]> pending;
    private WebView viewer;
    private ApkUpdates updates;
    private DocumentActions actions;
    private RememberedFiles remembered;
    private LocalSpeech speech;
    private PdfExport pdfExport;
    private static final int CAMERA = 46;
    private String capture;
    private java.io.File scanDir() {return new java.io.File(getCacheDir(), "scans");}
    private Uri scanUri(String name) {return new Uri.Builder().scheme("content").authority(getPackageName()+".scans").appendPath(name).build();}
    private void clearScans() {java.io.File[] files=scanDir().listFiles(); if(files!=null) for(java.io.File f:files) if(!f.getName().equals(capture)) f.delete();}
    private void photograph() {
        if(capture!=null)return;
        try {
            java.io.File dir=scanDir(); if(!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
            String name=UUID.randomUUID()+".jpg"; if(!new java.io.File(dir,name).createNewFile())throw new IOException();
            capture=name; Uri uri=scanUri(name);
            Intent camera=new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).putExtra(android.provider.MediaStore.EXTRA_OUTPUT,uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
            camera.setClipData(ClipData.newRawUri("Scan",uri)); startActivityForResult(camera,CAMERA);
        } catch(IOException|RuntimeException e) { if(capture!=null)new java.io.File(scanDir(),capture).delete(); capture=null; Toast.makeText(this,"No camera available. Select an image using Open files.",Toast.LENGTH_LONG).show(); }
    }

    private static final String INDEX = "https://" + HOST + "/index.html";
    private static final String INBOX = "/incoming/";
    private static final String PDF = "application/pdf";
    private static final String DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    private static final String RELEASES = "https://api.github.com/repos/1-DARK/Omnix/releases";
    private static final String RELEASE_QUERY = RELEASES + "?per_page=100";
    private static final String VERSION = "/_omnix/version.txt";
    private static final class IncomingDocument {
        final Uri uri;
        final String sharedMime;
        final boolean persistable;

        // The MIME type is fixed for an external share; null means a user-picked file.
        IncomingDocument(Uri uri, String sharedMime) { this(uri, sharedMime, sharedMime == null); }

        IncomingDocument(Uri uri, String sharedMime, boolean persistable) {
            this.uri = uri;
            this.sharedMime = sharedMime;
            this.persistable = persistable;
        }
    }
    private final ConcurrentHashMap<String, IncomingDocument> incoming = new ConcurrentHashMap<>();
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

        if (uri == null || !"content".equals(uri.getScheme()) || (getPackageName() + ".updates").equals(uri.getAuthority())) {
            showDocumentPickerHint();
            return;
        }
        String type;
        try {
            type = intent.resolveType(this);
        } catch (RuntimeException invalid) {
            showDocumentPickerHint();
            return;
        }
        // Match the manifest allowlist even when another app targets this activity explicitly.
        Intent implicit = new Intent(intent.getAction()).setPackage(getPackageName()).setType(type);
        if (type == null || type.contains("*") || getPackageManager().resolveActivity(implicit, PackageManager.MATCH_DEFAULT_ONLY) == null) {
            showDocumentPickerHint();
            return;
        }
        int required = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION;
        queueDocument(new IncomingDocument(uri, type.toLowerCase(Locale.ROOT), (intent.getFlags() & required) == required));
    }

    private void queueDocument(Uri uri, String sharedMime) {
        queueDocument(new IncomingDocument(uri, sharedMime));
    }

    private void queueDocument(IncomingDocument document) {
        // Pass only a one-use random handle into the local page. Never interpolate sender data.
        String path = INBOX + UUID.randomUUID();
        incoming.put(path, document);
        if (ready) deliver(path);
        else waiting.add(path);
    }

    private void showDocumentPickerHint() {
        Toast.makeText(this, "Save the document to your device, then choose Open files.", Toast.LENGTH_LONG).show();
    }

    private void deliver(String path) {
        viewer.evaluateJavascript("window.dispatchEvent(new CustomEvent('omnix-document',{detail:'"
            + path + "'}))", null);
    }

    // WebView runs interception off the UI thread. Stream from the temporary URI grant.
    private WebResourceResponse openDocument(String path, boolean remember) {
        String id = path.substring(path.lastIndexOf('/') + 1);
        boolean saved = path.startsWith("/saved/");
        Uri stored = saved ? remembered.resolve(id) : null;
        IncomingDocument document = saved ? (stored == null ? null : new IncomingDocument(stored, null)) : incoming.remove(path);
        if (document != null) {
            Uri uri = document.uri;
            String name = PDF.equals(document.sharedMime) ? "Document.pdf" :
                DOCX.equals(document.sharedMime) ? "Document.docx" : "Document";
            try (Cursor row = getContentResolver().query(uri,
                    new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (row != null && row.moveToFirst() && !row.isNull(0))
                    name = row.getString(0);
            } catch (RuntimeException ignored) { }
            name = name.replace('/', '_').replace('\\', '_').replaceAll("\\p{Cntrl}", "_").trim();
            if (name.isEmpty()) name = "Document";
            boolean picked = document.sharedMime == null;
            String mime = picked ? pickedMime(uri, name) : document.sharedMime;
            try {
                InputStream stream = getContentResolver().openInputStream(uri);
                if (stream != null) {
                    java.util.Map<String, String> headers = new java.util.HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("X-Omnix-Name", Uri.encode(name));
                    headers.put("X-Omnix-Type", mime);
                    if (picked) headers.put("X-Omnix-Picked", "1");
                    boolean supported = name.toLowerCase(Locale.ROOT).matches(".*\\.(pdf|docx?|rtf|txt|md|markdown|csv|tsv|xls|xlsx|ods|ppt|pptx|odp|odt|epub|fb2|cbz|zip|png|jpe?g|svg|webp|gif|avif|bmp|heic|heif|tiff?|json|xml|ya?ml|html|js|css|py|log)");
                    String stable = saved ? id : document.persistable && (supported || !picked) && remember ? remembered.remember(uri) : null;
                    if (stable != null) headers.put("X-Omnix-Saved", stable);
                    actions.remember(stable == null ? id : stable, uri, name, mime);
                    return new WebResourceResponse("application/octet-stream", null, 200, "OK", headers, stream);
                }
            } catch (IOException | RuntimeException ignored) { }
        }
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Unavailable", null, null);
    }

    private String pickedMime(Uri uri, String name) {
        String mime = null;
        try {
            mime = getContentResolver().getType(uri);
        } catch (RuntimeException ignored) { }
        if (mime != null && !"application/octet-stream".equalsIgnoreCase(mime) &&
                mime.matches("[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+")) {
            return mime.toLowerCase(Locale.ROOT);
        }
        int dot = name.lastIndexOf('.');
        String guessed = dot < 0 ? null : MimeTypeMap.getSingleton()
            .getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
        return guessed != null ? guessed : "application/octet-stream";
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        capture=saved==null?null:saved.getString("pendingScan");clearScans();
        updates = new ApkUpdates(this, saved);
        remembered = new RememberedFiles(this);
        actions = new DocumentActions(this, remembered);
        speech = new LocalSpeech(this);
        FrameLayout root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        viewer = new WebView(this);
        pdfExport = new PdfExport(this, viewer);
        viewer.setOnTouchListener(new SidebarGesture(viewer));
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
                if (request.isForMainFrame() && request.hasGesture() && "GET".equals(request.getMethod())) {
                    String url = request.getUrl().toString();
                    if (("https://" + HOST + "/_omnix/camera").equals(url)) photograph();
                    else if (("https://" + HOST + "/_omnix/speech/read").equals(url)) speech.read(v);
                    else if (("https://" + HOST + "/_omnix/speech/stop").equals(url)) speech.stop();
                    else if (!pdfExport.open(request.getUrl()) && !actions.open(request.getUrl(), v)) updates.open(request.getUrl());
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                // This is the only network request the document WebView can make.
                if ("GET".equals(request.getMethod()) && !request.isForMainFrame() &&
                        RELEASE_QUERY.equals(uri.toString())) return null;
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) &&
                    path != null && path.startsWith("/") && !path.contains("..")) {
                    try {
                        if (!request.isForMainFrame() && "GET".equals(request.getMethod()) &&
                                (path.startsWith(INBOX) || path.matches("/saved/[a-f0-9-]{36}")))
                            return openDocument(path, !"1".equals(uri.getQueryParameter("private")));
                        if (!request.isForMainFrame() && "POST".equals(request.getMethod()) &&
                                path.matches("/_omnix/forget/(all|[a-f0-9-]{36})")) {
                            String id = uri.getLastPathSegment();
                            if ("all".equals(id)) { remembered.clear(); actions.clear(); v.post(() -> { speech.stop(); clearScans(); v.clearCache(true); }); } else { remembered.forget(id); actions.forget(id); }
                            return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
                        }
                        if (!request.isForMainFrame() && "GET".equals(request.getMethod()) && path.matches("/_omnix/heif/[a-f0-9-]{36}"))
                            return actions.heifPreview(uri.getLastPathSegment());
                        if ("/_omnix/palette.css".equals(path)) {
                            String css = "";
                            if (android.os.Build.VERSION.SDK_INT >= 31) {
                                int day = getColor(android.R.color.system_accent1_600) & 0xffffff;
                                int night = getColor(android.R.color.system_accent1_200) & 0xffffff;
                                css = String.format(Locale.ROOT, ".app.dynamic{--blue:#%06x}.app.dynamic.dark{--blue:#%06x}.app.dynamic .mobileOpen{background:var(--blue)}", day, night);
                            }
                            return new WebResourceResponse("text/css", "UTF-8", new ByteArrayInputStream(css.getBytes(StandardCharsets.UTF_8)));
                        }
                        if (VERSION.equals(path)) {
                            String version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                            return new WebResourceResponse("text/plain", "UTF-8",
                                new ByteArrayInputStream(version.getBytes(StandardCharsets.UTF_8)));
                        }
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
                            "style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; " +
                            "connect-src 'self' blob: data: " + RELEASES),
                            getAssets().open(path.substring(1)));
                    } catch (IOException | PackageManager.NameNotFoundException ignored) { }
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
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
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
        if (code == ApkUpdates.INSTALL_SETTINGS) {
            updates.onPermissionResult();
            return;
        }
        if (code == CAMERA) {
            if(capture!=null){ Uri uri=scanUri(capture); java.io.File image=new java.io.File(scanDir(),capture);capture=null;
                revokeUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if(result==RESULT_OK && image.length()>0 && image.length()<=128L*1024*1024) queueDocument(uri,"image/jpeg"); else image.delete(); }
            return;
        }
        if (code == PdfExport.SAVE) { pdfExport.finish(result, data); return; }
        if (code == DocumentActions.SAVE) {
            actions.finishSave(result, data);
            return;
        }
        if (code != PICK || pending == null) return;
        ValueCallback<Uri[]> callback = pending;
        pending = null;
        callback.onReceiveValue(null);
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++)
                    addPickedDocument(clip.getItemAt(i).getUri());
            } else addPickedDocument(data.getData());
        }
    }

    private void addPickedDocument(Uri uri) {
        if (uri != null && "content".equals(uri.getScheme())) queueDocument(uri, null);
    }

    @Override protected void onResume() {
        super.onResume();
        updates.onResume();
    }

    @Override protected void onPause() {
        speech.stop();
        updates.onPause();
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putString("pendingScan", capture);
        updates.save(state);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        if(isFinishing()) clearScans();
        pdfExport.close();
        updates.destroy();
        if (pending != null) pending.onReceiveValue(null);
        viewer.destroy();
        super.onDestroy();
    }
}

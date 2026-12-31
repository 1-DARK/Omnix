package app.omnix.viewer;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Acts only on original content URIs received from Android's picker or a sharing app. */
final class DocumentActions {
    static final int SAVE = 43;
    private static final long MAX_BYTES = 128L * 1024 * 1024;
    private static final Pattern LINK = Pattern.compile(
        "https://appassets\\.androidplatform\\.net/_omnix/file/(share|save|print|print-pdf)/([0-9a-f-]{36})");

    private static final class Document {
        final Uri uri;
        final String name, mime;

        Document(Uri uri, String name, String mime) {
            this.uri = uri;
            this.name = name;
            this.mime = mime;
        }
    }

    private final Activity activity;
    private final RememberedFiles remembered;
    private final ConcurrentHashMap<String, Document> originals = new ConcurrentHashMap<>();
    private Document saving;

    DocumentActions(Activity activity, RememberedFiles remembered) {
        this.activity = activity;
        this.remembered = remembered;
    }

    private void share(Document document) {
        Intent send = new Intent(Intent.ACTION_SEND).setType(document.mime)
            .putExtra(Intent.EXTRA_STREAM, document.uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(document.name, document.uri));
        activity.startActivity(Intent.createChooser(send, "Share file"));
    }

    private void shareSaved(String id, Uri uri) {
        new Thread(() -> {
            try {
                String type = activity.getContentResolver().getType(uri);
                String name = "Document";
                try (android.database.Cursor row = activity.getContentResolver().query(uri,
                        new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (row != null && row.moveToFirst() && !row.isNull(0)) name = row.getString(0);
                }
                if (type == null || !type.matches("[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+") || "application/octet-stream".equals(type)) {
                    int dot = name.lastIndexOf('.');
                    type = dot < 0 ? null : android.webkit.MimeTypeMap.getSingleton()
                        .getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(java.util.Locale.ROOT));
                }
                Document document = new Document(uri, name, type == null ? "application/octet-stream" : type);
                activity.runOnUiThread(() -> {
                    if (activity.isFinishing() || activity.isDestroyed() || !uri.equals(remembered.resolve(id))) return;
                    try { share(document); }
                    catch (RuntimeException error) { message("File access expired. Pick the file again to share it."); }
                });
            } catch (RuntimeException error) {
                message("File access expired. Pick the file again to share it.");
            }
        }, "omnix-share-saved").start();
    }

    void remember(String id, Uri uri, String name, String mime) {
        originals.put(id, new Document(uri, name, mime));
    }

    // Decode only an already-open original. This JPEG is used for display, never for Share or Save as.
    android.webkit.WebResourceResponse heifPreview(String id) {
        Document doc=originals.get(id);
        if(doc!=null && (doc.name.toLowerCase(java.util.Locale.ROOT).matches(".*\\.hei[cf]") || "image/heic".equals(doc.mime) || "image/heif".equals(doc.mime))) {
            android.graphics.Bitmap bitmap=null;
            try {
                android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();
                options.inJustDecodeBounds=true;
                try(InputStream in=activity.getContentResolver().openInputStream(doc.uri)){android.graphics.BitmapFactory.decodeStream(in,null,options);}
                if(options.outWidth<=0||options.outHeight<=0)throw new IOException("Missing image decoder");
                options.inSampleSize=1;
                while(Math.max(options.outWidth,options.outHeight)/options.inSampleSize>2500)options.inSampleSize*=2;
                options.inJustDecodeBounds=false;
                try(InputStream in=activity.getContentResolver().openInputStream(doc.uri)){bitmap=android.graphics.BitmapFactory.decodeStream(in,null,options);}
                if(bitmap==null)throw new IOException("Unsupported image");
                java.io.ByteArrayOutputStream jpeg=new java.io.ByteArrayOutputStream();
                if(!bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,88,jpeg))throw new IOException("Cannot encode preview");
                return new android.webkit.WebResourceResponse("image/jpeg",null,200,"OK",java.util.Collections.singletonMap("Cache-Control","no-store"),new java.io.ByteArrayInputStream(jpeg.toByteArray()));
            } catch(IOException|RuntimeException ignored) { } finally { if(bitmap!=null) bitmap.recycle(); }
        }
        return new android.webkit.WebResourceResponse("text/plain","UTF-8",415,"Unsupported image",null,null);
    }
    void forget(String id) { originals.remove(id); }
    void clear() { originals.clear(); }

    boolean open(Uri route, WebView viewer) {
        Matcher match = LINK.matcher(route.toString());
        if (!match.matches()) return false;
        String id = match.group(2);
        String action = match.group(1);
        Document document = originals.get(id);
        if (document == null) {
            Uri saved = "share".equals(action) ? remembered.resolve(id) : null;
            if (saved != null) shareSaved(id, saved);
            else message("Reopen the file to use this action.");
            return true;
        }
        try {
            switch (action) {
                case "share":
                    share(document);
                    break;
                case "save":
                    if (saving != null) break;
                    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(document.mime)
                        .putExtra(Intent.EXTRA_TITLE, document.name);
                    saving = document;
                    try {
                        activity.startActivityForResult(create, SAVE);
                    } catch (RuntimeException error) {
                        saving = null;
                        throw error;
                    }
                    break;
                case "print-pdf":
                    PrintManager manager = activity.getSystemService(PrintManager.class);
                    if (manager == null) throw new IllegalStateException("No print service");
                    manager.print(document.name, new PdfPrint(activity, document.uri, document.name), null);
                    break;
                case "print":
                    PrintManager printer = activity.getSystemService(PrintManager.class);
                    if (printer == null) throw new IllegalStateException("No print service");
                    printer.print(document.name, viewer.createPrintDocumentAdapter(document.name),
                        new PrintAttributes.Builder().build());
                    break;
            }
        } catch (RuntimeException error) {
            message("Couldn't open this action. Reopen the file and try again.");
        }
        return true;
    }

    void finishSave(int result, Intent data) {
        Document document = saving;
        saving = null;
        if (document == null || result != Activity.RESULT_OK || data == null) return;
        Uri target = data.getData();
        if (target == null || !"content".equals(target.getScheme()) || document.uri.equals(target)) {
            message("Choose a different file for the copy.");
            return;
        }
        new Thread(() -> {
            boolean saved = false;
            try (InputStream source = activity.getContentResolver().openInputStream(document.uri)) {
                if (source == null) throw new IOException("Original unavailable");
                try (OutputStream copy = activity.getContentResolver().openOutputStream(target, "wt")) {
                    if (copy == null) throw new IOException("Destination unavailable");
                    byte[] buffer = new byte[32768];
                    long size = 0;
                    int count;
                    while ((count = source.read(buffer)) != -1) {
                        size += count;
                        if (size > MAX_BYTES) throw new IOException("File exceeds the size limit");
                        copy.write(buffer, 0, count);
                    }
                }
                saved = true;
            } catch (IOException | RuntimeException error) {
                message("Couldn't save the copy. Reopen the original and try again.");
            }
            if (saved) message("Copy saved");
        }, "omnix-save-copy").start();
    }

    private void message(String text) {
        activity.runOnUiThread(() -> Toast.makeText(activity, text, Toast.LENGTH_LONG).show());
    }
}

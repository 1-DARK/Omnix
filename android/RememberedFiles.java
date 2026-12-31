package app.omnix.viewer;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import java.util.Map;
import java.util.UUID;

/** Only picker-selected documents are eligible; never persist incoming share grants. */
final class RememberedFiles {
    private final Context context;
    private final SharedPreferences files;
    RememberedFiles(Context context) {
        this.context = context;
        files = context.getSharedPreferences("selected-files", Context.MODE_PRIVATE);
    }
    synchronized String remember(Uri uri) {
        String value = uri.toString();
        Map<String, ?> entries = files.getAll();
        String id = null;
        for (Map.Entry<String, ?> entry : entries.entrySet())
            if (value.equals(entry.getValue())) { id = entry.getKey(); break; }
        if (id == null && entries.size() >= 100) return null;
        try {
            context.getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException unsupported) { return null; }
        if (id == null) {
            id = UUID.randomUUID().toString();
            files.edit().putString(id, value).apply();
        }
        return id;
    }
    synchronized Uri resolve(String id) {
        String value = files.getString(id, null);
        return value == null ? null : Uri.parse(value);
    }
    synchronized void forget(String id) {
        Uri uri = resolve(id);
        if (uri == null) return;
        try { context.getContentResolver().releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
        catch (SecurityException ignored) { }
        files.edit().remove(id).apply();
    }
    synchronized void clear() { for (String id : files.getAll().keySet()) forget(id); }
}

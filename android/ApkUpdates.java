package app.omnix.viewer;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

final class ApkUpdates {
    static final int INSTALL_SETTINGS = 42;
    private static final int MAX_BYTES = 64 * 1024 * 1024;
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String DOWNLOAD_ROOT = "https://github.com/1-DARK/Omnix/releases/download/";
    private static final String NUMBER = "(?:0|[1-9][0-9]{0,15})";
    private static final String VERSION = NUMBER + "\\." + NUMBER + "\\." + NUMBER;
    private static final Pattern UPDATE_LINK = Pattern.compile(Pattern.quote(ORIGIN) +
        "/_omnix/update/v(" + VERSION + ")");
    private static final String PENDING_VERSION = "update.pendingVersion";

    private final Activity activity;
    private String pendingVersion;
    private AlertDialog progress;
    private Thread worker;
    private File readyApk;
    private boolean resumed;

    ApkUpdates(Activity activity, Bundle state) {
        this.activity = activity;
        if (state != null) pendingVersion = state.getString(PENDING_VERSION);
    }

    void save(Bundle state) { state.putString(PENDING_VERSION, pendingVersion); }

    void onResume() {
        resumed = true;
        installIfReady();
    }

    void onPause() { resumed = false; }

    void destroy() {
        cancelDownload();
        if (readyApk != null) readyApk.delete();
    }

    void open(Uri uri) {
        Matcher link = UPDATE_LINK.matcher(uri.toString());
        if (!link.matches() || worker != null || pendingVersion != null || readyApk != null) return;
        String version = link.group(1);
        if (activity.getPackageManager().canRequestPackageInstalls()) {
            beginDownload(version);
        } else {
            new AlertDialog.Builder(activity)
                .setTitle("Allow Omnix updates")
                .setMessage("Allow Omnix to install updates in Android settings. Android will still ask you to confirm each installation.")
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Open settings", (dialog, button) -> {
                    try {
                        pendingVersion = version;
                        activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.fromParts("package", activity.getPackageName(), null)), INSTALL_SETTINGS);
                    } catch (RuntimeException unavailable) {
                        pendingVersion = null;
                        message("Android doesn't allow changing this setting on this device.");
                    }
                }).show();
        }
    }

    void onPermissionResult() {
        String version = pendingVersion;
        pendingVersion = null;
        if (version == null || !version.matches(VERSION)) return;
        if (activity.getPackageManager().canRequestPackageInstalls()) beginDownload(version);
        else message("Allow installations from Omnix in Android settings to update.");
    }

    private void beginDownload(String version) {
        progress = new AlertDialog.Builder(activity)
            .setTitle("Downloading Omnix " + version)
            .setMessage("The Android installer will open when the download is ready.")
            .setNegativeButton("Cancel", (dialog, button) -> cancelDownload())
            .setOnCancelListener(dialog -> cancelDownload()).show();
        worker = new Thread(() -> {
            File apk = null;
            try {
                apk = download(version);
                verify(apk, version);
                File verified = apk;
                Thread task = Thread.currentThread();
                activity.runOnUiThread(() -> finish(task, verified));
            } catch (IOException | PackageManager.NameNotFoundException | RuntimeException failed) {
                if (apk != null) apk.delete();
                Thread task = Thread.currentThread();
                activity.runOnUiThread(() -> finish(task, null));
            }
        }, "omnix-update");
        worker.start();
    }

    private void cancelDownload() {
        if (worker != null) worker.interrupt();
        worker = null;
        dismissProgress();
    }

    private void dismissProgress() {
        if (progress != null) progress.dismiss();
        progress = null;
    }

    private void finish(Thread task, File apk) {
        if (worker != task) {
            if (apk != null) apk.delete();
            return;
        }
        worker = null;
        dismissProgress();
        if (apk == null) {
            message("Couldn't download or verify the update. Please try again.");
            return;
        }
        readyApk = apk;
        installIfReady();
    }

    private File download(String version) throws IOException {
        File folder = UpdateApkProvider.directory(activity);
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Update cache unavailable");
        File[] cached = folder.listFiles();
        long cutoff = System.currentTimeMillis() - 24L * 60 * 60 * 1000;
        if (cached != null) for (File file : cached) if (file.lastModified() < cutoff) file.delete();
        File apk = new File(folder, "update-" + UUID.randomUUID() + ".apk");
        URL url = new URL(DOWNLOAD_ROOT + "v" + version + "/Omnix-Android.apk");
        boolean complete = false;
        try {
            for (int hop = 0; hop <= 4; hop++) {
                checkInterrupted();
                if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                        (url.getPort() != -1 && url.getPort() != 443) ||
                        !("release-assets.githubusercontent.com".equals(url.getHost()) ||
                            "objects.githubusercontent.com".equals(url.getHost()) ||
                            (hop == 0 && "github.com".equals(url.getHost())))) {
                    throw new IOException("Unexpected update server");
                }
                HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
                try {
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(15000);
                    int status = connection.getResponseCode();
                    if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                        String location = connection.getHeaderField("Location");
                        if (location == null) throw new IOException("Missing redirect");
                        url = new URL(url, location);
                        continue;
                    }
                    long size = connection.getContentLengthLong();
                    if (status != 200 || size > MAX_BYTES) throw new IOException("Bad update response");
                    try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
                        byte[] buffer = new byte[32768];
                        long count = 0;
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            checkInterrupted();
                            count += read;
                            if (count > MAX_BYTES) throw new IOException("Update too large");
                            out.write(buffer, 0, read);
                        }
                        if (count == 0 || (size >= 0 && count != size)) throw new IOException("Incomplete update");
                    }
                    complete = true;
                    return apk;
                } finally {
                    connection.disconnect();
                }
            }
            throw new IOException("Too many redirects");
        } finally {
            if (!complete) apk.delete();
        }
    }

    private static void checkInterrupted() throws IOException {
        if (Thread.currentThread().isInterrupted()) throw new IOException("Cancelled");
    }

    @SuppressWarnings("deprecation")
    private void verify(File apk, String version) throws PackageManager.NameNotFoundException, IOException {
        PackageManager packages = activity.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = packages.getPackageInfo(activity.getPackageName(), flags);
        PackageInfo update = packages.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (update == null || !installed.packageName.equals(update.packageName) ||
                !version.equals(update.versionName) || versionCode(update) <= versionCode(installed)) {
            throw new IOException("Unexpected update package");
        }
        Signature[] current = signers(installed);
        Signature[] candidate = signers(update);
        if (current == null || current.length == 0 || candidate == null ||
                !new HashSet<>(Arrays.asList(current)).equals(new HashSet<>(Arrays.asList(candidate)))) {
            throw new IOException("Update signing certificate doesn't match");
        }
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private void installIfReady() {
        if (!resumed || readyApk == null) return;
        File apk = readyApk;
        readyApk = null;
        Uri uri = UpdateApkProvider.uriFor(activity, apk);
        Intent install = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, UpdateApkProvider.MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        install.setClipData(ClipData.newRawUri("Omnix update", uri));
        try {
            List<ResolveInfo> handlers = activity.getPackageManager().queryIntentActivities(install,
                PackageManager.MATCH_DEFAULT_ONLY | PackageManager.MATCH_SYSTEM_ONLY);
            if (handlers.isEmpty()) throw new IllegalStateException("No system installer");
            ResolveInfo installer = handlers.get(0);
            install.setClassName(installer.activityInfo.packageName, installer.activityInfo.name);
            activity.startActivity(install);
        } catch (RuntimeException failed) {
            apk.delete();
            message("Couldn't open Android's installer. Check whether installations from Omnix are allowed.");
        }
    }

    private void message(String text) {
        Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
    }
}

package app.omnix.updatecheck;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.UUID;

/** Runs only in the CI instrumentation APK; no test hooks are shipped in Omnix. */
public final class UpdateInstallTest extends Instrumentation {
    private static final String APP = "app.omnix.viewer";

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            exerciseUpdate();
            result.putString("stream", "\nOmnix verified the update and opened the Android update confirmation.\n");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable error) {
            result.putString("stream", "\n" + android.util.Log.getStackTraceString(error));
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private void exerciseUpdate() throws Exception {
        Activity activity = startActivitySync(new Intent(Intent.ACTION_MAIN)
            .setClassName(APP, APP + ".MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            throw new AssertionError("CI installer permission was not granted");
        }
        Field controllerField = activity.getClass().getDeclaredField("updates");
        controllerField.setAccessible(true);
        Object controller = controllerField.get(activity);
        Class<?> updater = controller.getClass();
        Method download = updater.getDeclaredMethod("download", String.class);
        download.setAccessible(true);
        Method verify = updater.getDeclaredMethod("verify", File.class, String.class);
        verify.setAccessible(true);
        File old = (File) download.invoke(controller, "0.1.3");
        try {
            verify.invoke(controller, old, "0.1.3");
            throw new AssertionError("An older release was accepted");
        } catch (InvocationTargetException rejected) {
            if (!(rejected.getCause() instanceof java.io.IOException)) throw rejected;
        } finally {
            old.delete();
        }

        File candidate = new File(new File(activity.getCacheDir(), "updates"),
            "update-" + UUID.randomUUID() + ".apk");
        try (InputStream in = getContext().getAssets().open("candidate.apk");
                FileOutputStream out = new FileOutputStream(candidate)) {
            byte[] bytes = new byte[8192];
            int count;
            while ((count = in.read(bytes)) != -1) out.write(bytes, 0, count);
        }
        verify.invoke(controller, candidate, "99.0.0");
        Field ready = updater.getDeclaredField("readyApk");
        ready.setAccessible(true);
        Method install = updater.getDeclaredMethod("installIfReady");
        install.setAccessible(true);
        runOnMainSync(() -> {
            try {
                ready.set(controller, candidate);
                install.invoke(controller);
            } catch (ReflectiveOperationException error) {
                throw new IllegalStateException(error);
            }
        });
        for (int i = 0; i < 30; i++) {
            AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
            if (root != null && root.getPackageName() != null &&
                    !APP.contentEquals(root.getPackageName()) &&
                    root.findAccessibilityNodeInfosByText("Update").stream().anyMatch(node ->
                        node.isClickable() && "Update".contentEquals(node.getText() == null ? "" : node.getText()))) {
                return;
            }
            SystemClock.sleep(500);
        }
        throw new AssertionError("Android never presented its Update confirmation");
    }
}

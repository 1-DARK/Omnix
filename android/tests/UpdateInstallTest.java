package app.omnix.updatecheck;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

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
            result.putString("stream", "\nOmnix Office previews, sidebar swipes, pinch zoom, and Android update confirmation passed.\n");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable error) {
            result.putString("stream", "\n" + android.util.Log.getStackTraceString(error));
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private void exerciseUpdate() throws Exception {
        Activity activity = startActivitySync(new Intent(Intent.ACTION_MAIN)
            .setClassName(APP, APP + ".MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Field viewerField = activity.getClass().getDeclaredField("viewer");
        viewerField.setAccessible(true);
        WebView viewer = (WebView) viewerField.get(activity);
        exerciseOffice(viewer);
        exercisePinch(viewer);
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

    private void exerciseOffice(WebView viewer) throws Exception {
        waitForJs(viewer, "Boolean(document.querySelector('#picker'))");
        String[][] files = {{"route.xlsx", "North"}, {"route.xls", "Trail distance"},
            {"route.pptx", "South Island"}, {"route.ppt", "Legacy route"}, {"route.odp", "Open trail"}};
        for (String[] file : files) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = getContext().getAssets().open(file[0])) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) != -1) bytes.write(buffer, 0, read);
            }
            String base64 = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            evaluate(viewer, "(() => { const picker = document.querySelector('#picker'); " +
                "const data = new DataTransfer(); data.items.add(new File([Uint8Array.from(atob('" +
                base64 + "'), c => c.charCodeAt(0))], '" + file[0] + "')); picker.files = data.files; " +
                "picker.dispatchEvent(new Event('change', {bubbles: true})); return true; })()");
            waitForJs(viewer, "Boolean(document.querySelector('.viewer:not([hidden]) .mount:not([hidden])')" +
                "?.textContent.includes('" + file[1] + "'))");
            evaluate(viewer, "document.querySelector('[aria-label=\"Close tab\"]').click(); true");
            waitForJs(viewer, "!document.querySelector('.viewer:not([hidden])')");
        }
    }

    private void exercisePinch(WebView viewer) throws Exception {
        waitForJs(viewer, "Boolean(document.querySelector('#picker'))");
        evaluate(viewer, "(() => { const picker = document.querySelector('#picker'); " +
            "const data = new DataTransfer(); data.items.add(new File(['# Field notes'], " +
            "'Field notes.md', {type: 'text/markdown'})); picker.files = data.files; " +
            "picker.dispatchEvent(new Event('change', {bubbles: true})); return true; })()");
        waitForJs(viewer, "Boolean(document.querySelector('.viewer:not([hidden]) .article h1'))");
        int[] bounds = new int[2];
        runOnMainSync(() -> {
            bounds[0] = viewer.getWidth();
            bounds[1] = viewer.getHeight();
        });
        float x = bounds[0] * 0.5f;
        float y = bounds[1] * 0.55f;
        float radius = bounds[0] * 0.12f;
        String zoom = "document.querySelector('[title=\"Reset zoom\"]').textContent";
        evaluate(viewer, "window.pinchEvents = []; for (const name of ['touchstart', 'touchmove', 'touchcancel', 'touchend']) " +
            "document.addEventListener(name, e => pinchEvents.push([name, e.cancelable, e.touches.length]), true)");
        SystemClock.sleep(200);
        exerciseSidebar(viewer, bounds[0], y);
        pinch(viewer, x, y, radius, radius * 1.5f);
        waitForZoom(viewer, zoom, 150);
        pinch(viewer, x, y, radius, radius * 0.5f);
        waitForZoom(viewer, zoom, 75);
    }

    private void exerciseSidebar(WebView viewer, int width, float y) throws Exception {
        String sidebar = "Boolean(document.querySelector('.app aside'))";
        waitForJs(viewer, "!" + sidebar);
        swipe(viewer, y, width * 0.10f, width * 0.50f);
        waitForJs(viewer, sidebar);
        swipe(viewer, y, width * 0.42f, width * 0.10f);
        waitForJs(viewer, "!" + sidebar);
    }

    private void swipe(WebView viewer, float y, float from, float to) {
        long start = SystemClock.uptimeMillis();
        touch(viewer, start, MotionEvent.ACTION_DOWN, y, from);
        for (int step = 1; step <= 5; step++) {
            SystemClock.sleep(45);
            touch(viewer, start, MotionEvent.ACTION_MOVE, y, from + (to - from) * step / 5);
        }
        touch(viewer, start, MotionEvent.ACTION_UP, y, to);
    }

    private void pinch(WebView viewer, float x, float y, float from, float to) {
        long start = SystemClock.uptimeMillis();
        touch(viewer, start, MotionEvent.ACTION_DOWN, y, x - from);
        touch(viewer, start, MotionEvent.ACTION_POINTER_DOWN | (1 << MotionEvent.ACTION_POINTER_INDEX_SHIFT),
            y, x - from, x + from);
        for (int step = 1; step <= 5; step++) {
            SystemClock.sleep(45);
            float radius = from + (to - from) * step / 5;
            touch(viewer, start, MotionEvent.ACTION_MOVE, y, x - radius, x + radius);
        }
        SystemClock.sleep(80);
        touch(viewer, start, MotionEvent.ACTION_POINTER_UP | (1 << MotionEvent.ACTION_POINTER_INDEX_SHIFT),
            y, x - to, x + to);
        touch(viewer, start, MotionEvent.ACTION_UP, y, x - to);
    }

    private void waitForZoom(WebView viewer, String zoom, int expected) throws Exception {
        // WebView can round the injected physical pixels to whole CSS pixels.
        try {
            waitForJs(viewer, "Math.abs(parseFloat(" + zoom + ") - " + expected +
                ") <= 3 && visualViewport.scale === 1");
        } catch (AssertionError error) {
            throw new AssertionError("Expected zoom near " + expected + "% but got " +
                evaluate(viewer, "[" + zoom + ", visualViewport.scale, window.pinchEvents]"), error);
        }
    }

    private String evaluate(WebView viewer, String javascript) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        runOnMainSync(() -> viewer.evaluateJavascript(javascript, answer -> {
            value.set(answer);
            done.countDown();
        }));
        if (!done.await(15, TimeUnit.SECONDS)) throw new AssertionError("WebView did not respond: " + javascript);
        return value.get();
    }

    private void waitForJs(WebView viewer, String condition) throws Exception {
        for (int i = 0; i < 30; i++) {
            if ("true".equals(evaluate(viewer, condition))) return;
            SystemClock.sleep(200);
        }
        throw new AssertionError("WebView never reached: " + condition);
    }

    private void touch(WebView viewer, long start, int action, float y, float... xs) {
        MotionEvent.PointerProperties[] fingers = new MotionEvent.PointerProperties[xs.length];
        MotionEvent.PointerCoords[] points = new MotionEvent.PointerCoords[xs.length];
        for (int i = 0; i < xs.length; i++) {
            fingers[i] = new MotionEvent.PointerProperties();
            fingers[i].id = i;
            fingers[i].toolType = MotionEvent.TOOL_TYPE_FINGER;
            points[i] = new MotionEvent.PointerCoords();
            points[i].x = xs[i];
            points[i].y = y;
            points[i].pressure = 1;
            points[i].size = 1;
        }
        MotionEvent event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, xs.length,
            fingers, points, 0, 0, 1, 1, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        try {
            runOnMainSync(() -> viewer.dispatchTouchEvent(event));
        } finally {
            event.recycle();
        }
    }
}

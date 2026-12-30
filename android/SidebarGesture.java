package app.omnix.viewer;

import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;

/** Reports one-finger swipes even when WebView consumes the DOM touch sequence for panning. */
final class SidebarGesture implements View.OnTouchListener {
    private final WebView viewer;
    private final float density;
    private float x, y;
    private boolean single;

    SidebarGesture(WebView viewer) {
        this.viewer = viewer;
        density = viewer.getResources().getDisplayMetrics().density;
    }

    @Override public boolean onTouch(View view, MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                single = viewer.getWidth() / density <= 620;
                x = event.getX() / density;
                y = event.getY() / density;
                break;
            case MotionEvent.ACTION_POINTER_DOWN:
            case MotionEvent.ACTION_CANCEL:
                single = false;
                break;
            case MotionEvent.ACTION_UP:
                if (single) {
                    float startX = x, startY = y;
                    float dx = event.getX() / density - startX;
                    float dy = event.getY() / density - startY;
                    if (Math.abs(dx) >= 64 && Math.abs(dx) >= Math.abs(dy) * 1.5f) {
                        viewer.post(() -> viewer.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('omnix-sidebar-swipe',{detail:{x:" + startX +
                            ",y:" + startY + ",dx:" + dx + ",dy:" + dy + "}}))", null));
                    }
                }
                single = false;
                break;
        }
        // Keep scrolling, taps and pinch zoom in WebView working as usual.
        return false;
    }
}

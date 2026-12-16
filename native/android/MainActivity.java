package ru.dagstudio.player;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String STATUS_BAR_COLOR_KEY = "player_status_bar";
    private int statusInset = -1;
    // Match the native reserved strip to the active player header, including before the WebView loads.
    private int statusBarBackground = Color.rgb(16, 15, 20);
    private final Runnable saveStatusBarColor = () ->
        getPreferences(MODE_PRIVATE).edit().putInt(STATUS_BAR_COLOR_KEY, statusBarBackground).apply();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        statusBarBackground = getPreferences(MODE_PRIVATE).getInt(STATUS_BAR_COLOR_KEY, statusBarBackground);
        registerPlugin(DAGCarModePlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && Build.VERSION.SDK_INT < 35) {
            WindowManager.LayoutParams layout = window.getAttributes();
            layout.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(layout);
        }
        View content = findViewById(android.R.id.content);
        int bars = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets safe = insets.getInsets(bars);
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            // Reserve the status bar in the native layout, in physical pixels.
            // Every WebView screen (including fixed dialogs) starts below it.
            int top = Math.max(safe.top, insets.getInsetsIgnoringVisibility(
                WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()).top);
            if (top == 0) {
                // Some car firmwares report zero despite drawing a visible status bar.
                int resource = getResources().getIdentifier("status_bar_height", "dimen", "android");
                int standard = resource != 0 ? getResources().getDimensionPixelSize(resource) : 0;
                top = Math.max(standard, Math.round(24 * getResources().getDisplayMetrics().density));
            }
            view.setPadding(safe.left, top, safe.right, Math.max(safe.bottom, keyboard.bottom));
            if (top != statusInset) {
                statusInset = top;
                publishStatusInset(getBridge().getWebView());
            }
            return new WindowInsetsCompat.Builder(insets).setInsets(bars, Insets.NONE).build();
        });
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                publishStatusInset(view);
                view.postDelayed(() -> publishStatusInset(view), 350L);
            }
        });
        ViewCompat.requestApplyInsets(content);
        applySystemBars();
    }

    private void publishStatusInset(WebView view) {
        if (view == null || statusInset < 0) return;
        // The WebView is already below the bar. Do not reserve it again in CSS.
        view.evaluateJavascript("if(document.documentElement){" +
            "document.documentElement.style.setProperty('--dag-status-inset-top','0px');" +
            "document.documentElement.setAttribute('data-dag-native-top-reserved','1');}", null);
    }

    @Override
    public void onResume() {
        super.onResume();
        applySystemBars();
        refreshStatusInset();
    }

    private void refreshStatusInset() {
        View content = findViewById(android.R.id.content);
        if (content != null) ViewCompat.requestApplyInsets(content);
        if (getBridge() == null) return;
        WebView web = getBridge().getWebView();
        if (web != null) {
            publishStatusInset(web);
            web.postDelayed(() -> publishStatusInset(web), 350L);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applySystemBars();
            refreshStatusInset();
        }
    }

    void setStatusBarTheme(String color) {
        statusBarBackground = Color.parseColor(color);
        applySystemBars();
        // Rainbow updates continuously. Persist only after the color settles.
        View decor = getWindow().getDecorView();
        decor.removeCallbacks(saveStatusBarColor);
        decor.postDelayed(saveStatusBarColor, 1000L);
    }

    @Override
    protected void onDestroy() {
        getWindow().getDecorView().removeCallbacks(saveStatusBarColor);
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    void applySystemBars() {
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN |
            WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        // Native top padding exposes the Activity background, not the WebView.
        // Paint both native layers so a transparent bar never reveals the light default theme.
        window.setBackgroundDrawable(new ColorDrawable(statusBarBackground));
        View content = findViewById(android.R.id.content);
        if (content != null) content.setBackgroundColor(statusBarBackground);
        // Older head units may draw their own light scrim for a transparent status bar.
        // Use the identical player header color there; Android 15+ uses edge-to-edge.
        if (Build.VERSION.SDK_INT < 35) {
            window.setStatusBarColor(statusBarBackground);
        } else {
            window.setStatusBarColor(Color.TRANSPARENT);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.show(WindowInsetsCompat.Type.statusBars());
        controller.setAppearanceLightStatusBars(false);
    }

    @Override public boolean onKeyDown(int keyCode, KeyEvent event) {
        // Fallback for TEYES firmware that sends key events to the active
        // Activity instead of the Android MediaSession.
        if (event.getRepeatCount() == 0) {
            switch (keyCode) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                case KeyEvent.KEYCODE_HEADSETHOOK:
                    DAGCarModePlugin.notifyMediaCommand("toggle"); return true;
                case KeyEvent.KEYCODE_MEDIA_PLAY:
                    DAGCarModePlugin.notifyMediaCommand("play"); return true;
                case KeyEvent.KEYCODE_MEDIA_PAUSE:
                case KeyEvent.KEYCODE_MEDIA_STOP:
                    DAGCarModePlugin.notifyMediaCommand("pause"); return true;
                case KeyEvent.KEYCODE_MEDIA_NEXT:
                    DAGCarModePlugin.notifyMediaCommand("next"); return true;
                case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                    DAGCarModePlugin.notifyMediaCommand("previous"); return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }
}

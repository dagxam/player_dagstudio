package ru.dagstudio.player;

import android.graphics.Color;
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
    private int statusInset;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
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
            view.setPadding(safe.left, 0, safe.right, Math.max(safe.bottom, keyboard.bottom));
            int top = Math.round(safe.top / getResources().getDisplayMetrics().density);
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
            }
        });
        ViewCompat.requestApplyInsets(content);
        applySystemBars();
    }

    private void publishStatusInset(WebView view) {
        view.evaluateJavascript("if(document.documentElement)document.documentElement.style.setProperty(" +
            "'--dag-status-inset-top','" + statusInset + "px');", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        applySystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applySystemBars();
    }

    @SuppressWarnings("deprecation")
    void applySystemBars() {
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN |
            WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.TRANSPARENT);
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

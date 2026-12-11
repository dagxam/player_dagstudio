package ru.dagstudio.player;

import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private int statusBarColor = 0xff141a20;

    public void setPlayerStatusBarColor(int color) {
        statusBarColor = color;
        getPreferences(MODE_PRIVATE).edit().putInt("player_status_bar", color).apply();
        applySystemBars();
    }
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DAGCarModePlugin.class);
        super.onCreate(savedInstanceState);
        statusBarColor = getPreferences(MODE_PRIVATE).getInt("player_status_bar", 0xff141a20);
        if (Build.VERSION.SDK_INT >= 35) {
            // Edge-to-edge windows draw behind the status bar. Reserve its
            // actual height once, including any taller camera cutout.
            View content = findViewById(android.R.id.content);
            final int baseTop = content.getPaddingTop();
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                int top = insets.getInsets(WindowInsets.Type.statusBars()
                    | WindowInsets.Type.displayCutout()).top;
                view.setPadding(view.getPaddingLeft(), baseTop + top,
                    view.getPaddingRight(), view.getPaddingBottom());
                // Children still receive side, navigation and keyboard insets.
                return insets.inset(0, top, 0, 0);
            });
            content.requestApplyInsets();
        }
        getWindow().getDecorView().post(this::applySystemBars);
    }

    @Override
    public void onResume() {
        super.onResume();
        applySystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // OEM car launchers sometimes restore the status bar after a dialog/ACC wakeup.
        if (hasFocus) applySystemBars();
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars() {
        final Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        if (Build.VERSION.SDK_INT >= 35) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(android.graphics.Color.TRANSPARENT);
            findViewById(android.R.id.content).setBackgroundColor(statusBarColor);
        } else {
            window.setStatusBarColor(statusBarColor);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (Build.VERSION.SDK_INT < 35) window.setDecorFitsSystemWindows(true);
            final WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.show(WindowInsets.Type.statusBars());
                controller.setSystemBarsAppearance(0,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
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

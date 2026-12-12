package app.limitless.mobile;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(LimitlessDevicePlugin.class);
        super.onCreate(state);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null) {
                    goBackInActivity();
                } else {
                    bridge.getWebView().evaluateJavascript("""
                        (() => {
                            const dialogs = document.querySelectorAll('dialog[open]');
                            const dialog = dialogs[dialogs.length - 1];
                            if (!dialog) return false;
                            dialog.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true }));
                            return true;
                        })()
                        """, handled -> {
                        if ("true".equals(handled)) return;
                        if (bridge.getWebView().canGoBack()) bridge.getWebView().goBack();
                        else goBackInActivity();
                    });
                }
            }

            private void goBackInActivity() {
                setEnabled(false);
                try {
                    getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(true);
                }
            }
        });
    }
}

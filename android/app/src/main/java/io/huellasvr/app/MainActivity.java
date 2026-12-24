package io.huellasvr.app;

import android.os.Bundle;
import android.view.Display;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        fijarPantalla60Hz();
        // el modo visor pide ocultar la barra de estado y la de navegación (reloj, wifi, botones de Android): se ve solo el juego
        getBridge().getWebView().addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void setImmersive(final boolean on) { runOnUiThread(() -> inmersivo(on)); }
        }, "HuellasNative");
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && visorInmersivo) inmersivo(true);   // al volver de otra app o tras un gesto del sistema
    }

    private boolean visorInmersivo = false;

    private void inmersivo(boolean on) {
        try {
            visorInmersivo = on;
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (on) {
                c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                c.show(WindowInsetsCompat.Type.systemBars());
            }
        } catch (Throwable ignorado) { /* sin control de barras: queda como estaba */ }
    }

    /** El juego va siempre a 60 fps: pide al sistema que la pantalla también funcione a 60 Hz (en pantallas de 90/120/144 Hz
     *  60 fps no se reparten parejos y se ven a tirones). Elige el modo de 60 Hz con la misma resolución que el actual. */
    private void fijarPantalla60Hz() {
        try {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.preferredRefreshRate = 60f;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                Display d = getWindowManager().getDefaultDisplay();
                Display.Mode actual = d.getMode();
                for (Display.Mode m : d.getSupportedModes()) {
                    if (m.getPhysicalWidth() == actual.getPhysicalWidth() && m.getPhysicalHeight() == actual.getPhysicalHeight()
                            && Math.abs(m.getRefreshRate() - 60f) < 0.5f) {
                        lp.preferredDisplayModeId = m.getModeId();
                        break;
                    }
                }
            }
            getWindow().setAttributes(lp);
        } catch (Throwable ignorado) { /* sin control de refresco: el tope de 60 fps del juego igual se mantiene */ }
    }
}

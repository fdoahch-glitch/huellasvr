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

            /** Guarda el informe de rendimiento como archivo en Descargas (el WebView no sabe descargar blobs).
             *  Devuelve el lugar donde quedó, o "" si no se pudo. Además lo deja en el portapapeles. */
            @JavascriptInterface
            public String guardarInforme(final String nombre, final String texto) {
                copiarAlPortapapeles(texto);
                return escribirDescarga(nombre, texto);
            }
        }, "HuellasNative");
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && visorInmersivo) inmersivo(true);   // al volver de otra app o tras un gesto del sistema
    }

    private boolean visorInmersivo = false;

    private String escribirDescarga(String nombre, String texto) {
        try {
            byte[] datos = texto.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                android.content.ContentValues v = new android.content.ContentValues();
                v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, nombre);
                v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "application/json");
                v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                android.net.Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "";
                try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                    if (os == null) return "";
                    os.write(datos);
                }
                return "Descargas/" + nombre;
            }
            java.io.File dir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
            if (dir == null) return "";
            java.io.File f = new java.io.File(dir, nombre);
            try (java.io.FileOutputStream os = new java.io.FileOutputStream(f)) { os.write(datos); }
            return f.getAbsolutePath();
        } catch (Throwable e) { return ""; }
    }

    private void copiarAlPortapapeles(final String texto) {
        runOnUiThread(() -> {
            try {
                android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("Informe Huellas VR", texto));
            } catch (Throwable ignorado) { /* sin portapapeles */ }
        });
    }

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

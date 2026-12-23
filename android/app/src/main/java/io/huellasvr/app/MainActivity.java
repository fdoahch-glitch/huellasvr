package io.huellasvr.app;

import android.os.Bundle;
import android.view.Display;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        fijarPantalla60Hz();
    }

    @Override
    protected void onResume() {
        super.onResume();
        fijarPantalla60Hz();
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

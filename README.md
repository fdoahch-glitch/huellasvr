# HUELLAS VR

Experiencia web 3D educativa sobre cinco dinosaurios chilenos. Motor Babylon.js, renderizado WebGL2 y escenarios procedurales locales.

## Desarrollo

Requisitos: Node.js 20.19+ o 22.12+ y npm.

```bash
npm ci
npm run dev
```

## Comprobaciones

```bash
npm run typecheck
npm test
npm run build
npm run preview
npm run test:e2e
```

La compilación sirve la aplicación desde archivos estáticos. Babylon.js se resuelve desde la dependencia npm y queda incorporado al bundle; no se usa CDN. `package-lock.json` fija las versiones para instalaciones reproducibles.

## Mundos construidos

- Tolar — Atacamatitan chilensis.
- Hornitos — Arackar licanantay.
- Toqui — Chilesaurus diegosuarezi.
- Dorotea superior — Gonkoken nanoi.
- Dorotea inferior — Stegouros elengassen.

### Controles y realidad virtual

- **Mandos (Xbox, PlayStation, genéricos USB/Bluetooth y controles remotos de visor VR):** se detectan solos por la Gamepad API. Stick izquierdo o cruceta caminan (analógico, con aceleración suave), stick derecho mira, RT o clic de stick corren, A inspecciona, B cierra, X cambia la hora, Y la lluvia, LB cambia el balanceo al caminar (también la tecla B), RB o Start entran/salen del visor, Select (1,2 s) vuelve al inicio. En la portada el stick o la cruceta mueven el foco y A elige. El balanceo (sin / suave / normal) se guarda en `huellasCaminar` o con `?caminar=0|1|2`; en el visor solo sube y baja un poco para no marear. El proyecto no usa WebXR (ver `docs/seguimiento-etapas.md`), así que los mandos de VR funcionan en la medida en que el navegador los exponga como gamepad.
- **PC:** arrastrar con ratón para orbitar, rueda para zoom y teclas WASD o flechas para mover la cámara.
- **Móvil/tablet:** arrastrar y pellizcar sobre el escenario, más cruceta táctil y botones de zoom con pulsación continua.
- **Casco Cardboard sencillo:** botón «Modo casco» con dos vistas estereoscópicas lado a lado y orientación mediante giroscopio/acelerómetro (`DeviceOrientationEvent`). No utiliza WebXR ni requiere un visor avanzado.
- **Permisos y compatibilidad:** el modo casco necesita HTTPS (o localhost), sensores disponibles y permiso del usuario cuando el navegador lo solicita. Si se deniega el permiso o no hay sensores, la exploración 3D normal sigue disponible.
- **Ciclo de vida:** al salir de un mundo se detienen entradas, intervalos táctiles, observadores y sensores; al salir del modo casco se restaura la cámara normal.

Los cinco escenarios combinan reconstrucción procedural y el modelo GLB original de su especie, con esqueleto y clips de animación integrados. Los archivos se sirven desde `public/models/` y se incluyen en el build: Atacamatitan, Arackar, Chilesaurus, Gonkoken y Stegouros. En cada mundo se puede alternar entre `Idle`, `Walk`, `Run` y `Neck_Look`; el Chilesaurus conserva además su clip original `Run_Dino`. Los modelos se normalizan de escala y se apoyan sobre el terreno propio del mundo. La comprobación automatizada cubre Chromium/WebGL2 y el flujo Cardboard simulado; la validación final en teléfonos físicos y la distorsión óptica del visor sencillo requieren pruebas en hardware.

### Medición de rendimiento

Entra a cualquier mundo y usa el botón «Medir rendimiento». La herramienta descarta dos segundos de estabilización, mide diez segundos de tiempos de cuadro del renderizado y descarga un informe HTML local con FPS derivados, frame-time promedio y p95, número de frames, tiempo de carga del mundo, memoria JavaScript (si el navegador la expone), GPU (si está disponible) y datos del dispositivo. No mide CPU, tiempo GPU ni VRAM porque el navegador no ofrece esas métricas de forma fiable. El informe no se envía a ningún servidor.

## Documentación

- Investigación paleontológica: `docs/01-investigacion-paleontologica.md`
- Diseño de mundos: `docs/02-planificacion-cinco-mundos.md`
- Diseño UX: `docs/03-diseno-interfaz-experiencia.md`
- Arquitectura: `docs/04-arquitectura-tecnica-babylon-webgl2.md`
- Construcción de mundos: `docs/05-construccion-cinco-mundos.md`
- Reconstrucción visual con Blender: `docs/06-plan-reconstruccion-visual-blender.md`

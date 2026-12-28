# Rendimiento en pantalla completa (sin visor)

Celular de referencia: **vivo V25 5G** (MediaTek Dimensity 900, GPU **Mali-G68 MC4**, pantalla 1080×2404 a **90 Hz**, fuente: GSMArena). Si el celular es otro, el panel `?debug=1` muestra la GPU real en "Analizar equipo".

## Qué se pudo medir y qué no

- **No hay GPU real** en el entorno de trabajo (sin `/dev/dri`, sin NVIDIA). Se perfila con Chromium + SwiftShader (GPU por software). Sus tiempos **no son los del Mali**: SwiftShader depende de vértices y CPU, el Mali depende sobre todo de relleno de píxeles y ancho de banda. Sirve para ver **qué grupos de mallas pesan relativamente** y para contar triángulos y llamadas, no para prometer fps.
- Los fps reales solo se pueden medir en el celular. Para eso el juego ya trae el panel `?debug=1` (ahora con refresco, ritmo, cuadro mediano, p95 y % de cuadros irregulares) y "Analizar equipo" (informe JSON con GPU, ms de CPU y GPU, y qué grupo pesa más).

Herramientas nuevas (`scripts/perfil/`): `perfil.mjs` (apaga cada grupo de mallas con sándwich base-variante-base), `tirones.mjs` (serie de tiempos de cuadro con el bucle real), `sectores.mjs` y `ab-montanas.mjs` (comprobación de las montañas), `ritmo-sim.mjs` (modelo del ritmo en 90 Hz).

## Hallazgo 1: ritmo irregular en pantallas de 90 Hz (REEMPLAZADO por tope duro de 60 fps)

La pantalla es de 90 Hz y el juego dibujaba en cada vsync sin freno, con un objetivo de 60 fps. Si el equipo tarda cerca de 11 ms por cuadro, unos cuadros salen en 11 ms y otros en 22 ms: el promedio dice "60 fps" pero se ve a tirones. El modelo (`ritmo-sim.mjs`, costo 11 ms, desviación 1,5 ms) da 54 % de cuadros de 11,1 ms y 46 % de 22,2 ms; fijando 1 de cada 2 son 100 % de 22,2 ms (45 fps parejos).

**Decisión (pedido del dueño del proyecto): el límite es 60 fps siempre**, en pantallas de 60, 90, 120 o 144 Hz, también en el visor. Se quitó el modo de 45 fps. Cambios: el bucle de dibujo no pasa de 60 (`main.ts`, con sobrante arrastrado para promediar 60 exactos) y `fpsMaximo()` nunca devuelve más de 60; solo la prueba de rendimiento de unos segundos quita el tope para medir. En el navegador, 60 fps sobre una pantalla de 90 Hz no se reparten parejos (11 y 22 ms alternados): por eso la app Android (`MainActivity.java`) pide al sistema el modo de pantalla de 60 Hz. Ese cambio nativo no se pudo compilar ni probar aquí. `?hz=` solo sirve para pruebas.

## Hallazgo 2: dónde pesa la escena (SwiftShader, atacamatitan, calidad media, 640×360)

Sándwich base-variante-base (ahorro al apagar el grupo; ±5 % de ruido):

| Grupo | Ahorro |
|---|---|
| Terreno | 37 % |
| Dinosaurios | 24 % |
| Montañas | 16 % |
| Árboles | 13 % |
| Cielo y nubes | 6 % |
| Sombras | 5 % |
| Bajar a la mitad la resolución lineal | 2,5 % (el proxy casi no depende de píxeles) |

Escena: 260 000 triángulos activos, ~96 llamadas de dibujo. Las montañas son 65 520 triángulos (25 % de lo que se dibuja) y están rodeando al jugador a 140-320 m, donde no puede subir.

## Hallazgo 3: montañas

- Se parten en 16 sectores angulares (cada uno con su caja), así Babylon solo envía los sectores que caen en el cuadro de la cámara: **65 520 → 32 760 triángulos por cuadro** en las cuatro direcciones probadas (landscape 640×360); en vertical, con menos campo horizontal, debería ser menos. Forma, color y material idénticos (solo se reordenan los índices).
- Las montañas ya no reciben sombra: el mapa de sombras cubre ±48 m alrededor del jugador y ellas están a 140+ m, así que cada píxel de montaña leía el mapa de sombras sin efecto visible.
- El tiempo por cuadro en SwiftShader varía ±20 % entre tomas, así que **no** se puede afirmar una mejora en ms con esa herramienta; lo comprobable es la cuenta de triángulos y de lecturas de sombra.

## Siguientes pasos (no incluidos)

- Reducir el anillo en Blender (hoy 521×64 vértices): con los cerros inaccesibles basta una malla con ~40 % de los vértices; hay que regenerar los GLB.
- Horizonte 2,5D: cambiar la banda más lejana (la de 258-318 m) por una imagen cilíndrica con bruma; pierde el paralaje al caminar, por eso conviene probarlo antes en un solo mundo.
- Medir en el celular: abrir `?debug=1`, caminar 30 s en pantalla completa y pasar las cifras (mediano, p95, irregulares, ritmo).
- Realismo barato: normal map de rocas y detalle de suelo ya están; lo que más rinde sin GPU es hornear luz y sombra de contacto en la textura del terreno y bruma de altura con degradado en el cielo.

## Tirones en calidad alta (compilación 110): causas y correcciones

Medido con Chromium + SwiftShader emulando un Android (UA de celular), por lo que sirve para **contar eventos** (compilaciones, subidas, basura, trabajo del hilo de JavaScript), no para prometer fps del Mali.

| # | Causa del tirón | Evidencia | Corrección (vale para los 5 mundos) |
|---|---|---|---|
| 1 | **Shader recompilado en pleno juego**: las huellas (`fx:printMat`) y la sombra fantasma se compilaban al aparecer por primera vez. Además `markUnlit` (realism.ts) les cambia la configuración de imagen unos segundos DESPUÉS del precalentamiento, así que el shader precalentado ya no servía. | `createEffect`/`linkProgram` en el cuadro 20-45 de cada mundo, antes de la corrección. Después: 0 compilaciones con cuadro > 12 en los 5 mundos (caminando, lluvia y 4 cambios de hora). | `warmUp` primero deja los materiales en su estado final (`atmosState.prepararMateriales`) y precalienta huellas y polvo (`fx.warm`). |
| 2 | **Clon de malla por huella** durante el juego (≈2 ms en el contenedor; más en el celular). | CPU profile: `o.print` → `clone` 51 ms por 20 s. | Las 70 huellas se crean al cargar. |
| 3 | **60 fps sobre pantalla de 90 Hz** (vivo V25 5G): alterna cuadros de 11 y 22 ms. Es lo que más se parece a «tirones» aunque el promedio diga 60. | Modelo de ritmo (ritmo-sim.mjs) y la lógica de `main.ts` anterior. La app Android pide 60 Hz, pero en el navegador o PWA no se puede. | Se mantiene el tope de 60 fps en cualquier pantalla; antes se evaluó dibujar cada k vsync (**sin cambios: siempre 60 (decisión del dueño); la app Android fija 60 Hz**. El gobernador usa esa cadencia como objetivo (`cadencia()` en ajustes.ts). |
| 4 | Instancias (`InstancedMesh`) y nodos del GLB sin congelar: matrices y cadena de padres recalculadas por cada árbol/arbusto/roca en cada cuadro (785 instancias y 359 nodos en Atacamatitan). | `computeWorldMatrix` + `isSynchronized` ≈ 2,5 ms por cuadro en el perfil. | `blenderWorld.ts` congela instancias y nodos (`doNotSyncBoundingInfo`). Evaluar mallas activas: mediana −0,7 ms, p95 −2,3 ms (Atacamatitan) y p95 −2,3 ms (Aysén). |
| 5 | **Basura**: ≈450 KB por cuadro (≈27 MB/s a 60 fps). `Math.hypot` reserva un objeto por llamada y se usaba en el audio (9 búsquedas de agua cada 0,12 s), la fauna y los controles. | Muestreo de montículo (HeapProfiler). | `hyp()` sin reservas en las rutas calientes. |
| 6 | **Cambios de resolución** del gobernador: cada uno realoca el lienzo y los pasos de proceso (tirón de ≥100 ms). Si una subida falla, se reintentaba a los 45 s siempre. | Lectura de `perf.ts`. | Reintentos espaciados (45 s, 90 s, 3 min… hasta 10 min) y más segundos limpios antes de subir tras un fallo. |

Descartado con medición: el mapa de sombras (8-11 mil triángulos y 27-31 llamadas al redibujar, ≈1 ms de JS), el CSS de piedra (las texturas SVG se rasterizan una vez; no hay animaciones sobre el lienzo) y el agua nueva (una malla por cauce con material sin luz, 2 desplazamientos de UV por cuadro).

Pendiente (no incluido): el hilo de JavaScript sigue gastando ≈4-6 ms por cuadro en este contenedor, de los cuales ≈2 ms son que Babylon recorre ~1 200-1 500 mallas por cuadro. Reducirlo exige fusionar mallas estáticas (regenerar los GLB en Blender).

## Técnicas gráficas: estado, costo y decisión (PR de bloom)

Costo estimado en el visor (Mali-G68, objetivo 16,6 ms). «Ya está» = existía antes de este cambio; todo lo que existe pasa por `setupBlenderWorld`/`setupRealism`, o sea vale para los 5 mundos.

| Técnica | Estado | Costo en visor | Decisión |
|---|---|---|---|
| Color grading | Ya está: ACES + curvas + contraste + gradación por mundo y hora (`paletas.ts`), dentro del shader de imagen | ~0 | Se mantiene |
| Sombras suaves | Ya está: PCF en el sol, mapa cacheado | Medio-bajo (cacheado) | Se mantiene |
| Cielo HDRI | Ya está: panorama equirrectangular como luz de entorno (PC) y cielo | Bajo; en celular solo el agua | Se mantiene |
| Texturas PBR / normal maps | Ya están: rocas con normal map, detalle del terreno con relieve (apagado en celular) | Medio; ya aligerado | Se mantiene |
| Ruido procedural | Ya está: variación de terreno/flora horneada en CPU (`arte.ts`) | 0 en GPU | Se mantiene |
| Oclusión ambiental | Ya está horneada en color de vértice | 0 | Se mantiene; AO en pantalla (SSAO) descartado |
| Partículas | Ya están: polvo/semillas, mariposas, lluvia, polvo de pasos | Bajo | Se mantienen |
| **Bloom emisivo** | **Nuevo** (`bloom.ts`): solo PC, calidad alta, fuera del visor; `?bloom=0` lo apaga | 0 en visor/celular (no se crea); 1 pase a media resolución en PC | Opcional solo PC |
| Luz volumétrica | Se quitó antes (columnas blancas); un pase de rayos es caro | Alto | Descartada |
| Reflejos planares | Agua usa reflejo de entorno; un espejo renderiza la escena otra vez | Muy alto (duplica dibujo) | Descartada |
| Motion blur | Mareo en VR y pase caro | Alto + mareo | Descartado |

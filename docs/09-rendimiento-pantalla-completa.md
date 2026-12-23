# Rendimiento en pantalla completa (sin visor)

Celular de referencia: **vivo V25 5G** (MediaTek Dimensity 900, GPU **Mali-G68 MC4**, pantalla 1080×2404 a **90 Hz**, fuente: GSMArena). Si el celular es otro, el panel `?debug=1` muestra la GPU real en "Analizar equipo".

## Qué se pudo medir y qué no

- **No hay GPU real** en el entorno de trabajo (sin `/dev/dri`, sin NVIDIA). Se perfila con Chromium + SwiftShader (GPU por software). Sus tiempos **no son los del Mali**: SwiftShader depende de vértices y CPU, el Mali depende sobre todo de relleno de píxeles y ancho de banda. Sirve para ver **qué grupos de mallas pesan relativamente** y para contar triángulos y llamadas, no para prometer fps.
- Los fps reales solo se pueden medir en el celular. Para eso el juego ya trae el panel `?debug=1` (ahora con refresco, ritmo, cuadro mediano, p95 y % de cuadros irregulares) y "Analizar equipo" (informe JSON con GPU, ms de CPU y GPU, y qué grupo pesa más).

Herramientas nuevas (`scripts/perfil/`): `perfil.mjs` (apaga cada grupo de mallas con sándwich base-variante-base), `tirones.mjs` (serie de tiempos de cuadro con el bucle real), `sectores.mjs` y `ab-montanas.mjs` (comprobación de las montañas), `ritmo-sim.mjs` (modelo del ritmo en 90 Hz).

## Hallazgo 1 (causa probable de los tirones): ritmo irregular en 90 Hz

La pantalla es de 90 Hz y el juego dibujaba en cada vsync sin freno, con un objetivo de 60 fps. Si el equipo tarda cerca de 11 ms por cuadro, unos cuadros salen en 11 ms y otros en 22 ms: el promedio dice "60 fps" pero se ve a tirones. El modelo (`ritmo-sim.mjs`, costo 11 ms, desviación 1,5 ms) da 54 % de cuadros de 11,1 ms y 46 % de 22,2 ms; fijando 1 de cada 2 son 100 % de 22,2 ms (45 fps parejos).

Cambio: el gobernador (`controls/perf.ts`) en pantallas de 90 Hz usa objetivo 90; si no los sostiene pasa a **1 de cada 2 cuadros (45 fps parejos)** antes de gastar píxeles, y prueba volver a 90 solo con todo al máximo y holgura sostenida (espera 2 min, luego el doble si falla). Solo en pantalla normal; el visor no cambia. `?hz=90` simula esa pantalla para pruebas. Verificado: con `?hz=90&fps=60` el estado pasa a "45 parejos".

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

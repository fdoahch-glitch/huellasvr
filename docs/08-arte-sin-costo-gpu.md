# Arte sin costo de GPU

Mejoras visuales que se calculan una vez al cargar (CPU) o que mueven números de efectos que ya se ejecutaban. No hay shaders, pasadas, texturas ni mallas nuevas, y los GLB de los mundos no cambian.

| Mejora | Dónde | Cómo se apaga |
|---|---|---|
| Sombra de relieve, oclusión de hondonadas y transiciones de suelo (roca, barro, arena, musgo) en el color de vértice del terreno | `src/game/world/arte.ts` → `hornearTerreno` | `?arte=0` |
| Tinte propio por árbol, arbusto y roca (buffer de color por instancia) y pequeña variación de proporciones y giro | `arte.ts` → `variarFlora` | `?arte=0` |
| Gradación de color fija por mundo (Atacama cálido, Aysén frío) y por hora | `atmosphere/paletas.ts`, aplicada en `daynight.ts` sobre las curvas de color que ya existían | `?grado=0` |
| Cuarta hora: amanecer (paleta propia de domo, luz, niebla y gradación) | `daynight.ts` (`TOD.amanecer`) | — |
| Tinte de la piel de los dinosaurios según la luz del lugar y la hora | `dinos/skin.ts` (`albedoColor`) | `?tinte=0` |
| Sombra de contacto pintada bajo las patas | `dinos/fx.ts` (`contactSource`) y `dino.ts` | `?contacto=0` |

Pendiente a propósito: mapas normales solo para objetos cercanos (la roca ya usa un normal map existente; otro subiría memoria y muestreos de textura) y cielos distintos por hora (hoy el domo solo se tiñe).

# Visor de celular: óptica y color natural

Para cascos tipo cardboard, donde se coloca el celular. Vale para los 5 mundos y la portada (todo está en `controls/stereo.ts`, `optica.ts` y `nitidez.ts`).

| Mejora | Costo de GPU | Cómo se ajusta |
|---|---|---|
| Centro de la imagen de cada ojo sobre su lente (antes ≈75 mm en una pantalla de 6,44", ahora 63 mm) | 0: cambia una matriz | Con el visor puesto, mirar hacia abajo: «Juntar / Separar»; `?sep=63` |
| Curvatura de la lente dentro del primer paso de nitidez | Una cuenta por píxel, sin pasada nueva | «Curva sin / suave / fuerte»; `?curva=0..2` |
| Ojos que giran alrededor del cuello | 0 | — |
| Textura de cada ojo de su propio tamaño (antes del ancho de toda la pantalla) | Ahorra: 1,22 MP → 0,88 MP dibujados con el mismo ajuste | `?esc=` |
| Color natural: saturación −14 y contraste 1,05 (antes +24 y 1,16) | 0 | `?color=vivo` muestra el anterior |

`?optica=0` apaga centro y curvatura. La separación se calcula con los píxeles CSS de la pantalla (±8 %), por eso existe el ajuste manual.
La niebla sigue apagada por decisión del dueño del proyecto.

# Inmersión: lista de efectos en su versión barata

Vale para los 5 mundos. Cada uno se apaga con su parámetro para comparar.

| Efecto | Cómo está hecho | Apagar |
|---|---|---|
| Cielo HDRI | Foto por mundo (`world/cielos.ts`), con su sol alineado a la luz. Reemplaza el cielo y las 3 capas de nubes transparentes | `?cielo=0` |
| Sombra suave | Silueta real solo del animal más cercano (`dinos/silueta.ts`): modelo liviano en 192×192, una vez para los dos ojos y cuadro por medio | `?silueta=0` |
| Oclusión ambiental | Calculada al cargar bajo árboles, arbustos y rocas, en el color de vértice del terreno (`arte.ts`) | `?arte=0` |
| Relieve / PBR / ruido | Una lectura de textura da grano y relieve con la dirección del sol (`relieve.ts`); reemplaza normal map + detalle del terreno en celular. Montañas con roca real y pies fundidos al suelo (`montanas3d.ts`) | `?relieve=0`, `?arte=0` |
| Reflejo del agua | Una sola capa que lee la copia chica del cielo y dos ondas (`water.ts`, `aguaViva`); antes eran dos capas transparentes | — |
| Brillo suave | La copia reducida de la imagen que genera la GPU, leída dentro del paso de nitidez que ya existía (`atmosphere/brillo.ts`) | `?brillo=0` |
| Partículas | Polvo, semillas, polen o ceniza según el mundo, quietas en el aire mientras se camina (`atmos.ts`) | — |
| Plantas bajas | Helechos, matas, piedras y hojas que se reciclan en 20 m (`world/suelo.ts`), sin texturas ni recorte de alfa | `?suelo=0` |
| Encuentro y narración | El adulto más grande cruza al empezar (`?encuentro=0`); voz al mirar un animal (`atmosphere/voz.ts`, `?voz=0`) | |

Fuera a propósito: desenfoque de movimiento (marea en el visor), reflejos planares reales (dibujan la escena dos veces) y rayos de luz volumétricos (muchas lecturas por píxel y se ven como niebla).

Costo medido en SwiftShader (no es una GPU de celular: sirve solo para comparar), modo visor, mismo lugar y sin el encuentro, antes → después:

| Mundo | ms/cuadro | llamadas | triángulos |
|---|---|---|---|
| Atacamatitan | 490 → 467 | 144 → 133 | 398 mil → 317 mil |
| Arackar | 615 → 591 | 180 → 174 | 526 mil → 481 mil |
| Patagonia | 510 → 499 | 208 → 191 | 722 mil → 673 mil |
| Stegouros | 718 → 701 | 239 → 235 | 1,23 M → 1,21 M |
| Aysén | 500 → 456 | 161 → 139 | 473 mil → 399 mil |

La manada bajó de ~22 a 10-15 animales por mundo.

## Anatomía de Atacamatitan, Arackar y Gonkoken

`scripts/rig/rehacer_dinos.py` corre al final de la cadena (rig → piel → anatomía), siempre desde `blender/dinos_origen`. No agrega huesos, materiales ni texturas.

| Especie | Qué estaba mal | Qué se hizo |
|---|---|---|
| Los tres | Los labios estaban soldados: la mandíbula movía el hocico entero y la boca nunca se abría | Corte por la línea de los labios, paladar y piso de la boca, articulación detrás de la comisura |
| Atacamatitan | El esqueleto está puesto al revés (`Thigh/Calf` son las patas **delanteras**) y la caminata doblaba las cuatro patas al contrario; rótula esculpida en las delanteras | Entrada propia en `PATAS` (`andar.ts`); rótula aplanada y cubierta; codo atrás, rodilla trasera adelante; pesos de hombros, flancos y pies limpios |
| Arackar | Cola quebrada y con un agujero; mano izquierda cerrada como puño | Tramo final de la cola nuevo; mano izquierda = la derecha en espejo |
| Gonkoken | Hueso de la punta del pie fuera de la malla: una pata trasera colgaba | Hueso en la planta, y es la planta la que se apoya |

Los tres caminan más erguidos (`erguido` en `PATAS`: paso más corto, menos agachados). La portada usa la misma caminata que los mundos.

| Triángulos | Antes | Ahora | Liviana antes | Liviana ahora |
|---|---|---|---|---|
| Atacamatitan | 38.136 | 38.464 | 7.624 | 7.784 |
| Arackar | 22.328 | 21.716 | 4.466 | 4.595 |
| Gonkoken | 38.406 | 38.870 | 7.682 | 7.842 |

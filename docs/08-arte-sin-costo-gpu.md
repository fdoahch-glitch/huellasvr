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

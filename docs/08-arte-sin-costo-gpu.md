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

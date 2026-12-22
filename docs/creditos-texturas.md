# Créditos y licencias de texturas de piel de dinosaurio

Los mapas `public/models/detail/piel_*.png` (1024×1024, PNG RGBA) se derivaron de texturas **CC0 (dominio público)** de OpenGameArt.org. Se recortaron, se hicieron seamless por espejado y se empaquetaron como mapa de detalle de Babylon (R color, G/A normal, B rugosidad). No exigen atribución; se registran por trazabilidad.

| Archivo | Fuente (CC0) | Especies |
|---|---|---|
| `piel_cuero.png` | ShareTextures, `animal_skin_1` (diffuse + normal) — https://opengameart.org/content/free-high-quality-textures-by-sharetextures | Arackar, Atacamatitan (titanosaurios) |
| `piel_escamas.png` | ShareTextures, `snake_skin` (diffuse + normal) — misma página | Stegouros |
| `piel_lagarto.png` | "Reptile Skin" (piel de dragón barbudo) — https://opengameart.org/content/reptile-skin | Gonkoken, Chilesaurus |

Notas:
- No existen texturas de piel de dinosaurio con base fósil: se usan pieles de reptiles/animales actuales como análogos (cuero grueso para titanosaurios, escamas para el anquilosaurio, piel fina de lagarto para los ornitópodos/terópodos pequeños).
- Se aplican solo en escritorio (en celular se mantienen las texturas originales del modelo, por rendimiento). Si el archivo no carga, se usa el relieve procedural anterior.
- Poly Haven, ambientCG y Sketchfab no son accesibles desde el entorno de desarrollo, por eso no se usaron.

## Matiz por hábitat (`HABITAT` en `src/game/dinos/skin.ts`)
Multiplicador de color suave, activo también en celular (costo nulo):

| Especie | Unidad / ambiente | Matiz |
|---|---|---|
| Atacamatitan | Tolar, areniscas rojizas continentales | ocre cálido |
| Arackar | Hornitos, conglomerados y lagos volcánicos | pardo grisáceo |
| Gonkoken | Dorotea, delta y costa | verde oliva |
| Stegouros | Dorotea, canal fluvial | pardo verdoso |
| Chilesaurus | Toqui, abanico volcánico y costa somera | gris verdoso |

Es una elección artística prudente: no hay evidencia fósil de color de piel.

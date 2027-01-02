# Pieles de los dinosaurios chilenos (horneadas con Blender)

**Enfoque elegido: hornear la piel dentro de cada GLB.** `scripts/skins/hornear_pieles_glb.py` (Blender `bpy`, corre en GitHub Actions: `.github/workflows/dino-skins.yml`):
1. Blender crea una piel procedural por especie (Voronoi = escamas/placas, Noise = arrugas y moteado, ColorRamp = paleta del hábitat) y la hornea en espacio UV a 1024×1024.
2. Se combina con las 3 texturas originales del modelo (color, normal, metal/rugosidad) y se reemplazan esas imágenes dentro del GLB. Geometría, esqueleto y animaciones no se tocan.
3. Parte siempre de los GLB originales de `blender/dinos_origen/`, así se puede repetir sin aplicar la piel dos veces. El resultado queda en `public/models/`.

Ventajas frente a una textura aparte cargada por el juego: sin mapa de detalle en el shader, sin texturas 2K extra (se eliminó `tex2k/`, ~147 MB), un solo material por dinosaurio y se ve igual en celular. Costo: los GLB crecen ~0,8 a 1 MB cada uno (más detalle en los JPG).

Todo es generado por procedimiento: no depende de texturas de terceros ni exige atribución. (La versión anterior de este PR usaba texturas CC0 de OpenGameArt; se retiraron.)

| Especie | Hábitat (Formación) | Piel / matiz |
|---|---|---|
| Atacamatitan | Tolar, areniscas rojizas continentales | escamas grandes, ocre cálido |
| Arackar | Hornitos, conglomerados y lagos volcánicos | escamas grandes, pardo grisáceo |
| Gonkoken | Dorotea, delta y costa | escamas finas, verde oliva |
| Stegouros | Dorotea, canal fluvial | placas pequeñas, pardo verdoso |
| Chilesaurus | Toqui, abanico volcánico y costa somera | escamas finas, gris verdoso |

El color original de cada modelo (generado por IA) se recolorea con la paleta del hábitat conservando su patrón de manchas/rayas por luminosidad (`RECOLOR` en el script: Arackar casi total, Atacamatitan parcial, los demás leve).

No hay evidencia fósil del color de la piel: los matices son una elección artística prudente según el ambiente.

# Cielos de los mundos

Fotografías HDRI de Poly Haven (licencia CC0, uso comercial sin atribución obligatoria), recortadas al hemisferio de arriba con `scripts/cielos/hacer_cielos.py`:

| Mundo | HDRI |
|---|---|
| Atacamatitan | `rustig_koppie_puresky` |
| Arackar | `kloppenheim_06_puresky` |
| Patagonia (Gonkoken) | `table_mountain_1_puresky` |
| Stegouros | `sunflowers_puresky` |
| Aysén (Chilesaurus) | `kloppenheim_03_puresky` |

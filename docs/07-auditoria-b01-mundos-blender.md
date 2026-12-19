# B01 — Auditoría técnica de los cinco mundos existentes

**Fecha:** 2026-12-19  
**Rama auditada:** `main`  
**Resultado:** auditoría estática de código, configuración y catálogo de assets completada. No se modificó el runtime ni se sustituyó ningún escenario.  
**Alcance:** identificar la arquitectura que realmente ejecuta los cinco mundos y los recursos que Blender debe respetar/reaprovechar.

## 1. Arquitectura real confirmada

El runtime actual está en `src/game/` y se inicia desde `src/game/main.ts`. La configuración activa se importa desde `src/data/worlds.generated.json` mediante `src/game/config.ts`:

- `publishedWorlds = data.PUB`
- `worldKeys = [atacamatitan, arackar, patagonia, stegouros, aysen]`
- El mundo `portada` es el hub/selector.
- `main.ts` crea una única escena Babylon.js y carga solo el mundo solicitado.
- `setupWorldEnvironment()` compone suelo, cerros, agua, montañas, cielo y terreno.
- `setupFlora()` combina tres subsistemas: assets GLB instanciados, flora procedural y bosque 3D.
- Los dinosaurios se cargan aparte y conservan sus modelos/animaciones GLB.

**Hallazgo de documentación:** `docs/05-construccion-cinco-mundos.md` describe una arquitectura anterior (`src/domain`, `src/worlds/common`, `WorldFactory`) y afirma que esa etapa no integra dinosaurios. No coincide con el runtime actual `src/game/`. Debe tratarse como documento histórico, no como mapa fiable de los archivos actuales. La reconstrucción Blender debe seguir el código activo y `PUB`, no las rutas antiguas del documento 05.

**Hallazgo de datos paralelos:** `worlds.generated.json` contiene tanto `PUB` como `WORLDS`. El código actual publica `PUB`; `WORLDS` contiene configuraciones históricas/alternativas y no debe usarse como fuente de verdad para reconstruir los cinco mundos activos sin comprobar sus consumidores.

## 2. Inventario por mundo activo

Los cinco mundos usan mapas de altura y color propios, de 300 unidades de ancho y metadatos de escala compartidos. Todos tienen cielo panorámico propio, niebla, luz hemisférica, sol direccional y un área de caminata de radio 30.

| Mundo / especie | Terreno y paleta | Agua / relieve secundario | Vegetación declarada | Hato |
|---|---|---|---|---:|
| Tolar — Atacamatitan | `atacamatitan_h.png` + `atacamatitan_c.jpg`; rojos/ocres; cielo `atacamatitan_sky.jpg` | 2 cauces, 5 barras; llanura roja y cauces someros | 14 árboles adultos, 24 jóvenes, 34 helechos y 300 arbustos en bosque 3D; además 10 tipos/lotes de assets declarados | 22 |
| Hornitos — Arackar | `arackar_h.png` + `arackar_c.jpg`; tonos cálidos volcánicos; cielo `arackar_sky.jpg` | 2 lagunas someras; cuenca volcánica | 30 adultos, 55 jóvenes, 90 helechos y 240 arbustos; assets GLB adicionales | 24 |
| Dorotea superior — Gonkoken | `gonkoken_h.png` + `gonkoken_c.jpg`; cielo `gonkoken_sky.jpg` | 4 cauces, 1 laguna y 6 barras | 10 adultos, 75 nothofagus, 70 jóvenes, 160 helechos y 70 arbustos; assets GLB adicionales | 22 |
| Dorotea inferior — Stegouros | `stegouros_h.png` + `stegouros_c.jpg`; cielo `stegouros_sky.jpg` | 1 cauce, 2 lagunas y 2 barras | 45 adultos, 120 nothofagus, 200 jóvenes, 330 helechos y 70 arbustos; assets GLB adicionales | 18 |
| Toqui — Chilesaurus | `aysen_h.png` + `aysen_c.jpg`; cielo `aysen_sky.jpg` | 3 cauces trenzados, 1 laguna; barras ausentes | 90 adultos, 200 jóvenes, 130 helechos y 90 arbustos; assets GLB adicionales | 28 |

Los conteos de vegetación son parámetros de configuración, no una medición de instancias efectivamente colocadas en cada ejecución. El runtime escala parte de las cantidades según calidad del dispositivo y puede descartar ubicaciones que no cumplen restricciones de terreno, agua o distancia al hato.

## 3. Assets ambientales ya existentes

Hay 13 modelos GLB ambientales/vegetales en `public/models/env` y `public/models/veg`:

- `env`: cerro de desierto, tronco muerto, helecho, dos modelos de roca.
- `veg`: araucaria adulta/joven, helecho pequeño/Tripo, piedra pequeña, araucaria real adulta/joven y helecho real.

Tamaños observados en GitHub: desde aproximadamente 168 KB hasta 2,02 MB por modelo. Varios mundos comparten los mismos GLB genéricos con tintes, tamaños y densidades diferentes; el bosque 3D usa también modelos de araucaria y helecho con textura.

Los cinco dinosaurios GLB originales existen por separado en `public/models/`; también existen variantes `lo_*.glb` de menor peso para uso a distancia. No son objetivo de esta reconstrucción.

## 4. Texturas y mapas existentes

En `public/img/` hay:
- Cinco mapas de altura y cinco mapas de color específicos de los mundos activos.
- Cinco panoramas de cielo específicos.
- Texturas de terreno/vegetación: arena, grava, hojas, bosque, grietas, tierra, piedras, plantas rojas, además de mapas normales para varias superficies.
- Texturas individuales por especie/mundo para corteza, frondas, pasto y hojas.

Esto permite que Blender parta de datos de terreno y referencias visuales existentes. Antes de crear mapas nuevos se debe evaluar resolución, contenido y compatibilidad de los mapas actuales.

## 5. Qué se genera actualmente en tiempo real

| Subsistema | Implementación actual | Consecuencia para Blender |
|---|---|---|
| Terreno | `src/game/world/terrain.ts`: malla construida a partir de mapa de altura, color y texturas PBR; plugin de shader para detalle y sombras de nubes | Blender puede reconstruir/hornear la malla y materiales, pero debe preservar escala, altura y consulta de altura para navegación |
| Suelo de respaldo | `ground.ts`: malla de suelo con colores de vértice y textura canvas cuando no hay maqueta de terreno | No duplicar el suelo en el GLB; definir una sola fuente de suelo por mundo |
| Cerros/montañas | `hills.ts` y `mountains.ts`: geometría generada por código, estratos, paletas, niebla y sprites de vegetación lejana | Principal candidato a malla estática de Blender; conservar perfiles, alturas y silueta |
| Agua | `water.ts`: cauces ribbon, discos de lagunas, bancos y barras; algunas capas/efectos animados | Blender puede producir lechos, márgenes y bancos estáticos; el agua dinámica y sus datos de navegación deben seguir en Babylon |
| Cielo/atmósfera | `sky.ts`, `atmosphere/*`: cúpula, panorama, niebla, día/noche, lluvia, tono ACES y sombras | Mantener controles de hora/clima si forman parte de la experiencia; evitar hornear elementos que deben cambiar |
| Assets GLB | `flora/assets.ts`: carga GLB, convierte materiales a StandardMaterial, aplica tintes y crea thin instances por bloques | Puede reemplazarse por lotes estáticos GLB o seguir instanciado; revisar conversión de materiales porque solo conserva textura/color base y no mapea mapas normales/roughness PBR |
| Bosque 3D | `flora/forest3d.ts`: genera árboles/helechos/arbustos y césped por instancias, con texturas y LOD | Candidato prioritario para preconstrucción en Blender; mantener LOD/culling y comprobar el coste real de transparencias |
| Instancing/LOD | `flora/instancing.ts`: thin instances por chunks, culling por bloque y alternancia de geometría simplificada por distancia | Reutilizar el enfoque o exportar lotes equivalentes; no crear un único GLB monolítico sin culling |
| Sombras | `atmosphere/realism.ts`: ACES, IBL de panorama y ShadowGenerator 1024/2048 según calidad; mapa estático refrescado al moverse o dinámico bajo parámetro | Blender puede hornear iluminación ambiental y sombras estáticas; conservar sombra dinámica de dinosaurios/móviles solo si es necesaria |

## 6. Oportunidades y riesgos detectados

1. **Oportunidad principal:** preconstruir en Blender montañas, cerros, formaciones rocosas, suelo y vegetación estática. Son elementos que hoy se crean o distribuyen en runtime.
2. **Conservar en Babylon:** agua que deba animarse, dinosaurios, animaciones, interacción, colisiones, navegación, cámara, clima/hora y Cardboard.
3. **No hacer un GLB gigante:** dividir por sectores o grupos con límites espaciales para permitir frustum culling, carga selectiva y LOD.
4. **Materiales:** el conversor actual de GLB en `flora/assets.ts` reduce materiales PBR a StandardMaterial y toma principalmente albedo/diffuse. Si queremos aprovechar PBR real exportado desde Blender, se debe validar el importador glTF nativo de Babylon.js antes de usar esa ruta de conversión.
5. **Sombras:** no hornear sombras de objetos que se moverán ni sombras que deban variar con día/noche. Se necesita estrategia mixta de lightmap/oclusión + sombras dinámicas selectivas.
6. **Vegetación:** no repetir araucarias indiscriminadamente en todos los biomas. La ficha de cada mundo y las referencias actuales mandan; las especies botánicas sin evidencia deben identificarse como reconstrucción artística.
7. **Rendimiento:** los conteos de configuración no son benchmarks. La reducción de trabajo procedural no garantiza menor uso GPU si se aumenta demasiado la geometría, transparencia o resolución de texturas.

## 7. Archivos auditados

- `src/data/worlds.generated.json`
- `src/game/config.ts`
- `src/game/main.ts`
- `src/game/createContext.ts`
- `src/game/world/index.ts`
- `src/game/world/ground.ts`
- `src/game/world/hills.ts`
- `src/game/world/mountains.ts`
- `src/game/world/terrain.ts`
- `src/game/world/water.ts`
- `src/game/world/sky.ts`
- `src/game/flora/index.ts`
- `src/game/flora/assets.ts`
- `src/game/flora/forest3d.ts`
- `src/game/flora/instancing.ts`
- `src/game/atmosphere/index.ts`
- `src/game/atmosphere/realism.ts`
- `src/game/atmosphere/quality.ts`
- `public/models/env/**`, `public/models/veg/**`, `public/models/*.glb`
- `public/img/**`
- `docs/05-construccion-cinco-mundos.md` (comparado con runtime actual)

## 8. Límites de esta auditoría

Esta tarea fue una auditoría estática del código, datos y catálogo de archivos de GitHub. No se descargaron ni renderizaron localmente los GLB, no se midió su topología ni se inspeccionaron visualmente los mapas de altura/textura, y no se generaron nuevas capturas de los escenarios. Esas tareas pertenecen a B02/B03 y al pipeline Blender. No se afirma todavía que los modelos existentes sean de calidad suficiente o que el rendimiento actual esté medido.

**Conclusión B01:** se identificó el runtime activo, la fuente de configuración de los cinco mundos, los assets reutilizables y los subsistemas procedurales que Blender debe asumir gradualmente. La siguiente tarea es B02: obtener capturas y métricas de referencia antes de cualquier cambio artístico.

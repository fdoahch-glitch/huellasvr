import { LoadAssetContainerAsync, InstancedMesh, Mesh, MeshoptCompression, PBRMaterial, Texture, type AbstractMesh } from "@babylonjs/core";
import { partirEnSectores } from "./sectores";
import { configurarDetalle, registrarLod, reiniciarDetalle } from "../controls/detalle";
import "@babylonjs/loaders/glTF";
import type { GameContext } from "../context";
import { prepararKtx2 } from "./ktx2";
import { arteActivo, bultosDe, hornearTerreno, variarFlora } from "./arte";
import { ponerRelieve } from "./relieve";
import { vestirMontanas } from "./montanas3d";
import { aligerarMontanas, crearLodArboles } from "./arbolesLod";
import { aligerarPbr } from "./pbrLite";

/** Prefijo del GLB generado por scripts/blender/world1_escena.py para cada mundo. */
const ARCHIVO: Record<string, string> = { atacamatitan: "tolar" };

/** Mallas procedurales de Tolar que reemplaza el mundo modelado en Blender (el resto: cielo, nubes, dinos, efectos, se mantiene). El agua (ribbon/disc) NO se reemplaza: ver abajo. */
const REEMPLAZADAS = /^(terrain|mountains|shrub_|noth_|lod_real_|real_models\/|env\d+_)/;

/**
 * Modo de prueba `?blender=1`: carga el GLB reconstruido en Blender (terreno, montañas, cauces, rocas y vegetación)
 * según la calidad activa y oculta las mallas procedurales equivalentes. El terreno lógico (alturas, colisiones,
 * guardia de caminata) sigue siendo el original, porque el GLB se muestreó de él.
 */
/** Celular/tableta (Android o iOS). */
export const esMovil = (): boolean => /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) || matchMedia("(pointer: coarse)").matches;
/** En celular la calidad alta usa la geometría de "media" (un tercio de los triángulos, texturas de 2048): libera GPU sin cambiar las formas. */
const glbCalidad = (q: string): string => (q === "alta" && esMovil() ? "media" : q);

export async function setupBlenderWorld(ctx: GameContext): Promise<void> {
  // Los GLB de los mundos vienen comprimidos con meshopt (Actions los comprime al generarlos): el decodificador se sirve
  // desde el propio juego (public/lib) en vez de la CDN de Babylon, así funciona sin internet y sin otra descarga externa.
  prepararKtx2(ctx.asset);
  MeshoptCompression.Configuration = { decoder: { url: ctx.asset("lib/meshopt_decoder.js") } };
  const prefijo = ARCHIVO[ctx.worldKey] ?? ctx.worldKey;
  const nombre = `models/blender/${prefijo}_escena_${glbCalidad(ctx.quality.name)}.glb`;
  const container = await LoadAssetContainerAsync(ctx.asset(nombre), ctx.scene);
  container.addAllToScene();

  for (const m of ctx.scene.meshes) {
    if (REEMPLAZADAS.test(m.name) && !container.meshes.includes(m)) {
      m.setEnabled(false);
      m.isVisible = false;
    }
  }
  // Agua: los cauces del GLB son cintas planas de pocos vértices (sin UV, con reflejo de entorno al 160 %) que se hundían en el terreno
  // y se quemaban a blanco en una línea. Los reemplaza el agua del juego (water.ts), que sigue la altura del terreno en los 5 mundos.
  for (const m of container.meshes) {
    if (/^agua/i.test(m.material?.name ?? "")) { m.setEnabled(false); m.isVisible = false; }
  }

  // Mismos ajustes de niebla que los originales: las montañas no se ven afectadas por la niebla (mountains.ts).
  let rocaBump: Texture | undefined, relieve: PBRMaterial | undefined;
  for (const mat of container.materials) {
    if (!(mat instanceof PBRMaterial)) continue;
    if (mat.name === "montanas") mat.fogEnabled = false;
    // rocas, corteza y hojas salían muy oscuras frente al paisaje: se aclaran
    if (mat.name === "hojas") mat.albedoColor.scaleInPlace(1.15);
    if (mat.name === "corteza") mat.albedoColor.scaleInPlace(1.5);
    if (/^roca/.test(mat.name)) mat.albedoColor.scaleInPlace(1.3);
    if (/^agua/i.test(mat.name)) {
      // agua: lisa y reflectante (toma el reflejo del cielo/entorno), sin brillo metálico
      mat.metallic = 0;
      mat.roughness = 0.04;
      mat.environmentIntensity = 1.6;
      mat.indexOfRefraction = 1.33;
      mat.backFaceCulling = false;
    }
    if (/^roca/.test(mat.name)) {
      // Detalle de la roca con un normal map (grano y grietas) en vez de polígonos: la malla es redonda y suave,
      // y los bordes se ven bien de cerca. Reutiliza una textura de 1024 que el juego ya tiene (no sube la memoria).
      rocaBump ??= new Texture(ctx.asset("img/tx_stones_n.jpg"), ctx.scene);
      mat.bumpTexture = rocaBump;
      rocaBump.level = 0.9;
      mat.roughness = 0.92;
      mat.metallic = 0;
    }
    // Cara trasera: corteza y rocas son superficies cerradas (el terreno NO: su orientación en el GLB está invertida y desaparecería); el GLB las trae «doble cara»
    // y el GPU rasterizaba (y a veces sombreaba) el doble de triángulos. Hojas, agua y montañas (anillo visto por dentro) quedan como están.
    if (/^(corteza|roca)/i.test(mat.name) && new URLSearchParams(location.search).get("cull") !== "0") {
      mat.backFaceCulling = true;
      mat.twoSidedLighting = false;
    }
    if (esMovil()) {
      mat.maxSimultaneousLights = 2;
      if (!/^agua/i.test(mat.name)) aligerarPbr(mat);
    }
    if (mat.name === "terreno_tolar_export") {
      // Detalle fino repetido cada ~3 m sobre el color horneado (el horneado solo llega a ~7-15 cm/píxel): grano y relieve cerca de los pies.
      // Textura empaquetada para el detalle de Babylon (R = brillo relativo, G/A = normal), generada de ps_*_d y ps_*_n: misma memoria que antes.
      const det = (ctx.world.terrain as { detail?: { sand?: { d: string; size: number } } } | undefined)?.detail?.sand;
      const empaq = /ps_(forest|leaves)_d/.exec(det?.d ?? "ps_forest_d");
      const empaquetada = !!empaq;
      const d = new Texture(ctx.asset(empaq ? `img/detalle_${empaq[1]}.png` : (det?.d ?? "img/ps_forest_d.jpg")), ctx.scene);
      d.uScale = d.vScale = 300 / (det?.size ?? 3);
      mat.detailMap.texture = d;
      mat.detailMap.isEnabled = true;
      mat.detailMap.diffuseBlendLevel = empaquetada ? 0.6 : 0.35;
      mat.detailMap.bumpLevel = empaquetada && !esMovil() ? 1.3 : 0;   // celular: sin relieve del detalle (menos cálculo por píxel en el terreno, que ocupa media pantalla)
      mat.detailMap.roughnessBlendLevel = 0;
      if (empaquetada && esMovil()) relieve = mat;
    }
  }

  if (relieve) ponerRelieve(ctx, relieve, container.meshes.find((m): m is Mesh => m instanceof Mesh && m.material === relieve));

  // Arte horneado (sin costo de GPU): variación por instancia de la flora y las rocas, antes de congelar las matrices
  const arte = arteActivo();
  if (arte) {
    try { console.info("arte flora", variarFlora(ctx, container)); } catch (e) { console.warn("arte: flora", e); }
  }

  // Celular: versiones simplificadas de los árboles para la distancia media y lejana (ver arbolesLod.ts). Antes del bucle de abajo,
  // porque las mallas de nivel se crean clonando la fuente y no deben heredar las distancias de recorte.
  if (esMovil() && ctx.quality.name !== "baja" && new URLSearchParams(location.search).get("lod") !== "0") {
    try { console.info("montañas", await aligerarMontanas(container.meshes)); } catch (e) { console.warn("montañas: simplificar", e); }
    try { console.info("lod árboles", await crearLodArboles(container.meshes)); } catch (e) { console.warn("lod árboles", e); }
  }

  const gen = ctx.shadow.generator;
  reiniciarDetalle();
  configurarDetalle(ctx.quality.name);
  for (const m of container.meshes as AbstractMesh[]) {
    if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
    const esTerreno = /terreno/i.test(m.name);
    // Las montañas están a 140-320 m y la sombra solo cubre 48 m alrededor del jugador: no la reciben (ahorra las lecturas del mapa de sombras en cada píxel)
    const esMontana = /montanas/i.test(m.name);
    m.receiveShadows = !esMontana;
    if (esMontana && arte) try { vestirMontanas(ctx, m); } catch (e) { console.warn("montañas: textura", e); }
    if (esMontana && new URLSearchParams(location.search).get("sectores") !== "0") {   // ?sectores=0 deja la malla entera (para comparar)
      try { console.info("montañas en sectores", partirEnSectores(m, 16)); } catch (e) { console.warn("montañas: sectores", e); }
    }
    if (gen && !esTerreno && !/montanas|cauce|barra/i.test(m.name)) gen.addShadowCaster(m);
    // Distancia de dibujo: lo pequeño desaparece a lo lejos (no se nota y ahorra miles de triángulos)
    m.computeWorldMatrix(true);
    const r = m.getBoundingInfo().boundingSphere.radiusWorld;
    const lejos = ctx.quality.name === "baja" ? 0.6 : ctx.quality.name === "media" ? 0.8 : 1;
    if (!esTerreno && !/montanas|cauce|barra|agua/i.test(m.name)) {
      if (r < 1.2) m.addLODLevel(75 * lejos, null);
      else if (r < 4) m.addLODLevel(170 * lejos, null);
      // celular: los árboles (cientos de miles de triángulos de hojas y corteza) dejan de dibujarse muy lejos; sin niebla, a 420 m para que no se note
      else if (esMovil() && r < 14) m.addLODLevel(420 * lejos, null);
      registrarLod(m);   // el gobernador (perf.ts) puede alargar estas distancias cuando sobran cuadros
    }
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
  }
  // Las instancias (InstancedMesh) y los nodos padre del GLB también son fijos: congelarlos evita recalcular matrices y comprobar
  // la cadena de padres de cada árbol, arbusto y roca en cada cuadro (en el celular el hilo de JavaScript es el cuello de botella).
  // Se hace con todo el contenedor, así vale para los cinco mundos.
  try {
    let congeladas = 0;
    for (const m of container.meshes as AbstractMesh[]) {
      if (!(m instanceof InstancedMesh)) continue;
      m.freezeWorldMatrix();
      m.doNotSyncBoundingInfo = true;
      congeladas++;
    }
    for (const n of container.transformNodes) n.freezeWorldMatrix();
    console.info("matrices congeladas", congeladas, container.transformNodes.length);
  } catch (e) { console.warn("congelar instancias", e); }
  if (arte) {
    try {
      const terreno = container.meshes.find((m): m is Mesh => m instanceof Mesh && /terreno/i.test(m.name) && m.getTotalVertices() > 0);
      const agua = container.meshes.find((m) => m.material && /^agua/i.test(m.material.name) && m.getTotalVertices() > 0);
      let aguaY: number | null = null;
      if (agua) { agua.computeWorldMatrix(true); aguaY = agua.getBoundingInfo().boundingBox.centerWorld.y; }
      if (terreno) console.info("arte terreno", hornearTerreno(ctx, terreno, aguaY, bultosDe(container)), { aguaY });
    } catch (e) { console.warn("arte: terreno", e); }
  }
  (window as unknown as { __blenderWorld?: unknown }).__blenderWorld = { container, calidad: ctx.quality.name };
  ctx.onDispose(() => { container.dispose(); reiniciarDetalle(); });
}

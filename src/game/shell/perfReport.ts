import { EngineInstrumentation, type AbstractMesh, type BaseTexture } from "@babylonjs/core";
import { medidorDe } from "./instrument";
import type { GameContext } from "../context";
import { setQuality } from "../atmosphere/quality";
import { adapt } from "../controls/stereo";
import { guardarFps, leerFps, pantalla, recomendar, type FpsElegido, type Recomendacion } from "./ajustes";

declare const __BUILD__: number;

/** Mientras corre la prueba se quita el tope de cuadros por segundo para ver el costo real. */
export const perfState = {
  sinTope: false,
  /** Estado del gobernador de resolución (controls/perf.ts): píxeles actuales, fps de la última ventana, modo ligero y límite detectado. */
  gobierno: { cap: 0, fps: 0, detalle: 1, lite: false, aniso: 8, limite: null as null | "cpu" | "gpu" }
};

const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const r1 = (n: number): number => Math.round(n * 10) / 10;

interface Fase { nombre: string; fps: number; cpuMs: number; gpuMs: number | null; p95Ms: number; maxMs: number; ganancia?: number }

/** Mide `ms` milisegundos: cuadros por segundo reales, tiempo de CPU en render() y estirones. */
export async function medir(ctx: GameContext, ms: number): Promise<Omit<Fase, "nombre">> {
  const scene = ctx.scene;
  const dts: number[] = [];
  let cpu = 0, n = 0, t0 = 0, last = performance.now();
  // Tiempo de GPU real por cuadro (consulta de temporizador): decide si el cuello es la GPU o la CPU. Solo donde el navegador lo expone.
  let gpuInst: EngineInstrumentation | null = null;
  try {
    if (ctx.engine.getCaps().timerQuery) { gpuInst = new EngineInstrumentation(ctx.engine); gpuInst.captureGPUFrameTime = true; }
  } catch { gpuInst = null; }
  const a = scene.onBeforeRenderObservable.add(() => { t0 = performance.now(); });
  const b = scene.onAfterRenderObservable.add(() => {
    const t = performance.now();
    cpu += t - t0; n++; dts.push(t - last); last = t;
  });
  await esperar(ms);
  scene.onBeforeRenderObservable.remove(a);
  scene.onAfterRenderObservable.remove(b);
  const gpuMs = gpuInst && gpuInst.gpuFrameTimeCounter.count > 3 ? r1(gpuInst.gpuFrameTimeCounter.average * 1e-6) : null;
  gpuInst?.dispose();
  dts.shift();
  dts.sort((x, y) => x - y);
  const med = dts.reduce((s, v) => s + v, 0) / Math.max(1, dts.length);
  return { fps: r1(1000 / Math.max(1, med)), cpuMs: r1(cpu / Math.max(1, n)), gpuMs, p95Ms: r1(dts[Math.floor(dts.length * 0.95)] ?? 0), maxMs: r1(dts[dts.length - 1] ?? 0) };
}

function infoGPU(ctx: GameContext): Record<string, unknown> {
  const gl = ctx.engine._gl as WebGL2RenderingContext;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "oculto",
    fabricante: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : "oculto",
    version: gl.getParameter(gl.VERSION),
    maxTextura: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxUnidadesTextura: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
    maxVectoresFragmento: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
    precisionAltaFragmento: (gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ?? 0) > 0,
    temporizadorGPU: !!gl.getExtension("EXT_disjoint_timer_query_webgl2")
  };
}

function escena(ctx: GameContext): Record<string, unknown> {
  const s = ctx.scene;
  const activos = s.getActiveMeshes();
  let tris = 0;
  const porMat: Record<string, { mallas: number; tris: number }> = {};
  activos.forEach((m: AbstractMesh) => {
    const t = (m.getTotalIndices?.() ?? 0) / 3;
    tris += t;
    const k = m.material?.name ?? "(sin material)";
    (porMat[k] ??= { mallas: 0, tris: 0 }).mallas++;
    porMat[k].tris += Math.round(t);
  });
  const texturas = s.textures
    .map((t: BaseTexture) => {
      const sz = t.getSize?.() ?? { width: 0, height: 0 };
      const mb = (sz.width * sz.height * 4 * (t.noMipmap ? 1 : 1.33)) / 1048576;
      return { nombre: (t.name ?? "").split("/").slice(-2).join("/").slice(0, 60), w: sz.width, h: sz.height, mb: r1(mb) };
    })
    .filter((t) => t.w > 0);
  texturas.sort((a, b) => b.mb - a.mb);
  return {
    mallasTotal: s.meshes.length,
    mallasActivas: activos.length,
    trianguloActivos: Math.round(tris),
    llamadasDibujo: medidorDe(ctx).llamadas(),
    cuadrosLargos: medidorDe(ctx).largos(),
    materiales: s.materials.length,
    texturasTotal: texturas.length,
    memoriaTexturasMB: r1(texturas.reduce((a, t) => a + t.mb, 0)),
    texturasMasPesadas: texturas.slice(0, 15),
    materialesMasCostosos: Object.entries(porMat).sort((a, b) => b[1].tris - a[1].tris).slice(0, 15).map(([k, v]) => ({ material: k, ...v })),
    dinosolos: ctx.dinos.length,
    esqueletos: s.skeletons.length,
    luces: s.lights.map((l) => l.name),
    sombras: !!ctx.shadow.generator,
    niebla: s.fogMode,
    particulas: s.particleSystems.length
  };
}

/** "Analizar equipo": mide ~6 s sin tope de cuadros y devuelve la calidad y los fps que conviene usar en este equipo. */
export async function analizarEquipo(ctx: GameContext, progreso: (t: string) => void): Promise<{ rec: Recomendacion; fps: number; p95: number }> {
  perfState.sinTope = true;
  try {
    progreso("Analizando el equipo… no toques la pantalla");
    await esperar(1500);
    const m = await medir(ctx, 6000);
    const nav = navigator as Navigator & { deviceMemory?: number };
    const rec = recomendar(ctx.quality.name, 1000 / Math.max(1, m.fps), m.p95Ms, nav.deviceMemory ?? null);
    return { rec, fps: m.fps, p95: m.p95Ms };
  } finally { perfState.sinTope = false; }
}

/** Corre la prueba completa (~45 s) y devuelve el informe. `progreso` recibe el texto de la fase actual. */
export async function correrPrueba(ctx: GameContext, progreso: (t: string) => void): Promise<Record<string, unknown>> {
  perfState.sinTope = true;
  const s = ctx.scene, eng = ctx.engine;
  const escalaOrig = eng.getHardwareScalingLevel();
  const fases: Fase[] = [];
  const cm = (re: RegExp): AbstractMesh[] => s.meshes.filter((m) => re.test(m.name) || re.test(m.material?.name ?? ""));
  const sinMallas = (lista: AbstractMesh[]) => ({ off: () => lista.forEach((m) => m.setEnabled(false)), on: () => lista.forEach((m) => m.setEnabled(true)) });
  const sg = ctx.shadow.generator;
  const luzSombra = s.lights.filter((l) => l.getShadowGenerator?.());
  const ip = s.imageProcessingConfiguration;
  const pruebas: { nombre: string; off: () => void; on: () => void }[] = [
    { nombre: "resolución 75%", off: () => eng.setHardwareScalingLevel(escalaOrig / 0.75), on: () => eng.setHardwareScalingLevel(escalaOrig) },
    { nombre: "resolución 50%", off: () => eng.setHardwareScalingLevel(escalaOrig / 0.5), on: () => eng.setHardwareScalingLevel(escalaOrig) },
    { nombre: "sin sombras", off: () => luzSombra.forEach((l) => { l.shadowEnabled = false; }), on: () => luzSombra.forEach((l) => { l.shadowEnabled = true; }) },
    { nombre: "sin luz de entorno (IBL)", ...(() => { const e = s.environmentTexture; return { off: () => { s.environmentTexture = null; }, on: () => { s.environmentTexture = e; } }; })() },
    { nombre: "sin niebla", ...(() => { const f = s.fogMode; return { off: () => { s.fogMode = 0; }, on: () => { s.fogMode = f; } }; })() },
    { nombre: "sin tone mapping", ...(() => { const t = ip.toneMappingEnabled; return { off: () => { ip.toneMappingEnabled = false; }, on: () => { ip.toneMappingEnabled = t; } }; })() },
    { nombre: "sin terreno", ...sinMallas(s.meshes.filter((m) => /terreno|terrain/i.test(m.name) && !/^fx:/.test(m.name))) },
    { nombre: "sin árboles/hojas", ...sinMallas(cm(/^(hojas|corteza)$/)) },
    { nombre: "sin rocas", ...sinMallas(cm(/^roca/)) },
    { nombre: "sin montañas", ...sinMallas(cm(/^montanas$/)) },
    { nombre: "sin agua", ...sinMallas(cm(/^agua|^ribbon/)) },
    { nombre: "sin cielo y nubes", ...sinMallas(s.meshes.filter((m) => /sky|cloud|^ray|motes/i.test(m.name) || /sky|cloud|ray|motes/i.test(m.material?.name ?? ""))) },
    { nombre: "sin dinosaurios", ...(() => { const r = ctx.dinos.map((d) => d.root); return { off: () => r.forEach((n) => n.setEnabled(false)), on: () => r.forEach((n) => n.setEnabled(true)) }; })() },
    { nombre: "sin huellas/efectos", ...sinMallas(cm(/^fx:/)) }
  ];
  void sg;
  progreso("Midiendo base (estático)…");
  await esperar(6000);   // deja asentar las sombras y la carga de texturas: la base ya no incluye esos tirones de arranque
  const base = await medir(ctx, 5000);
  fases.push({ nombre: "BASE", ...base });
  for (const [i, p] of pruebas.entries()) {
    progreso(`Prueba ${i + 1}/${pruebas.length}: ${p.nombre}…`);
    p.off();
    await esperar(600);
    const m = await medir(ctx, 2500);
    p.on();
    await esperar(300);
    fases.push({ nombre: p.nombre, ...m, ganancia: r1(m.fps - base.fps) });
  }
  eng.setHardwareScalingLevel(escalaOrig);
  perfState.sinTope = false;
  const nav = navigator as Navigator & { deviceMemory?: number; getBattery?: () => Promise<{ level: number; charging: boolean }> };
  let bateria: unknown = null;
  try { const b = await nav.getBattery?.(); if (b) bateria = { nivel: b.level, cargando: b.charging }; } catch { /* sin batería */ }
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const masCostosas = fases.filter((f) => f.ganancia !== undefined).sort((a, b) => (b.ganancia ?? 0) - (a.ganancia ?? 0)).slice(0, 5).map((f) => `${f.nombre}: +${f.ganancia} fps`);
  return {
    informe: "Huellas VR - prueba de rendimiento",
    fecha: new Date().toISOString(),
    version: typeof __BUILD__ === "number" ? __BUILD__ : 0,
    mundo: ctx.worldKey,
    calidad: ctx.quality.name,
    resumen: { fpsBase: base.fps, cpuRenderMs: base.cpuMs, estirones95Ms: base.p95Ms, peorCuadroMs: base.maxMs, loQueMasPesa: masCostosas,
      gpuMs: base.gpuMs,
      diagnostico: base.gpuMs !== null
        ? (base.gpuMs > base.cpuMs ? `limitado por GPU (${base.gpuMs} ms de GPU contra ${base.cpuMs} ms de CPU)` : `limitado por CPU (${base.cpuMs} ms de CPU contra ${base.gpuMs} ms de GPU)`)
        : (base.cpuMs > 1000 / base.fps * 0.7 ? "limitado por CPU (JavaScript/llamadas de dibujo)" : "limitado por GPU (relleno de píxeles, sombras o texturas)") },
    gobernador: { ...perfState.gobierno, pixelesMax: adapt.max, pixelesMin: adapt.min, refrescoHz: pantalla.hz },
    dispositivo: {
      userAgent: navigator.userAgent, nucleos: navigator.hardwareConcurrency, memoriaGB: nav.deviceMemory ?? null,
      pantalla: `${screen.width}x${screen.height}`, dpr: window.devicePixelRatio,
      renderizado: `${eng.getRenderWidth()}x${eng.getRenderHeight()}`, escalaHardware: r1(escalaOrig), bateria,
      memoriaJSMB: mem ? r1(mem.usedJSHeapSize / 1048576) : null, gl: infoGPU(ctx)
    },
    fases,
    escena: escena(ctx)
  };
}

/** Entrega el informe: compartir como archivo, descarga directa o texto para copiar. */
export async function entregar(informe: Record<string, unknown>): Promise<string> {
  const texto = JSON.stringify(informe, null, 1);
  const nombre = `huellas-rendimiento-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  // App Android (WebView): el puente nativo escribe el archivo en Descargas y copia el texto al portapapeles
  try {
    const nat = (window as unknown as { HuellasNative?: { guardarInforme?: (n: string, t: string) => string } }).HuellasNative;
    const donde = nat?.guardarInforme?.(nombre, texto);
    if (donde) return `Guardado en ${donde} (y copiado al portapapeles)`;
  } catch { /* sin puente nativo: sigue con compartir/descargar */ }
  const archivo = new File([texto], nombre, { type: "application/json" });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  try {
    if (nav.canShare?.({ files: [archivo] })) { await navigator.share({ files: [archivo], title: "Informe Huellas VR" }); return "Compartido"; }
  } catch { /* cae a descarga */ }
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(archivo);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return "Descargado en la carpeta Descargas (si no aparece, usa Copiar)";
  } catch { return "No se pudo descargar: usa Copiar"; }
}

/** Ventana con la prueba: botón iniciar, progreso, resumen y botones Guardar/Copiar. */
export function abrirPanelRendimiento(ctx: GameContext): void {
  if (document.getElementById("perfPanel")) return;
  const d = document.createElement("div");
  d.id = "perfPanel";
  d.style.cssText = "position:fixed;inset:0;z-index:99998;background:#000c;display:flex;align-items:center;justify-content:center;font-family:Georgia,serif";
  d.innerHTML = `<div style="width:min(92vw,640px);max-height:88vh;overflow:auto;background:#2a1a10;border:3px solid #1b100a;border-radius:16px;padding:16px;color:#f3e3c0;text-align:center">
    <h3 style="margin:0 0 8px">Rendimiento</h3>
    <div style="border:1px solid #6b4a30;border-radius:12px;padding:10px;margin-bottom:10px">
      <p id="anTxt" style="margin:0 0 8px;font-size:14px">Analiza tu equipo y elige la mejor calidad automáticamente. Dura unos 8 segundos.</p>
      <button id="anGo" style="padding:10px 16px;border-radius:10px;border:0;background:#e0a93b;font-weight:bold">Analizar equipo</button>
      <div style="margin-top:10px;font-size:13px">Calidad:
        <button data-q="baja" class="anQ">Baja</button><button data-q="media" class="anQ">Media</button><button data-q="alta" class="anQ">Alta</button></div>
      <div style="margin-top:6px;font-size:13px">Cuadros por segundo:
        <button data-f="30" class="anF">30</button><button data-f="60" class="anF">60</button><button data-f="0" class="anF">Sin tope</button></div>
    </div>
    <h4 style="margin:0 0 4px">Informe técnico</h4>
    <p id="pfTxt" style="margin:6px 0;font-size:14px">Dura unos 45 segundos. No muevas el celular ni toques la pantalla mientras mide.</p>
    <pre id="pfRes" style="text-align:left;font-size:12px;white-space:pre-wrap;margin:8px 0"></pre>
    <div id="pfBtns" style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
      <button id="pfGo" style="padding:10px 16px;border-radius:10px;border:0;background:#e0a93b;font-weight:bold">Iniciar prueba</button>
      <button id="pfCerrar" style="padding:10px 16px;border-radius:10px;border:0;background:#6b4a30;color:#f3e3c0">Cerrar</button>
    </div></div>`;
  document.body.appendChild(d);
  const q = <T extends HTMLElement>(id: string): T => d.querySelector<T>("#" + id)!;
  q("pfCerrar").onclick = () => d.remove();
  const marcar = (): void => {
    const fpsSel = leerFps();
    d.querySelectorAll<HTMLButtonElement>(".anQ").forEach((b) => { b.style.cssText = `margin:2px;padding:6px 10px;border-radius:8px;border:0;background:${b.dataset.q === ctx.quality.name ? "#e0a93b" : "#6b4a30"};color:${b.dataset.q === ctx.quality.name ? "#000" : "#f3e3c0"}`; });
    d.querySelectorAll<HTMLButtonElement>(".anF").forEach((b) => { const on = fpsSel !== null && String(fpsSel) === b.dataset.f; b.style.cssText = `margin:2px;padding:6px 10px;border-radius:8px;border:0;background:${on ? "#e0a93b" : "#6b4a30"};color:${on ? "#000" : "#f3e3c0"}`; });
  };
  marcar();
  d.querySelectorAll<HTMLButtonElement>(".anQ").forEach((b) => { b.onclick = () => { if (b.dataset.q !== ctx.quality.name) setQuality(b.dataset.q as "baja" | "media" | "alta"); }; });
  d.querySelectorAll<HTMLButtonElement>(".anF").forEach((b) => { b.onclick = () => { guardarFps(Number(b.dataset.f) as FpsElegido); marcar(); q("anTxt").textContent = "Listo: se aplica de inmediato."; }; });
  q("anGo").onclick = async () => {
    q<HTMLButtonElement>("anGo").disabled = true;
    d.style.background = "#0006";
    try {
      const r = await analizarEquipo(ctx, (t) => { q("anTxt").textContent = t; });
      d.style.background = "#000c";
      guardarFps(r.rec.fps);
      marcar();
      q("anTxt").textContent = `${r.rec.motivo}. Medido: ${r.fps} fps.`;
      if (r.rec.calidad !== ctx.quality.name) { q("anTxt").textContent += " Cambiando la calidad…"; setTimeout(() => setQuality(r.rec.calidad), 1200); }
      else q<HTMLButtonElement>("anGo").disabled = false;
    } catch (e) {
      d.style.background = "#000c";
      q("anTxt").textContent = "No se pudo analizar: " + String((e as Error)?.message ?? e);
      q<HTMLButtonElement>("anGo").disabled = false;
    }
  };
  q("pfGo").onclick = async () => {
    q<HTMLButtonElement>("pfGo").disabled = true;
    d.style.background = "#0006";
    try {
      const inf = await correrPrueba(ctx, (t) => { q("pfTxt").textContent = t; });
      d.style.background = "#000c";
      const r = inf.resumen as { fpsBase: number; cpuRenderMs: number; estirones95Ms: number; loQueMasPesa: string[]; diagnostico: string };
      q("pfTxt").textContent = "Listo. Guarda el archivo y envíamelo.";
      q("pfRes").textContent = `FPS base: ${r.fpsBase}\nCPU por cuadro: ${r.cpuRenderMs} ms${(inf.resumen as { gpuMs: number | null }).gpuMs !== null ? `\nGPU por cuadro: ${(inf.resumen as { gpuMs: number }).gpuMs} ms` : ""}\nEstirones (p95): ${r.estirones95Ms} ms\n${r.diagnostico}\n\nLo que más pesa:\n- ${r.loQueMasPesa.join("\n- ")}`;
      q("pfBtns").innerHTML = `<button id="pfSave" style="padding:10px 16px;border-radius:10px;border:0;background:#e0a93b;font-weight:bold">Guardar archivo</button>
        <button id="pfCopy" style="padding:10px 16px;border-radius:10px;border:0;background:#8a6a3a;color:#fff">Copiar texto</button>
        <button id="pfCerrar2" style="padding:10px 16px;border-radius:10px;border:0;background:#6b4a30;color:#f3e3c0">Cerrar</button>`;
      q("pfCerrar2").onclick = () => d.remove();
      q("pfSave").onclick = async () => { q("pfTxt").textContent = await entregar(inf); };
      q("pfCopy").onclick = async () => {
        try { await navigator.clipboard.writeText(JSON.stringify(inf)); q("pfTxt").textContent = "Copiado. Pégalo en el chat."; }
        catch { q("pfRes").textContent = JSON.stringify(inf); q("pfTxt").textContent = "Selecciona y copia este texto."; }
      };
    } catch (e) {
      perfState.sinTope = false;
      q("pfTxt").textContent = "Error en la prueba: " + String((e as Error)?.message ?? e);
    }
  };
}

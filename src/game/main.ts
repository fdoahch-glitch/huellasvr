declare const __BUILD__: number;
import { abrirPanelRendimiento, perfState } from "./shell/perfReport";
import { irARemotoSiCorresponde } from "./shell/update";
import { cuadrosEfectivos, fpsMaximo, medirRefresco, pantalla } from "./shell/ajustes";
import { medidorDe } from "./shell/instrument";
import "./shell/ui.css";
import "./shell/hub.css";
import "./shell/game.css";
import { createContext, type DisposableContext } from "./createContext";
import { buildDinoList, publishedWorlds, realMode } from "./config";
import { setupWorldEnvironment } from "./world";
import { setupFlora } from "./flora";
import { setupBlenderWorld, esMovil } from "./world/blenderWorld";
import { setupDinos, warmUp } from "./dinos";
import { setupControls, enterVisor, exitVisor, isVisorActive } from "./controls";
import { setupAtmosphere, cycleTimeOfDay, toggleRain, toggleMute, setQuality } from "./atmosphere";
import { setupHud, type HudHandle } from "./shell/hud";

const params = new URLSearchParams(location.search);
const requested = params.get("mundo") ?? "";
const worldKey = publishedWorlds[requested] ? requested : "portada";
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | void> =>
  Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, ms))]);

/** Cambia de mundo recargando la página (libera toda la GPU, igual que el original). */
export function goWorld(key: string | null): void {
  byId("fadeBlk").style.opacity = "1";
  try {
    if (isVisorActive()) sessionStorage.setItem("huellasVisor", "1"); else sessionStorage.removeItem("huellasVisor");
    sessionStorage.setItem("huellasAuto", "1");
  } catch { /* sin almacenamiento */ }
  setTimeout(() => { location.href = key ? `${location.pathname}?mundo=${key}` : location.pathname; }, 400);
}

async function boot(): Promise<void> {
  await medirRefresco();   // ~0,5 s antes de cargar: así el ritmo de cuadros se ajusta a la pantalla (60, 90, 120 Hz)
  const ctx: DisposableContext = createContext(canvas, worldKey) as DisposableContext;
  // Si la GPU del celular pierde el contexto (memoria/tiempo), baja un nivel de calidad y recarga sola, una sola vez.
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    const orden = ["baja", "media", "alta"];
    const i = orden.indexOf(ctx.quality.name);
    if (i <= 0 || sessionStorage.getItem("huellasBajada")) return;
    sessionStorage.setItem("huellasBajada", "1");
    try { localStorage.setItem("huellasQ", orden[i - 1]); } catch { /* sin almacenamiento */ }
    setTimeout(() => location.reload(), 800);
  });
  medidorDe(ctx);   // empieza a contar llamadas de dibujo y cuadros largos desde el inicio
  const { world } = ctx;
  const real = realMode();
  const dinoList = buildDinoList(world, ctx.quality, real);
  document.title = `${world.title} · Huellas VR`;

  const hud: HudHandle = setupHud(ctx, { dinoCount: dinoList.length, real, hub: !!world.hub });
  hud.setProgress(0, "Cargando…");

  // Celular: 30 cuadros por segundo en pantalla normal (ahorra GPU, CPU y batería); en visor, sin tope (60).
  const movil = esMovil();
  const params0 = new URLSearchParams(location.search);
  void params0;
  void movil;
  // Diagnóstico: 5 toques rápidos en la esquina superior izquierda muestran/ocultan fps, resolución y mallas.
  let toques: number[] = [];
  let panel: HTMLDivElement | null = null;
  window.addEventListener("pointerdown", (e) => {
    if (e.clientX > 90 || e.clientY > 90) return;
    const t = performance.now();
    toques = toques.filter((x) => t - x < 1800).concat(t);
    if (toques.length < 5) return;
    toques = [];
    if (panel) { panel.remove(); panel = null; return; }
    panel = document.createElement("div");
    panel.style.cssText = "position:fixed;left:6px;top:6px;z-index:99999;background:#000b;color:#9f9;font:12px monospace;padding:6px 8px;border-radius:6px;pointer-events:none;white-space:pre";
    document.body.appendChild(panel);
    const tick = (): void => {
      if (!panel) return;
      const med = medidorDe(ctx), lg = med.largos();
      panel.textContent = `${ctx.engine.getFps().toFixed(0)} fps  ${ctx.engine.getRenderWidth()}x${ctx.engine.getRenderHeight()}\nmallas ${ctx.scene.getActiveMeshes().length}  llamadas ${med.llamadas()}\ncuadros >20ms ${lg.mayor20}  >33ms ${lg.mayor33}  >50ms ${lg.mayor50} de ${lg.total}\ncalidad ${ctx.quality.name}  v${typeof __BUILD__ === "number" ? __BUILD__ : 0}`;
      setTimeout(tick, 500);
    };
    tick();
  });
  let ultimo = 0;
  // El bucle de dibujo NO arranca mientras se carga el mundo: así la GPU no compite con la descarga/decodificación de
  // texturas y modelos ni con la compilación de shaders. Arranca al terminar el precalentamiento (o de inmediato en el menú).
  let bucle = false;
  const iniciarBucle = (): void => {
    if (bucle) return;
    bucle = true;
    ctx.engine.runRenderLoop(() => {
      const fpsMax = fpsMaximo();   // se lee en cada cuadro: el panel de rendimiento lo puede cambiar sin recargar
      if (fpsMax > 0 && !perfState.sinTope && !isVisorActive()) {
        // Se frena si el refresco es múltiplo del tope (120 Hz → 1 de cada 2). En 60 Hz no hace falta. En 90 Hz arranca sin freno
        // y el gobernador de perf.ts lo fija a 1 de cada 2 (45 fps parejos) en cuanto ve que no sostiene 90: mezclar cuadros de
        // 11 y 22 ms se siente peor que 45 constantes.
        const n = cuadrosEfectivos(fpsMax);
        if (n > 1) {
          const t = performance.now();
          if (t - ultimo < ((n - 0.5) * 1000) / pantalla.hz) return;
          ultimo = t;
        }
      }
      ctx.scene.render();
    });
  };
  if (world.hub) iniciarBucle();
  window.addEventListener("resize", () => ctx.engine.resize());
  window.addEventListener("pagehide", () => ctx.dispose());

  if (!world.hub) {
    await setupWorldEnvironment(ctx);
    await setupAtmosphere(ctx);
  }

  if (world.hub) {
    const { setupHub } = await import("./shell/hub");
    await setupHub(ctx, { goWorld, onProgress: hud.setProgress });
  } else {
    await setupFlora(ctx);
    if (params.get("blender") !== "0" && worldKey !== "portada") {
      try { await setupBlenderWorld(ctx); } catch (e) { console.warn("mundo Blender no disponible, se usa el procedural", e); }
    }
    ctx.events.addEventListener("dino-loaded", (e) => {
      const { loaded, total } = (e as CustomEvent<{ loaded: number; total: number }>).detail;
      hud.setProgress(Math.min(100, (loaded / Math.max(1, total)) * 100), `Cargando dinosaurios… ${loaded} de ${total}`);
    });
    await setupDinos(ctx);
    hud.setProgress(100, "Preparando gráficos…");
    await withTimeout(warmUp(ctx), 20000);
  }
  iniciarBucle();

  await setupControls(ctx);
  hud.ready();

  ctx.events.addEventListener("cycle-time", () => cycleTimeOfDay(ctx));
  ctx.events.addEventListener("toggle-rain", () => toggleRain(ctx));
  ctx.events.addEventListener("go-home", () => goWorld(null));
  byId("btnHora").addEventListener("click", () => cycleTimeOfDay(ctx));
  byId("btnLluvia").addEventListener("click", () => toggleRain(ctx));
  byId("btnSonido").addEventListener("click", () => toggleMute(ctx));
  byId("btnCalidad").addEventListener("click", () => {
    const order = ["baja", "media", "alta"] as const;
    setQuality(order[(order.indexOf(ctx.quality.name) + 1) % 3]);
  });
  byId("btnPerf").addEventListener("click", () => abrirPanelRendimiento(ctx));
  byId("btnVisor2").addEventListener("click", () => void enterVisor(ctx));
  byId("btnVisor").addEventListener("click", () => { hud.start(); void enterVisor(ctx); });
  byId("btnExplore").addEventListener("click", () => hud.start());
  (window as unknown as { huellasVR: unknown }).huellasVR = { enter: () => enterVisor(ctx), exit: () => exitVisor(ctx), ctx };

  byId("fadeBlk").style.opacity = "0";
}

if (!irARemotoSiCorresponde()) boot().then(() => { try { sessionStorage.removeItem("huellasRetry"); } catch { /* sin almacenamiento */ } }).catch((error) => {
  console.error(error);
  const text = document.getElementById("loadtext");
  // Si el celular aún no suelta el WebGL de la página anterior, reintenta solo (hasta 4 veces)
  const n = parseInt(sessionStorage.getItem("huellasRetry") ?? "0", 10) || 0;
  if (/WebGL/i.test(String((error as Error)?.message ?? error)) && n < 4) {
    sessionStorage.setItem("huellasRetry", String(n + 1));
    if (text) text.textContent = "Preparando la GPU…";
    setTimeout(() => location.reload(), 1500);
    return;
  }
  if (text) text.textContent = `No se pudo cargar el mundo: ${String((error as Error)?.message ?? error).slice(0, 160)}`;
});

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
  const ctx: DisposableContext = createContext(canvas, worldKey) as DisposableContext;
  const { world } = ctx;
  const real = realMode();
  const dinoList = buildDinoList(world, ctx.quality, real);
  document.title = `${world.title} · Huellas VR`;

  const hud: HudHandle = setupHud(ctx, { dinoCount: dinoList.length, real, hub: !!world.hub });
  hud.setProgress(0, "Cargando…");

  // Celular: 30 cuadros por segundo en pantalla normal (ahorra GPU, CPU y batería); en visor, sin tope (60).
  const movil = esMovil();
  const params0 = new URLSearchParams(location.search);
  const fpsMax = parseInt(params0.get("fps") ?? "", 10) || (movil ? 30 : 0);
  let ultimo = 0;
  ctx.engine.runRenderLoop(() => {
    if (fpsMax > 0 && !isVisorActive()) {
      const t = performance.now();
      if (t - ultimo < 1000 / fpsMax - 3) return;
      ultimo = t;
    }
    ctx.scene.render();
  });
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
    await withTimeout(warmUp(ctx), 14000);
  }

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
  byId("btnVisor2").addEventListener("click", () => void enterVisor(ctx));
  byId("btnVisor").addEventListener("click", () => { hud.start(); void enterVisor(ctx); });
  byId("btnExplore").addEventListener("click", () => hud.start());
  (window as unknown as { huellasVR: unknown }).huellasVR = { enter: () => enterVisor(ctx), exit: () => exitVisor(ctx), ctx };

  byId("fadeBlk").style.opacity = "0";
}

boot().catch((error) => {
  console.error(error);
  const text = document.getElementById("loadtext");
  if (text) text.textContent = `No se pudo cargar el mundo: ${String((error as Error)?.message ?? error).slice(0, 160)}`;
});

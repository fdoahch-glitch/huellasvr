import { EYE_HEIGHT } from "../config";
import type { GameContext } from "../context";

const ojos = `ojos a ${EYE_HEIGHT.toFixed(1).replace(".", ",")} m`;

export interface HudHandle {
  setProgress(percent: number, text: string): void;
  /** El mundo ya está cargado: muestra «Explorar / Usar con visor» o entra directo. */
  ready(): void;
  /** Oculta el cargador y muestra el HUD. */
  start(): void;
}

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export function setupHud(ctx: GameContext, opts: { dinoCount: number; real: boolean; hub: boolean }): HudHandle {
  const { world } = ctx;
  const loader = byId("loader");
  const hud = byId("hud");
  byId("loader").querySelector("h1")!.textContent = opts.hub ? "HUELLAS" : world.title;
  loader.querySelector(".sub")!.textContent = opts.hub ? "por Marité Villablanca" : world.sub;
  hud.querySelector(".title")!.textContent = opts.hub ? "Huellas" : world.title + (opts.real ? ` · tamaño real · tus ${ojos}` : "");
  byId("loadtext").textContent = opts.hub ? "Cargando…" : `Cargando dinosaurios… 0 de ${opts.dinoCount}`;
  if (opts.hub) {
    loader.classList.add("hubmode");
    document.body.classList.add("hubmode");
    hud.querySelector(".hint")!.textContent =
      "Toca una casilla, o mírala unos segundos, para entrar a su mundo · con mando: ◀ ▶ y A";
    initRealButton(opts.real);
  }

  const start = (): void => {
    if (opts.hub) {
      loader.classList.add("fadeout");
      setTimeout(() => loader.classList.add("hidden"), 750);
    } else loader.classList.add("hidden");
    hud.classList.remove("hidden");
    if (!opts.hub) ctx.events.dispatchEvent(new CustomEvent("check-sensors"));
  };

  return {
    setProgress(percent, text) {
      byId("barfill").style.width = `${percent}%`;
      byId("loadtext").textContent = text;
    },
    ready() {
      let auto = false;
      let visor = false;
      try {
        auto = sessionStorage.getItem("huellasAuto") === "1";
        visor = sessionStorage.getItem("huellasVisor") === "1";
        sessionStorage.removeItem("huellasAuto");
      } catch { /* sin almacenamiento */ }
      byId("loadtext").textContent = "¡Listo!";
      if (opts.hub || auto) setTimeout(start, 250);
      else byId("startbtns").classList.remove("hidden");
      if (visor) setTimeout(() => { start(); void (window as unknown as { huellasVR?: { enter(): void } }).huellasVR?.enter(); }, 400);
    },
    start
  };
}

function initRealButton(initial: boolean): void {
  const button = byId<HTMLButtonElement>("btnReal");
  let on = initial;
  button.classList.remove("hidden");
  const paint = (): void => {
    button.textContent = on ? `🦖 Tamaño real: SÍ · tus ${ojos}` : "🦖 Tamaño real: NO";
    button.classList.toggle("on", on);
  };
  paint();
  button.addEventListener("click", () => {
    on = !on;
    try { localStorage.setItem("huellasReal", on ? "1" : "0"); } catch { /* sin almacenamiento */ }
    paint();
  });
}

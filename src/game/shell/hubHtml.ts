import { Color3, MeshBuilder, StandardMaterial, Texture, type Mesh } from "@babylonjs/core";
import type { GameContext } from "../context";
import { allDinos } from "../config";
import { INFO } from "../dinos/info";
import { setupShowcase, type ShowcaseHandle } from "../dinos";
import { actualizarApp, esApp } from "./update";

/* Menú de inicio nuevo (celular vertical y horizontal, PC): paisaje de fondo + tarjetas HTML responsivas.
   Los dinosaurios siguen siendo 3D: cada uno se coloca sobre la ventana de su tarjeta, también al deslizar.
   En modo visor (estéreo) se usa el menú antiguo con casillas de mirada (hub.ts). */

const PZ = -3.6;
const PY = 1.4;
const DOFF = 1.0;
const IMG_ASPECT = 2048 / 760;
const CARDS: { dino: string; world: string; len: number; yaw?: number; sub: string; fm: string; fit?: number }[] = [
  { dino: "chilesaurus", world: "aysen", len: 2.2, sub: "Jurásico", fm: "Fm. Toqui · Aysén", fit: 0.74 },
  { dino: "atacamatitan", world: "atacamatitan", len: 2.6, yaw: -1.02, sub: "Cretácico", fm: "Fm. Tolar · Atacama", fit: 0.6 },
  { dino: "arackar", world: "arackar", len: 2.4, sub: "Cretácico", fm: "Fm. Hornitos · Atacama", fit: 0.74 },
  { dino: "gonkoken", world: "patagonia", len: 2.3, sub: "Cretácico", fm: "Fm. Dorotea · Magallanes", fit: 0.74 },
  { dino: "stegouros", world: "stegouros", len: 1.25, sub: "Cretácico", fm: "Fm. Dorotea · Magallanes", fit: 0.64 }
];

/** Huella de tres dedos (ornamento del diario de campo). */
const HUELLA = `<svg class="huella" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c-2.6 0-4-1.6-4-3.6 0-1.8 1.7-3.2 4-3.2s4 1.4 4 3.2c0 2-1.4 3.6-4 3.6zM5.2 13.2c-1.2-.5-1.6-2.3-.9-3.9s2.1-2.4 3.3-1.9 1.6 2.3.9 3.9-2.1 2.4-3.3 1.9zm13.6 0c-1.2.5-2.6-.3-3.3-1.9s-.3-3.4.9-3.9 2.6.3 3.3 1.9.3 3.4-.9 3.9zM9.6 8.6C8.4 8.2 7.9 6.4 8.5 4.8s1.9-2.5 3.1-2.1 1.7 2.2 1.1 3.8-1.9 2.6-3.1 2.1zm4.8 0c-1.2.5-2.5-.5-3.1-2.1s-.1-3.4 1.1-3.8 2.5.5 3.1 2.1.1 3.4-1.1 3.8z" fill="currentColor"/></svg>`;

export async function setupHubHtml(
  ctx: GameContext,
  opts: { goWorld: (key: string | null) => void; onProgress: (percent: number, text: string) => void; openQuality: () => void }
): Promise<void> {
  const { scene } = ctx;
  scene.clearColor.set(0.06, 0.1, 0.07, 1);
  scene.fogMode = 0;
  document.body.classList.add("hubnew");

  /* Fondo: paisaje a pantalla completa (cubre sin deformar) con un leve vaivén. */
  const bg = MeshBuilder.CreatePlane("hub-bg", { width: 1, height: 1 }, scene) as Mesh;
  bg.isPickable = false;
  const bgMat = new StandardMaterial("hub-bg-mat", scene);
  bgMat.disableLighting = true;
  bgMat.fogEnabled = false;
  bgMat.backFaceCulling = false;
  const tex = new Texture(ctx.asset("img/menu_fondo.jpg"), scene, false, true, Texture.TRILINEAR_SAMPLINGMODE, () => { tex.anisotropicFilteringLevel = 8; });
  bgMat.emissiveTexture = tex;
  bgMat.diffuseColor = Color3.Black();
  bgMat.specularColor = Color3.Black();
  bg.material = bgMat;

  /* HTML */
  const ui = document.createElement("div");
  ui.id = "hubUI";
  ui.innerHTML = `
    <header><img class="hlogo" src="./img/logo.png" alt="Huellas VR">
      <p class="hsub">${HUELLA}<span>Diario de campo · Chile</span>${HUELLA}</p>
      <p class="hsub2">Elige un espécimen y camina por su mundo</p></header>
    <div class="hcards" id="hcards"></div>
    <footer>
      <button id="hVisor" type="button"><span>🥽</span> Visor VR</button>
      <button id="hCalidad" type="button"><span>⚙</span> Calidad: <b id="hQ"></b></button>
      <button id="hUpdate" type="button" hidden><span>⬇</span> <b>Actualizar</b></button>
    </footer>`;
  document.body.appendChild(ui);
  ctx.onDispose(() => { ui.remove(); document.body.classList.remove("hubnew"); });
  ui.querySelector<HTMLElement>("#hQ")!.textContent = ctx.quality.name;
  const bUp = ui.querySelector<HTMLButtonElement>("#hUpdate")!;
  if (esApp()) {
    bUp.hidden = false;
    bUp.addEventListener("click", () => void actualizarApp((t) => { bUp.querySelector("b")!.textContent = t; }));
  }
  const wrap = ui.querySelector<HTMLElement>("#hcards")!;
  const showcases: (ShowcaseHandle | null)[] = [];
  const els: HTMLElement[] = [];

  let lastGo = 0;
  const go = (world: string): void => {
    const now = performance.now();
    if (now - lastGo < 900) return;
    lastGo = now;
    opts.goWorld(world);
  };

  CARDS.forEach((c, i) => {
    const d = allDinos.find((x) => x.id === c.dino);
    const info = INFO[c.dino];
    const el = document.createElement("button");
    el.type = "button";
    el.className = "hcard";
    el.innerHTML = `<span class="tag"><i>N.º ${String(i + 1).padStart(2, "0")}</i><em>${c.sub}</em></span>
      <span class="win"><span class="scale" aria-hidden="true"></span></span>
      <span class="plate"><b>${d?.name ?? c.dino}</b><i>${info?.sci ?? ""}</i><small>${c.fm}</small><em>${info?.size ?? ""}</em><u>Abrir expediente</u></span>`;
    el.setAttribute("aria-label", `${d?.name ?? c.dino}, ${info?.sci ?? ""}. ${c.sub}. Entrar a su mundo`);
    el.addEventListener("click", () => go(c.world));
    el.addEventListener("pointerenter", () => showcases[i]?.setExcited(true));
    el.addEventListener("pointerleave", () => showcases[i]?.setExcited(false));
    wrap.appendChild(el);
    els.push(el);
  });
  ui.querySelector("#hVisor")!.addEventListener("click", () => (window as unknown as { huellasVR: { enter(): void } }).huellasVR.enter());
  ui.querySelector("#hCalidad")!.addEventListener("click", () => opts.openQuality());

  for (let i = 0; i < CARDS.length; i++) {
    opts.onProgress((i / CARDS.length) * 100, "Cargando…");
    const c = CARDS[i];
    showcases[i] = await setupShowcase(ctx, c.dino, { len: c.len, yaw: c.yaw ?? 0.55, fitW: c.len, fitH: c.len * 0.62 });
  }

  /* Cada cuadro: fondo cubriendo la pantalla y dinosaurios sobre su ventana. */
  ctx.onFrame((_dt, time) => {
    const eng = ctx.engine;
    const W = eng.getRenderWidth(), H = eng.getRenderHeight();
    if (!W || !H) return;
    const aspect = W / H;
    const t = Math.tan(ctx.camera.fov / 2);
    const dBg = -PZ;
    const viewH = 2 * dBg * t, viewW = viewH * aspect;
    const bh = Math.max(viewH, viewW / IMG_ASPECT) * 1.04;
    bg.scaling.set(bh * IMG_ASPECT, bh, 1);
    const slack = (bh * IMG_ASPECT - viewW) / 2;
    bg.position.set(Math.sin(time * 0.0001 * 1000 * 0.35) * Math.min(slack, 0.25), PY, PZ);

    const dd = -(PZ + DOFF);
    const halfH = dd * t, halfW = halfH * aspect;
    const rect = ui.getBoundingClientRect();
    const sx = W / Math.max(1, rect.width), sy = H / Math.max(1, rect.height);
    for (let i = 0; i < els.length; i++) {
      const sc = showcases[i];
      if (!sc) continue;
      const r = els[i].querySelector<HTMLElement>(".win")!.getBoundingClientRect();
      const visible = r.right > 0 && r.left < rect.width && r.width > 4;
      sc.root.setEnabled(visible);
      if (!visible) continue;
      const px = (r.left + r.width / 2) * sx, py = (r.top + r.height * 0.86) * sy;
      sc.root.position.set((px / W - 0.5) * 2 * halfW, PY + (0.5 - py / H) * 2 * halfH, PZ + DOFF);
      const unit = (2 * halfH) / H;
      sc.root.scaling.setAll((r.width * sx * (CARDS[i].fit ?? 0.74) * unit) / CARDS[i].len);
    }
  });
}

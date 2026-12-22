import { Color3, MeshBuilder, StandardMaterial, Texture, type Mesh } from "@babylonjs/core";
import type { GameContext } from "../context";
import { allDinos } from "../config";
import { INFO } from "../dinos/info";
import { setupShowcase, type ShowcaseHandle } from "../dinos";
import { actualizarApp, esApp } from "./update";
import { getState } from "../controls/state";
import { setupHubVr } from "./hubVr";

/* Menú de inicio nuevo (celular vertical y horizontal, PC): paisaje de fondo + tarjetas HTML responsivas.
   Los dinosaurios siguen siendo 3D: cada uno se coloca sobre la ventana de su tarjeta, también al deslizar.
   En modo visor (estéreo) se usa el menú antiguo con casillas de mirada (hub.ts). */

const PZ = -3.6;
const PY = 1.4;
const DOFF = 1.0;
const IMG_ASPECT = 2048 / 760;
const CARDS: { dino: string; world: string; len: number; yaw?: number; sub: string; fit?: number }[] = [
  { dino: "chilesaurus", world: "aysen", len: 2.2, sub: "Jurásico", fit: 0.74 },
  { dino: "atacamatitan", world: "atacamatitan", len: 2.6, yaw: -1.02, sub: "Cretácico", fit: 0.6 },
  { dino: "arackar", world: "arackar", len: 2.4, sub: "Cretácico", fit: 0.74 },
  { dino: "gonkoken", world: "patagonia", len: 2.3, sub: "Cretácico", fit: 0.74 },
  { dino: "stegouros", world: "stegouros", len: 1.25, sub: "Cretácico", fit: 0.64 }
];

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
    <header>
      <div class="hl"></div>
      <div class="hbrand"><img class="hlogo" src="./img/logo.png" alt="Huellas VR"><p class="hsub">Cuaderno de campo · Dinosaurios de Chile</p></div>
      <div class="hr"></div>
    </header>
    <div class="hcards" id="hcards"></div>
    <footer>
      <button id="hVisor" class="pbtn" type="button"><span>◎</span> Visor VR</button>
      <button id="hCalidad" class="pbtn" type="button"><span>⛏</span> Calidad: <b id="hQ"></b></button>
      <button id="hUpdate" class="pbtn" type="button" hidden><span>↓</span> Actualizar</button>
      <p id="hStatus" class="hstatus" hidden></p>
    </footer>`;
  document.body.appendChild(ui);
  /* Las herramientas (hora, lluvia, sonido, calidad, rendimiento) y «tamaño real» viven en la cabecera del menú. */
  const tools = document.getElementById("tools"), real = document.getElementById("btnReal"), hud = document.getElementById("hud");
  if (real) ui.querySelector(".hl")!.appendChild(real);
  if (tools) ui.querySelector(".hr")!.appendChild(tools);
  ctx.onDispose(() => {
    if (real) hud?.appendChild(real);
    if (tools) hud?.appendChild(tools);
    ui.remove();
    document.body.classList.remove("hubnew");
  });
  ui.querySelector<HTMLElement>("#hQ")!.textContent = ctx.quality.name;
  const bUp = ui.querySelector<HTMLButtonElement>("#hUpdate")!;
  const status = ui.querySelector<HTMLElement>("#hStatus")!;
  if (esApp()) {
    bUp.hidden = false;
    bUp.addEventListener("click", () => void actualizarApp((t) => { status.hidden = false; status.textContent = t; }));
    if (new URLSearchParams(location.search).get("autoupdate") === "1") bUp.click();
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
    el.innerHTML = `<span class="win"><s class="num">N.º ${String(i + 1).padStart(2, "0")}</s></span>
      <span class="plate"><b>${d?.name ?? c.dino}</b><i>${info?.sci ?? ""}</i><em>${c.sub} · ${info?.size ?? ""}</em><u>Entrar a su mundo</u></span>`;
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

  /* Modo visor: el menú se cuelga en el mundo (hubVr.ts) y este diseño HTML se oculta. */
  const realBtn = document.getElementById("btnReal");
  setupHubVr(ctx, {
    bg, bgAspect: IMG_ASPECT, logoUrl: ctx.asset("img/logo.png"),
    cards: CARDS.map((c, i) => {
      const info = INFO[c.dino];
      return { title: allDinos.find((x) => x.id === c.dino)?.name ?? c.dino, sci: info?.sci ?? "", meta: `${c.sub} · ${info?.size ?? ""}`, world: c.world, len: c.len, fit: c.fit ?? 0.74 + 0 * i };
    }),
    showcases: () => showcases,
    go,
    openQuality: opts.openQuality,
    qualityName: () => ctx.quality.name,
    realOn: () => !!realBtn?.classList.contains("on"),
    toggleReal: () => realBtn?.click()
  });
  const st = getState(ctx);

  /* Cada cuadro: fondo cubriendo la pantalla y dinosaurios sobre su ventana. */
  ctx.onFrame((_dt, time) => {
    if (st.stereo) return;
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
    const area = wrap.getBoundingClientRect();
    for (let i = 0; i < els.length; i++) {
      const sc = showcases[i];
      if (!sc) continue;
      const r = els[i].querySelector<HTMLElement>(".win")!.getBoundingClientRect();
      /* El dinosaurio solo se ve si su ventana cabe entera en la lista (en vertical la lista puede desplazarse). */
      const visible = r.width > 4 && r.height > 4 && r.left >= area.left - 2 && r.right <= area.right + 2 && r.top >= area.top - 2 && r.bottom <= area.bottom + 2;
      sc.root.setEnabled(visible);
      if (!visible) continue;
      const px = (r.left + r.width / 2) * sx, py = (r.top + r.height * 0.86) * sy;
      sc.root.position.set((px / W - 0.5) * 2 * halfW, PY + (0.5 - py / H) * 2 * halfH, PZ + DOFF);
      const unit = (2 * halfH) / H;
      /* Cabe a lo ancho y a lo alto de su ventana (el cuerpo mide ~0,62 del largo). */
      const fit = CARDS[i].fit ?? 0.74;
      const byW = (r.width * sx * fit * 1.2 * unit) / CARDS[i].len;
      const byH = (r.height * sy * 0.85 * unit) / (CARDS[i].len * 0.62);
      sc.root.scaling.setAll(Math.min(byW, byH));
    }
  });
}

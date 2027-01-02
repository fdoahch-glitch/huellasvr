import { Color3, DynamicTexture, MeshBuilder, StandardMaterial, Texture, type Mesh } from "@babylonjs/core";
import type { GameContext } from "../context";
import { allDinos } from "../config";
import { INFO } from "../dinos/info";
import { setupShowcase, type ShowcaseHandle } from "../dinos";
import { actualizarApp, compilacionInstalada, esApp } from "./update";
import { getState } from "../controls/state";
import { setupHubVr } from "./hubVr";

/* Menú de inicio nuevo (celular vertical y horizontal, PC): paisaje de fondo + tarjetas HTML responsivas.
   Los dinosaurios siguen siendo 3D: cada uno se coloca sobre la ventana de su tarjeta, también al deslizar.
   En modo visor (estéreo) se usa el menú antiguo con casillas de mirada (hub.ts). */

const PZ = -3.6;
const PY = 1.4;
const DOFF = 1.0;
/** Giro extra (rad) que deja a cada dinosaurio casi de perfil en su casilla. */
const PERFIL = 1.0;
const IMG_ASPECT = 2048 / 760;
/* claro: fondo gris azulado claro para dinosaurios oscuros (Chilesaurus verde oliva, Stegouros café); oscuro: para los claros o anaranjados. */
const CARDS: { dino: string; world: string; len: number; yaw?: number; sub: string; fit?: number; claro?: boolean }[] = [
  { dino: "chilesaurus", world: "aysen", len: 2.2, sub: "Jurásico", fit: 0.74, claro: true },
  { dino: "atacamatitan", world: "atacamatitan", len: 2.6, yaw: -1.39 - PERFIL, sub: "Cretácico", fit: 0.6 },
  { dino: "arackar", world: "arackar", len: 2.4, sub: "Cretácico", fit: 0.74 },
  { dino: "gonkoken", world: "patagonia", len: 2.3, sub: "Cretácico", fit: 0.74 },
  { dino: "stegouros", world: "stegouros", len: 1.25, sub: "Cretácico", fit: 0.64, claro: true }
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

  /* Fondo oscuro tras cada dinosaurio: el paisaje de la portada es naranja y borroso, y los dinosaurios café, arena o naranja se perdían en él.
     Cada casilla lleva un plano translúcido azul-petróleo (con un óvalo de luz al pie) justo detrás del modelo: contraste de valor y de matiz. */
  const backdrops: Mesh[] = [];
  for (let i = 0; i < CARDS.length; i++) {
    const tx = new DynamicTexture(`hub-bd-tx-${i}`, { width: 128, height: 256 }, scene, true);
    const g = tx.getContext() as CanvasRenderingContext2D;
    const rg = g.createRadialGradient(64, 190, 6, 64, 170, 190);
    if (CARDS[i].claro) {
      rg.addColorStop(0, "rgba(196,214,220,0.93)");
      rg.addColorStop(0.55, "rgba(150,172,182,0.90)");
      rg.addColorStop(1, "rgba(96,118,130,0.84)");
    } else {
      rg.addColorStop(0, "rgba(46,62,66,0.92)");
      rg.addColorStop(0.55, "rgba(22,32,38,0.88)");
      rg.addColorStop(1, "rgba(12,18,24,0.80)");
    }
    g.fillStyle = rg;
    g.fillRect(0, 0, 128, 256);
    tx.update(true);
    tx.hasAlpha = true;
    const bd = MeshBuilder.CreatePlane(`hub-bd-${i}`, { width: 1, height: 1 }, scene) as Mesh;
    bd.isPickable = false;
    const mat = new StandardMaterial(`hub-bd-mat-${i}`, scene);
    mat.disableLighting = true;
    mat.fogEnabled = false;
    mat.backFaceCulling = false;
    mat.emissiveTexture = tx;
    mat.opacityTexture = tx;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    bd.material = mat;
    bd.setEnabled(false);
    backdrops.push(bd);
  }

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
    status.hidden = false; status.textContent = "Compilación instalada: " + compilacionInstalada();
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
    if (st.stereo) {
      for (const bd of backdrops) bd.setEnabled(false);   // fondos de las casillas HTML: en el visor tapaban las fichas
      /* el menú del visor (hubVr.ts) usa los giros originales de cada ficha */
      for (let i = 0; i < CARDS.length; i++) showcases[i]?.setYaw((CARDS[i].yaw ?? 0.55) + (i === 1 ? PERFIL : 0));
      return;
    }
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
      const ext = sc.extent;
      /* El dinosaurio solo se ve si su ventana cabe entera en la lista y ya se midió su envolvente. */
      const visible = !!ext && r.width > 4 && r.height > 4 && r.left >= area.left - 2 && r.right <= area.right + 2 && r.top >= area.top - 2 && r.bottom <= area.bottom + 2;
      sc.root.setEnabled(visible);
      const bd = backdrops[i];
      bd.setEnabled(visible);
      if (!visible || !ext) continue;
      const unit = (2 * halfH) / H;
      /* Encuadre por medida real: se resuelve con la perspectiva incluida (la cabeza o la cola más cercanas se ven más grandes y desplazadas
         hacia afuera en las casillas de los costados). Ocupa hasta el 98 % del ancho y el 80 % del alto (la caja es conservadora: lo visible queda más chico) de la ventana, centrado, con los pies al 90 %. */
      const rx = (r.left + r.width / 2) * sx, rb = (r.top + r.height * 0.9) * sy, tw = r.width * sx * 0.98, th = r.height * sy * 0.8;
      const Z0 = PZ + DOFF, tx = halfW / dd, ty = halfH / dd;
      let k = sc.root.scaling.x || 1, X0 = (rx / W - 0.5) * 2 * halfW, Y0 = PY + (0.5 - rb / H) * 2 * halfH;
      /* Cada ficha se ve desde un ángulo distinto (las de los costados, muy de lado; la del centro, de frente): se compensa para que todos
         los dinosaurios se vean de perfil (apenas de tres cuartos), que es como mejor se leen dentro de su casilla. */
      const yawEff = (CARDS[i].yaw ?? 0.55) + PERFIL - Math.atan2(X0, dd);
      sc.setYaw(yawEff);
      const cy = Math.cos(yawEff), sy_ = Math.sin(yawEff);
      for (let it = 0; it < 6; it++) {
        let l = Infinity, rr = -Infinity, tp = Infinity, bt = -Infinity;
        for (const u0 of [ext.x0, ext.x1]) for (const v of [0, ext.y1]) for (const w0 of [ext.z0, ext.z1]) {
          const u = u0 * cy + w0 * sy_, w = -u0 * sy_ + w0 * cy;   // giro de la vitrina (rotación sobre el eje vertical)
          const d = Math.max(0.3, -(Z0 + k * w));
          const px = (0.5 + (X0 + k * u) / (d * tx) * 0.5) * W, py = (0.5 - (Y0 + k * v - PY) / (d * ty) * 0.5) * H;
          l = Math.min(l, px); rr = Math.max(rr, px); tp = Math.min(tp, py); bt = Math.max(bt, py);
        }
        k *= Math.min(1.3, Math.max(0.7, Math.min(tw / Math.max(1, rr - l), th / Math.max(1, bt - tp))));
        X0 += (rx - (l + rr) / 2) * unit;
        Y0 += (bt - rb) * unit;
      }
      sc.root.scaling.setAll(k);
      sc.root.position.set(X0, Y0, Z0);
      /* Plano de fondo de la casilla: un poco más lejos que el dinosaurio, escalado para cubrir exactamente su ventana. */
      const zb = PZ + DOFF - 0.4, kb = (-zb) / dd;
      bd.position.set(((((r.left + r.width / 2) * sx) / W - 0.5) * 2) * halfW * kb, PY + (0.5 - ((r.top + r.height / 2) * sy) / H) * 2 * halfH * kb, zb);
      bd.scaling.set(r.width * sx * unit * kb, r.height * sy * unit * kb, 1);
    }
  });
}

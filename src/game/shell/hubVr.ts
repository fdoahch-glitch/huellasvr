import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, Texture, TransformNode, Vector3, type AbstractMesh } from "@babylonjs/core";
import type { GameContext, Hotspot } from "../context";
import type { ShowcaseHandle } from "../dinos";
import { forward3, getState } from "../controls/state";
import { iniciarPruebaVisor, pruebaVisor } from "./visorPerf";

/* Menú de inicio en modo visor (pantalla partida): el mismo cuaderno de campo, pero colgado en el mundo.
   Las fichas forman un arco delante de la persona; se eligen con la mirada fija (anillo que se llena) o con el mando.
   El menú HTML (hubHtml.ts) se oculta mientras dura el visor y vuelve al salir. */

export interface VrCard { title: string; sci: string; meta: string; world: string; len: number; fit: number }

interface Deps {
  bg: Mesh;
  bgAspect: number;
  cards: VrCard[];
  showcases: () => (ShowcaseHandle | null)[];
  logoUrl: string;
  go: (world: string) => void;
  openQuality: () => void;
  qualityName: () => string;
  realOn: () => boolean;
  toggleReal: () => void;
}

const R = 3.2;            // distancia al arco de fichas (m)
const CW = 0.88, CH = 1.34; // ficha (m)
const STEP = 0.288;       // separación angular entre fichas (rad)
const PLATE = 0.31;       // parte baja de la ficha que ocupa la etiqueta de papel

// Paleta de piedra y hueso (igual que piedra.css)
const HUESO = "#efe4c8", HUESO2 = "#d9cba6", FILO = "#1b1712", AMBAR = "#e0a93c", ROJO = "#e0763f";

/** Grano de roca: se genera una sola vez por tamaño (ruido determinista) y se reutiliza al repintar. */
const granos = new Map<string, HTMLCanvasElement>();
function grano(W: number, H: number, claro: number): HTMLCanvasElement {
  const key = `${W}x${H}:${claro}`;
  let c = granos.get(key);
  if (c) return c;
  c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const base = g.createLinearGradient(0, 0, W * 0.3, H);
  base.addColorStop(0, `rgb(${98 + claro},${90 + claro},${80 + claro})`); base.addColorStop(1, `rgb(${50 + claro},${45 + claro},${39 + claro})`);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  let seed = 12345;
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < (W * H) / 90; i++) {
    const x = rnd() * W, y = rnd() * H, r = 0.8 + rnd() * 2.2, v = rnd();
    g.fillStyle = v < 0.5 ? `rgba(10,8,5,${0.08 + rnd() * 0.16})` : `rgba(230,215,180,${0.05 + rnd() * 0.1})`;
    g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
  }
  g.strokeStyle = "rgba(230,215,180,.07)"; g.lineWidth = 2;
  for (let i = 0; i < 9; i++) { const y0 = rnd() * H; g.beginPath(); g.moveTo(0, y0); g.bezierCurveTo(W * 0.3, y0 + rnd() * 60 - 30, W * 0.6, y0 + rnd() * 60 - 30, W, y0 + rnd() * 80 - 40); g.stroke(); }
  granos.set(key, c);
  return c;
}

function ajustar(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight: string, style = ""): void {
  let s = size;
  g.font = `${style} ${weight} ${s}px Georgia, serif`;
  while (g.measureText(text).width > maxW && s > 10) { s -= 2; g.font = `${style} ${weight} ${s}px Georgia, serif`; }
}

function dibujarFicha(tex: DynamicTexture, c: VrCard, n: number, hover: boolean): void {
  const g = tex.getContext() as CanvasRenderingContext2D;
  const W = tex.getSize().width, H = tex.getSize().height;
  g.clearRect(0, 0, W, H);
  const r = 28, pad = 6;
  g.save();
  g.beginPath(); g.roundRect(pad, pad, W - pad * 2, H - pad * 2, r); g.clip();
  // ventana del espécimen: velo cálido, cuadrícula y esquinas
  const wy1 = H * (1 - PLATE);
  const grd = g.createLinearGradient(0, 0, 0, wy1);
  grd.addColorStop(0, hover ? "rgba(224,169,60,.32)" : "rgba(40,26,14,.40)"); grd.addColorStop(1, hover ? "rgba(224,169,60,.20)" : "rgba(40,26,14,.28)");
  g.drawImage(grano(W, H, 0), 0, 0);
  g.fillStyle = grd; g.fillRect(0, 0, W, wy1);
  g.strokeStyle = "rgba(239,228,200,.2)"; g.lineWidth = 2;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (wy1 * i) / 4); g.lineTo(W, (wy1 * i) / 4); g.moveTo((W * i) / 4, 0); g.lineTo((W * i) / 4, wy1); g.stroke(); }
  g.strokeStyle = "rgba(239,228,200,.75)"; g.lineWidth = 5;
  for (const [x, y, dx] of [[26, 26, 1], [W - 26, 26, -1]] as const) { g.beginPath(); g.moveTo(x, y + 26); g.lineTo(x, y); g.lineTo(x + 26 * dx, y); g.stroke(); }
  g.fillStyle = "rgba(239,228,200,.9)"; g.font = "bold 22px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(`N.º ${String(n).padStart(2, "0")}`, W / 2, 34);
  // lápida de roca con el nombre tallado
  g.drawImage(grano(W, H, -14), 0, wy1, W, H - wy1, 0, wy1, W, H - wy1);
  g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(0, wy1, W, 6);
  g.fillStyle = "rgba(179,167,143,.4)"; g.fillRect(0, wy1 + 6, W, 2);
  const tallar = (txt: string, y: number, color: string): void => { g.fillStyle = "rgba(0,0,0,.75)"; g.fillText(txt, W / 2, y - 2); g.fillStyle = "rgba(255,255,255,.18)"; g.fillText(txt, W / 2, y + 2); g.fillStyle = color; g.fillText(txt, W / 2, y); };
  ajustar(g, c.title.toUpperCase(), W - 40, 66, "bold");
  tallar(c.title.toUpperCase(), wy1 + (H - wy1) * 0.24, HUESO);
  ajustar(g, c.sci, W - 40, 42, "normal", "italic");
  tallar(c.sci, wy1 + (H - wy1) * 0.5, HUESO2);
  ajustar(g, c.meta, W - 40, 40, "bold");
  tallar(c.meta, wy1 + (H - wy1) * 0.73, "#f0c27a");
  ajustar(g, "MIRA PARA ENTRAR", W - 48, 28, "bold");
  tallar("MIRA PARA ENTRAR", wy1 + (H - wy1) * 0.93, ROJO);
  g.restore();
  g.lineWidth = hover ? 12 : 8; g.strokeStyle = hover ? AMBAR : FILO;
  g.beginPath(); g.roundRect(pad, pad, W - pad * 2, H - pad * 2, r); g.stroke();
  tex.update();
}

function dibujarBoton(tex: DynamicTexture, label: string, hover: boolean, on = false): void {
  const g = tex.getContext() as CanvasRenderingContext2D;
  const W = tex.getSize().width, H = tex.getSize().height;
  g.clearRect(0, 0, W, H);
  g.save();
  g.beginPath(); g.roundRect(8, 8, W - 16, H - 16, 36); g.clip();
  if (hover || on) { g.fillStyle = hover ? "#e8b84c" : "#d9a840"; g.fillRect(0, 0, W, H); g.globalAlpha = 0.35; g.drawImage(grano(W, H, 40), 0, 0); g.globalAlpha = 1; }
  else g.drawImage(grano(W, H, 0), 0, 0);
  g.restore();
  g.strokeStyle = hover ? AMBAR : FILO; g.lineWidth = hover ? 10 : 8;
  g.beginPath(); g.roundRect(8, 8, W - 16, H - 16, 36); g.stroke();
  g.strokeStyle = "rgba(179,167,143,.45)"; g.lineWidth = 3;
  g.beginPath(); g.roundRect(15, 15, W - 30, H - 30, 30); g.stroke();
  g.textAlign = "center"; g.textBaseline = "middle";
  ajustar(g, label, W - 60, Math.round(H * 0.42), "bold");
  const claro = hover || on;
  g.fillStyle = claro ? "rgba(255,240,200,.45)" : "rgba(0,0,0,.75)"; g.fillText(label, W / 2, H / 2 + (claro ? 5 : 1));
  g.fillStyle = claro ? "#241406" : HUESO; g.fillText(label, W / 2, H / 2 + 3);
  tex.update();
}

function material(scene: GameContext["scene"], name: string, tex: Texture): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true; m.fogEnabled = false; m.backFaceCulling = false;
  m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.emissiveColor = Color3.Black();
  m.emissiveTexture = tex; m.opacityTexture = tex;
  return m;
}

export function setupHubVr(ctx: GameContext, d: Deps): void {
  const st = getState(ctx);
  const scene = ctx.scene;
  let quitarPrueba: (() => void) | null = null;
  let built = false;
  let active = false;
  let settle = 0;
  let arm = 0;
  const root = new TransformNode("hubVrRoot", scene);
  root.setEnabled(false);
  const hot: Hotspot[] = [];
  const paints: (() => void)[] = [];
  const disposables: { dispose(): void }[] = [];
  const nodes: { at: number; y: number; z: number; node: AbstractMesh | TransformNode; kind: "card" | "btn"; i: number }[] = [];

  const build = (): void => {
    built = true;
    const place = (node: AbstractMesh | TransformNode, ang: number, y: number, dist: number): void => {
      node.parent = root;
      node.position.set(Math.sin(ang) * dist, y, -Math.cos(ang) * dist);
      node.rotation.y = -ang;
    };
    // cúpula de fondo: el paisaje (repetido en espejo) cubre toda la esfera, así no se ve nada negro mire donde mire
    const src = (d.bg.material as StandardMaterial | null)?.emissiveTexture as Texture | null | undefined;
    const dome = MeshBuilder.CreateSphere("hubVrDome", { diameter: 60, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene);
    const dmat = new StandardMaterial("hubVrDomeMat", scene);
    dmat.disableLighting = true; dmat.fogEnabled = false; dmat.backFaceCulling = false;
    dmat.diffuseColor = Color3.Black(); dmat.specularColor = Color3.Black(); dmat.emissiveColor = new Color3(0.55, 0.55, 0.55);
    if (src) {
      const dt = src.clone() as Texture;
      dt.wrapU = Texture.MIRROR_ADDRESSMODE; dt.wrapV = Texture.MIRROR_ADDRESSMODE;
      dt.uScale = 2; dt.vScale = 1;
      dmat.emissiveTexture = dt; disposables.push(dt);
    }
    dome.material = dmat; dome.isPickable = false; dome.infiniteDistance = false; dome.renderingGroupId = 0;
    dome.parent = root; dome.position.set(0, 0, 0);
    disposables.push(dome, dmat);
    // logo
    const logoTex = new Texture(d.logoUrl, scene, false, true);
    logoTex.hasAlpha = true;
    const logo = MeshBuilder.CreatePlane("hubVrLogo", { width: 2.6, height: 1.04 }, scene);
    logo.material = material(scene, "hubVrLogoMat", logoTex); logo.isPickable = false;
    place(logo, 0, 1.35, R); disposables.push(logo, logoTex);
    // fichas
    d.cards.forEach((c, i) => {
      const tex = new DynamicTexture(`hubVrTex${i}`, { width: 512, height: 784 }, scene, true);
      tex.hasAlpha = true;
      const plane = MeshBuilder.CreatePlane(`hubVrCard${i}`, { width: CW, height: CH }, scene);
      plane.material = material(scene, `hubVrMat${i}`, tex);
      let hover = false;
      const paint = (): void => dibujarFicha(tex, c, i + 1, hover);
      paint();
      const ang = (i - (d.cards.length - 1) / 2) * STEP;
      place(plane, ang, 0, R);
      nodes.push({ at: ang, y: 0, z: R, node: plane, kind: "card", i });
      let last = 0;
      hot.push({
        mesh: plane, secs: 3,
        go: () => { const now = performance.now(); if (now - last < 900) return; last = now; d.go(c.world); },
        on: (v) => { if (v !== hover) { hover = v; paint(); d.showcases()[i]?.setExcited(v); } }
      });
      disposables.push(plane, tex);
    });
    // botones del pie
    const btn = (name: string, label: () => string, ang: number, run: () => void, on?: () => boolean, y = -1.05): void => {
      const tex = new DynamicTexture(`hubVrBtnTex${name}`, { width: 512, height: 150 }, scene, true);
      tex.hasAlpha = true;
      const plane = MeshBuilder.CreatePlane(`hubVrBtn${name}`, { width: 1.0, height: 0.3 }, scene);
      plane.material = material(scene, `hubVrBtnMat${name}`, tex);
      let hover = false;
      const paint = (): void => dibujarBoton(tex, label(), hover, on?.());
      paint(); paints.push(paint);
      place(plane, ang, y, R);
      hot.push({ mesh: plane, secs: 3, go: () => { run(); paint(); }, on: (v) => { if (v !== hover) { hover = v; paint(); } } });
      disposables.push(plane, tex);
    };
    btn("q", () => `⛏ Calidad: ${d.qualityName()}`, -0.17, () => d.openQuality());
    btn("r", () => `🦖 Tamaño real: ${d.realOn() ? "SÍ" : "NO"}`, 0.17, () => d.toggleReal(), () => d.realOn());
    // segunda fila, más abajo: salir del visor y prueba de rendimiento (sin esto, quien activa el visor no podía volver a la vista normal)
    btn("n", () => "↩ Volver a normal", -0.17, () => st.exit(), undefined, -1.42);
    btn("p", () => (pruebaVisor.etiqueta() || "📊 Probar rendimiento"), 0.17, () => { void iniciarPruebaVisor(ctx); }, () => pruebaVisor.activa(), -1.42);
    quitarPrueba = pruebaVisor.suscribir(() => { for (const p of paints) p(); });
  };

  const setActive = (v: boolean): void => {
    if (v === active) return;
    active = v;
    document.body.classList.toggle("hubvr", v);
    if (v) {
      if (!built) build();
      root.setEnabled(true);
      d.bg.parent = root;
      for (const sc of d.showcases()) if (sc) sc.root.parent = root;
      // la mirada fija solo elige fichas pasados unos segundos: así no se entra a un mundo por error al ponerse el visor
      arm = window.setTimeout(() => { if (active) for (const h of hot) if (!ctx.hotspots.includes(h)) ctx.hotspots.push(h); }, 3000);
      for (const p of paints) p();
      settle = 0;
    } else {
      window.clearTimeout(arm);
      for (const h of hot) { const k = ctx.hotspots.indexOf(h); if (k >= 0) ctx.hotspots.splice(k, 1); h.on(false); }
      d.bg.parent = null;
      for (const sc of d.showcases()) if (sc) { sc.root.parent = null; sc.root.rotation.y = 0; }
      root.setEnabled(false);
    }
  };
  ctx.events.addEventListener("enter-vr", () => setActive(true));
  ctx.events.addEventListener("exit-vr", () => setActive(false));

  const f = new Vector3();
  ctx.onFrame(() => {
    if (st.stereo !== active) setActive(st.stereo);
    if (!active) return;
    // durante el primer segundo el arco se orienta hacia donde mira la persona (el giroscopio tarda en asentarse)
    if (settle < 70) {
      settle++;
      forward3(ctx, f);
      if (Math.hypot(f.x, f.z) > 0.2) root.rotation.y = Math.atan2(-f.x, -f.z);
      root.position.copyFrom(ctx.rig.position).addInPlace(ctx.camera.position);
      root.position.y = ctx.rig.position.y + ctx.camera.position.y;
    }
    // fondo y dinosaurios, en el espacio del arco
    const bgW = 40, bgH = bgW / d.bgAspect;
    d.bg.scaling.set(bgW, bgH, 1);
    d.bg.position.set(0, 0.4, -7.5);
    d.bg.rotation.y = 0;
    const shows = d.showcases();
    for (const n of nodes) {
      if (n.kind !== "card") continue;
      const sc = shows[n.i];
      if (!sc) continue;
      const c = d.cards[n.i];
      sc.root.setEnabled(true);
      const dist = R - 0.14;
      sc.root.position.set(Math.sin(n.at) * dist, -0.136 * CH, -Math.cos(n.at) * dist);
      sc.root.rotation.y = -n.at;
      sc.root.scaling.setAll((CW * c.fit * 1.2) / c.len);
    }
  });

  ctx.onDispose(() => {
    quitarPrueba?.();
    document.body.classList.remove("hubvr");
    for (const x of disposables) { try { x.dispose(); } catch { /* ya liberado */ } }
    root.dispose();
  });
}

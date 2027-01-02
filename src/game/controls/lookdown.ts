import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { GameContext, Hotspot, TimeOfDay } from "../context";
import { setTimeOfDay, toggleRain } from "../atmosphere";
import { eyePos, forward3, getState } from "./state";
import { iniciarPruebaVisor, pruebaVisor } from "../shell/visorPerf";
import { cambiarSeparacion, nombreCurva, separacion, siguienteCurva } from "./optica";
import { hyp } from "../world/hyp";

/** Mirar hacia abajo muestra «Volver al inicio», la hora del día (amanecer, día, atardecer, noche) y lluvia sí/no.
 *  Pantalla normal: panel HTML abajo. Modo visor (pantalla partida): panel 3D a los pies, activado con mirada fija. */

const SHOW_Y = -0.72;   // componente vertical de la mirada (≈ 46° bajo el horizonte)
const HIDE_Y = -0.5;

interface BtnDef { id: string; label: string; w: number; row: number; col: number; cols: number; secs: number; run: () => void; active?: () => boolean; vrOnly?: boolean }

export async function setupLookDown(ctx: GameContext): Promise<void> {
  if (ctx.world.hub) return;
  const st = getState(ctx);
  const goHome = (): void => { ctx.events.dispatchEvent(new CustomEvent("go-home")); };
  const tods: [TimeOfDay, string][] = [["amanecer", "🌄 Alba"], ["dia", "☀ Día"], ["atardecer", "🌅 Tarde"], ["noche", "🌙 Noche"]];
  const defs: BtnDef[] = [
    { id: "home", label: "⌂ Volver al inicio", w: 1, row: 0, col: 0, cols: 1, secs: 2.2, run: goHome },
    ...tods.map(([m, label], i): BtnDef => ({
      id: m, label, w: 1, row: 1, col: i, cols: 4, secs: 1.6, run: () => setTimeOfDay(ctx, m), active: () => ctx.env.mode === m
    })),
    { id: "rain", label: "", w: 1, row: 2, col: 0, cols: 1, secs: 1.6, run: () => { toggleRain(ctx); }, active: () => ctx.env.rainOn },
    // solo en el visor (en pantalla normal ya están el botón del visor y el de rendimiento del HUD)
    { id: "normal", label: "↩ Volver a normal", w: 1, row: 3, col: 0, cols: 2, secs: 2.2, run: () => st.exit(), vrOnly: true },
    { id: "perf", label: "📊 Probar rendimiento", w: 1, row: 3, col: 1, cols: 2, secs: 2.2, run: () => { void iniciarPruebaVisor(ctx); }, active: () => pruebaVisor.activa(), vrOnly: true },
    // ajuste de las lentes del casco: cada casco para celular las trae a distinta distancia
    { id: "lenMenos", label: "➖ Juntar", w: 1, row: 4, col: 0, cols: 4, secs: 1.1, run: () => cambiarSeparacion(-1), vrOnly: true },
    { id: "lenMm", label: "", w: 1, row: 4, col: 1, cols: 4, secs: 1.6, run: () => cambiarSeparacion(63 - separacion()), vrOnly: true },
    { id: "lenMas", label: "➕ Separar", w: 1, row: 4, col: 2, cols: 4, secs: 1.1, run: () => cambiarSeparacion(1), vrOnly: true },
    { id: "lenCurva", label: "", w: 1, row: 4, col: 3, cols: 4, secs: 1.6, run: siguienteCurva, vrOnly: true }
  ];
  const labelOf = (d: BtnDef): string => (d.id === "lenMm" ? `Lentes ${separacion()} mm` : d.id === "lenCurva" ? `Curva ${nombreCurva()}` : d.id === "perf" ? (pruebaVisor.etiqueta() || d.label) : d.id === "rain" ? (ctx.env.rainOn ? "🌧 Con lluvia" : "☁ Sin lluvia") : d.label);

  /* ---------- Panel HTML (pantalla normal) ---------- */
  const el = document.createElement("div");
  el.id = "lookDown";
  el.className = "hidden";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", "Opciones del mundo");
  const rows: HTMLElement[] = [0, 1, 2].map((r) => { const d = document.createElement("div"); d.className = "ldrow r" + r; el.appendChild(d); return d; });
  const domBtns = new Map<BtnDef, HTMLButtonElement>();
  for (const d of defs) {
    if (d.vrOnly) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = d.id;
    b.addEventListener("click", () => { d.run(); paintDom(); });
    rows[d.row].appendChild(b);
    domBtns.set(d, b);
  }
  document.body.appendChild(el);
  function paintDom(): void {
    for (const [d, b] of domBtns) { b.textContent = labelOf(d); b.classList.toggle("on", !!d.active?.()); }
  }
  paintDom();

  /* ---------- Panel 3D (modo visor) ---------- */
  const root = new TransformNode("lookDownRoot", ctx.scene);
  root.setEnabled(false);
  root.scaling.x = -1;   // el plano se ve por su cara trasera desde este lado: se espeja para que el texto salga derecho
  const PW = 0.28, PH = 0.12, GAP = 0.02;
  interface Btn3 { d: BtnDef; mesh: Mesh; tex: DynamicTexture; hover: boolean }
  const btns3: Btn3[] = [];
  const paint3 = (b: Btn3): void => {
    const g = b.tex.getContext() as CanvasRenderingContext2D;
    const W = b.tex.getSize().width, H = b.tex.getSize().height;
    g.clearRect(0, 0, W, H);
    const on = !!b.d.active?.();
    g.fillStyle = b.hover ? "#e2b457" : on ? "#b9812c" : "#2a1c12";
    g.strokeStyle = "#efe4cc";
    g.lineWidth = 8;
    g.beginPath(); g.roundRect(8, 8, W - 16, H - 16, 28); g.fill(); g.stroke();
    g.fillStyle = b.hover ? "#2a1608" : "#efe4cc";
    g.font = `bold ${Math.round(H * 0.4)}px Georgia, serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(labelOf(b.d), W / 2, H / 2 + 4, W - 40);
    b.tex.update();
  };
  const hotspots: Hotspot[] = [];
  for (const d of defs) {
    const wUnits = d.cols === 1 ? 4 : d.cols === 2 ? 2 : 1;
    const width = PW * wUnits + GAP * (wUnits - 1);
    const mesh = MeshBuilder.CreatePlane("ld-" + d.id, { width, height: PH }, ctx.scene);
    mesh.parent = root;
    const x = d.cols === 1 ? 0 : (d.col - (d.cols - 1) / 2) * (width + GAP);
    mesh.position.set(x, (1 - d.row) * (PH + GAP), 0);
    mesh.renderingGroupId = 1;
    const tex = new DynamicTexture("ld-tex-" + d.id, { width: 256 * wUnits, height: 128 }, ctx.scene, true);
    tex.hasAlpha = true;
    const mat = new StandardMaterial("ld-mat-" + d.id, ctx.scene);
    mat.disableLighting = true; mat.fogEnabled = false; mat.backFaceCulling = false;
    // el emisivo se SUMA a la textura: con blanco todo el botón salía blanco
    mat.emissiveColor = Color3.Black(); mat.diffuseColor = Color3.Black(); mat.specularColor = Color3.Black();
    mat.emissiveTexture = tex; mat.opacityTexture = tex;
    mesh.material = mat;
    mesh.isPickable = false;
    const b: Btn3 = { d, mesh, tex, hover: false };
    btns3.push(b);
    paint3(b);
    const h: Hotspot = {
      mesh, secs: d.secs,
      go: () => { d.run(); for (const o of btns3) paint3(o); },
      on: (v) => { if (b.hover !== v) { b.hover = v; paint3(b); } }
    };
    hotspots.push(h);
  }
  let hotOn = false;
  const setHot = (v: boolean): void => {
    if (v === hotOn) return;
    hotOn = v;
    if (v) ctx.hotspots.push(...hotspots);
    else for (const h of hotspots) { const i = ctx.hotspots.indexOf(h); if (i >= 0) ctx.hotspots.splice(i, 1); h.on(false); }
  };

  /* ---------- Lógica de mostrar / ocultar ---------- */
  const o = new Vector3(), f = new Vector3(), at = new Vector3();
  let shown = false, lastFx = 0, lastFz = -1;
  ctx.onFrame(() => {
    eyePos(ctx, o);
    forward3(ctx, f);
    if (!shown && hyp(f.x, f.z) > 0.15) { lastFx = f.x; lastFz = f.z; }
    const down = shown ? f.y < HIDE_Y : f.y < SHOW_Y;
    if (down !== shown) {
      shown = down;
      if (shown) {
        paintDom();
        for (const b of btns3) paint3(b);
        // ancla el panel 3D en el suelo delante de la mirada, de cara al jugador
        // mirando casi vertical la parte horizontal es ~0: se usa la última dirección válida
        if (hyp(f.x, f.z) > 0.15) { lastFx = f.x; lastFz = f.z; }
        const fx = lastFx, fz = lastFz, l = hyp(fx, fz) || 1;
        at.set(o.x + (fx / l) * 0.6, o.y - 0.8, o.z + (fz / l) * 0.6);
        root.position.copyFrom(at);
        // panel tumbado en el suelo y inclinado hacia el jugador: el texto se lee derecho mirando hacia abajo
        root.rotation.set(Math.atan2(0.8, 0.6), Math.atan2(fx, fz), 0);
      }
    }
    const stereo = st.stereo;
    el.classList.toggle("hidden", !(shown && !stereo));
    root.setEnabled(shown && stereo);
    setHot(shown && stereo);
  });
  const quitarPrueba = pruebaVisor.suscribir(() => { for (const b of btns3) paint3(b); });
  const onTod = (): void => { paintDom(); for (const b of btns3) paint3(b); };
  ctx.events.addEventListener("tod", onTod);

  ctx.onDispose(() => {
    ctx.events.removeEventListener("tod", onTod);
    quitarPrueba();
    setHot(false);
    el.remove();
    for (const b of btns3) { b.mesh.material?.dispose(); b.tex.dispose(); b.mesh.dispose(); }
    root.dispose();
  });
}

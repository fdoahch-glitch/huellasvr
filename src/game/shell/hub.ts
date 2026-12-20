import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Texture,
  Vector3,
  type AbstractMesh
} from "@babylonjs/core";
import type { GameContext } from "../context";
import { setupShowcase } from "../dinos";

/** Casillas sobre img/home.jpg (fracciones x0,x1,y0,y1). */
const PW = (6.1 * 1672) / 941;
const PH = 6.1;
const PZ = -3.6;
const PY = 1.4;
const DOFF = 1.0;
const KK = (-PZ - DOFF) / -PZ;
const CARD: [number, number][] = [[0.031, 0.211], [0.221, 0.403], [0.412, 0.591], [0.602, 0.779], [0.789, 0.969]];
const DINO_CARDS: { dino: string; world: string; len: number; yaw?: number }[] = [
  { dino: "chilesaurus", world: "aysen", len: 2.2 },
  { dino: "atacamatitan", world: "atacamatitan", len: 2.6, yaw: -1.02 },
  { dino: "arackar", world: "arackar", len: 2.4 },
  { dino: "gonkoken", world: "patagonia", len: 2.3 },
  { dino: "stegouros", world: "stegouros", len: 1.25 }
];

interface Spot {
  box: [number, number, number, number];
  hit: Mesh;
  hl: Mesh;
  floor: number;
  showcase?: Awaited<ReturnType<typeof setupShowcase>>;
  go: () => void;
  hover: boolean;
  gaze: boolean;
  shown: boolean;
}

export async function setupHub(
  ctx: GameContext,
  opts: { goWorld: (key: string | null) => void; onProgress: (percent: number, text: string) => void }
): Promise<void> {
  const { scene } = ctx;
  if (!(window as unknown as { __stereo?: boolean }).__stereo) {
    const { setupHubHtml } = await import("./hubHtml");
    await setupHubHtml(ctx, { ...opts, openQuality: () => openQuality(ctx) });
    return;
  }
  scene.clearColor.set(0.06, 0.165, 0.125, 1);
  scene.fogMode = 0;

  const poster = MeshBuilder.CreatePlane("poster", { width: 1, height: 1 }, scene);
  poster.isPickable = false;
  poster.renderingGroupId = 0;
  const posterMat = new StandardMaterial("poster-mat", scene);
  posterMat.emissiveColor = Color3.FromHexString("#1b3d2f");
  posterMat.specularColor = Color3.Black();
  posterMat.ambientColor = Color3.White();
  scene.ambientColor = Color3.White();
  poster.material = posterMat;
  const posterTex = new Texture(ctx.asset("img/home.jpg"), scene, false, true, Texture.TRILINEAR_SAMPLINGMODE, () => {
    posterTex.anisotropicFilteringLevel = 8;
    posterMat.diffuseTexture = posterTex;
    posterMat.emissiveColor = Color3.Black();
  });
  posterMat.fogEnabled = false;
  posterMat.backFaceCulling = false;

  const glow = new DynamicTexture("hub-glow", { width: 256, height: 256 }, scene, true);
  {
    const g = glow.getContext() as CanvasRenderingContext2D;
    const r = 36;
    g.beginPath();
    g.roundRect(10, 10, 236, 236, r);
    g.lineWidth = 14;
    g.strokeStyle = "#ffffff";
    g.shadowColor = "#ffd45a";
    g.shadowBlur = 22;
    g.stroke();
    g.stroke();
    glow.hasAlpha = true;
    glow.update();
  }

  const spots: Spot[] = [];
  let lastGo = 0;
  const makeSpot = async (
    box: Spot["box"], go: () => void, secs: number,
    dino?: { id: string; len: number; yaw?: number }, floor = 0.69
  ): Promise<void> => {
    const [x0, x1] = box;
    const hit = MeshBuilder.CreatePlane("hub-hit", { width: 1, height: 1 }, scene);
    const hitMat = new StandardMaterial("hub-hit-mat", scene);
    hitMat.alpha = 0;
    hit.material = hitMat;
    const hl = MeshBuilder.CreatePlane("hub-hl", { width: 1, height: 1 }, scene);
    const hlMat = new StandardMaterial("hub-hl-mat", scene);
    hlMat.disableLighting = true;
    hlMat.emissiveTexture = glow;
    hlMat.opacityTexture = glow;
    hlMat.fogEnabled = false;
    hl.material = hlMat;
    hl.isPickable = false;
    hl.setEnabled(false);
    const spot: Spot = {
      box, hit, hl, floor, hover: false, gaze: false, shown: false,
      go: () => {
        const now = performance.now();
        if (now - lastGo < 900) return;
        lastGo = now;
        go();
      }
    };
    if (dino) {
      spot.showcase = await setupShowcase(ctx, dino.id, {
        len: dino.len, yaw: dino.yaw ?? 0.55, fitW: (x1 - x0) * PW * KK * 0.8, fitH: 0.165 * PH * KK
      });
    }
    ctx.hotspots.push({
      mesh: hit as AbstractMesh, secs, go: spot.go,
      on: (v) => { spot.gaze = v; paint(spot); }
    });
    spots.push(spot);
  };

  const paint = (s: Spot): void => {
    const v = s.hover || s.gaze;
    if (v === s.shown) return;
    s.shown = v;
    s.hl.setEnabled(v);
    s.showcase?.setExcited(v);
  };

  await makeSpot([0.030, 0.353, 0.289, 0.452], () => opts.goWorld("aysen"), 2.5);
  for (let i = 0; i < DINO_CARDS.length; i++) {
    const c = DINO_CARDS[i];
    opts.onProgress((i / DINO_CARDS.length) * 100, "Cargando…");
    await makeSpot([CARD[i][0], CARD[i][1], 0.517, 0.806], () => opts.goWorld(c.world), 3, { id: c.dino, len: c.len, yaw: c.yaw });
  }
  await makeSpot([0.289, 0.492, 0.85, 0.965], () => (window as unknown as { huellasVR: { enter(): void } }).huellasVR.enter(), 2.5);
  await makeSpot([0.508, 0.711, 0.85, 0.965], () => openQuality(ctx), 2.5);

  /* Distribución: la imagen llena la pantalla; las casillas y los dinosaurios la siguen. */
  let lastAspect = 0;
  let lastStereo = false;
  const layout = (): void => {
    const engine = ctx.engine;
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const stereo = (window as unknown as { __stereo?: boolean }).__stereo === true;
    if (Math.abs(aspect - lastAspect) < 0.01 && stereo === lastStereo) return;
    lastAspect = aspect;
    lastStereo = stereo;
    const fovH = 2 * -PZ * Math.tan(ctx.camera.fov / 2);
    const Hm = fovH;
    const Wm = Math.max(PW * 0.85, Math.min(PW * 1.4, fovH * aspect));
    poster.scaling.set(Wm, Hm, 1);
    poster.position.set(0, PY, PZ);
    const ds = Hm / PH;
    for (const s of spots) {
      const [x0, x1, y0, y1] = s.box;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const at = (fx: number, fy: number, off: number, persp: boolean): Vector3 => {
        const k = persp ? KK : 1;
        return new Vector3((fx - 0.5) * Wm * k, PY + (0.5 - fy) * Hm * k, PZ + off);
      };
      s.hit.position.copyFrom(at(cx, cy, 0.06, false));
      s.hit.scaling.set((x1 - x0) * Wm, (y1 - y0) * Hm, 1);
      s.hl.position.copyFrom(at(cx, cy, 0.03, false));
      s.hl.scaling.set((x1 - x0) * Wm + 0.14, (y1 - y0) * Hm + 0.14, 1);
      if (s.showcase) {
        s.showcase.root.position.copyFrom(at(cx, s.floor, DOFF, true));
        s.showcase.root.scaling.setAll(ds);
      }
    }
  };
  ctx.onFrame(layout);

  /* Cursor y toque directo sobre las casillas. */
  const pickSpot = (x: number, y: number): Spot | undefined => {
    const pick = scene.pick(x, y, (m) => spots.some((s) => s.hit === m));
    return pick?.hit ? spots.find((s) => s.hit === pick.pickedMesh) : undefined;
  };
  let down: { x: number; y: number } | null = null;
  const onMove = (e: PointerEvent): void => {
    const rect = ctx.canvas.getBoundingClientRect();
    const s = pickSpot(e.clientX - rect.left, e.clientY - rect.top);
    for (const o of spots) { o.hover = o === s; paint(o); }
  };
  const onDown = (e: PointerEvent): void => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent): void => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) { down = null; return; }
    down = null;
    if ((window as unknown as { __stereo?: boolean }).__stereo) return;
    const rect = ctx.canvas.getBoundingClientRect();
    pickSpot(e.clientX - rect.left, e.clientY - rect.top)?.go();
  };
  ctx.canvas.addEventListener("pointermove", onMove);
  ctx.canvas.addEventListener("pointerdown", onDown, { passive: true });
  ctx.canvas.addEventListener("pointerup", onUp, { passive: true });
  ctx.onDispose(() => {
    ctx.canvas.removeEventListener("pointermove", onMove);
    ctx.canvas.removeEventListener("pointerdown", onDown);
    ctx.canvas.removeEventListener("pointerup", onUp);
    ctx.hotspots.length = 0;
  });
}

function openQuality(ctx: GameContext): void {
  const set = (name: string): void => {
    try { localStorage.setItem("huellasQ", name); } catch { /* sin almacenamiento */ }
    try { sessionStorage.setItem("huellasVisor", (window as unknown as { __stereo?: boolean }).__stereo ? "1" : ""); } catch { /* sin almacenamiento */ }
    // Libera la GPU antes de recargar: en celulares el contexto WebGL viejo tarda en soltarse y el nuevo falla ("WebGL not supported")
    try {
      ctx.engine.stopRenderLoop();
      const gl = ctx.canvas.getContext("webgl2") as WebGL2RenderingContext | null;
      ctx.scene.dispose();
      ctx.engine.dispose();
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch { /* sigue igual */ }
    setTimeout(() => location.reload(), 900);
  };
  const order = ["baja", "media", "alta"];
  if ((window as unknown as { __stereo?: boolean }).__stereo) { set(order[(order.indexOf(ctx.quality.name) + 1) % 3]); return; }
  let modal = document.getElementById("qualModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "qualModal";
    modal.innerHTML = '<div class="qbox"><h3>Calidad gráfica</h3><button data-q="baja">Baja · celulares lentos</button><button data-q="media">Media</button><button data-q="alta">Alta · PC y celulares potentes</button><button class="qc">Cancelar</button></div>';
    document.body.appendChild(modal);
    const m = modal;
    modal.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      const q = target.getAttribute("data-q");
      if (q) set(q);
      else if ((target === m || target.className === "qc") && performance.now() - Number(m.dataset.t ?? 0) > 700) m.classList.remove("on");
    });
  }
  modal.querySelectorAll("button[data-q]").forEach((b) => b.classList.toggle("cur", b.getAttribute("data-q") === ctx.quality.name));
  modal.dataset.t = String(performance.now());
  modal.classList.add("on");
}

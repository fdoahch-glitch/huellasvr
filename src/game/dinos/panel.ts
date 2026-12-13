import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, Texture, type Scene } from "@babylonjs/core";
import { drawCard } from "./info";

export interface PanelOpts {
  title: string;
  body?: string;
  width?: number;
  aspect?: number;
  color?: string;
  /** id de dinosaurio: dibuja la ficha (infografía) en lugar del cartel de piedra. */
  card?: string;
}

export interface Panel {
  mesh: Mesh;
  update(o: Partial<PanelOpts>): void;
  dispose(): void;
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Placa de piedra irregular con vetas, grietas y borde oscuro (carteles y botones 3D) */
export function stonePlate(g: CanvasRenderingContext2D, W: number, H: number, tone: string[], seed: number): void {
  const r = mulberry32(Math.floor(seed) || 7), pts: [number, number][] = [], m = 14, step = 70, J = 7;
  const edge = (x0: number, y0: number, x1: number, y1: number): void => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n + (r() - 0.5) * J, y0 + ((y1 - y0) * i) / n + (r() - 0.5) * J]);
  };
  const c = 46;
  edge(m + c, m, W - m - c, m); edge(W - m - c, m, W - m, m + c); edge(W - m, m + c, W - m, H - m - c); edge(W - m, H - m - c, W - m - c, H - m);
  edge(W - m - c, H - m, m + c, H - m); edge(m + c, H - m, m, H - m - c); edge(m, H - m - c, m, m + c); edge(m, m + c, m + c, m);
  const path = (): void => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); };
  g.save();
  g.shadowColor = "#000a"; g.shadowBlur = 18; g.shadowOffsetY = 8;
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, tone[0]); gr.addColorStop(0.6, tone[1]); gr.addColorStop(1, tone[1]);
  g.fillStyle = gr; path(); g.fill();
  g.restore();
  g.save(); path(); g.clip();
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = r() > 0.5 ? "rgba(255,235,190," + (0.04 + r() * 0.08) + ")" : "rgba(30,15,5," + (0.05 + r() * 0.1) + ")";
    const s = 2 + r() * 7;
    g.fillRect(r() * W, r() * H, s, s * (0.5 + r()));
  }
  for (let k = 0; k < 4; k++) {
    g.strokeStyle = "rgba(30,15,5,.4)"; g.lineWidth = 2 + r() * 2; g.beginPath();
    let x = r() * W, y = r() * H;
    g.moveTo(x, y);
    for (let j = 0; j < 6; j++) { x += (r() - 0.5) * 130; y += (r() - 0.3) * 60; g.lineTo(x, y); }
    g.stroke();
  }
  g.restore();
  g.lineJoin = "round"; g.strokeStyle = tone[2]; g.lineWidth = 12; path(); g.stroke();
  g.strokeStyle = "rgba(235,205,150,.55)"; g.lineWidth = 3; g.save(); g.translate(0, 5); path(); g.stroke(); g.restore();
}

function wrapLines(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  (text || "").split(" ").forEach((w) => {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  });
  if (line) out.push(line);
  return out;
}

const SERIF = 'Georgia, "Palatino Linotype", "Times New Roman", serif';

function drawSign(g: CanvasRenderingContext2D, W: number, H: number, d: PanelOpts): void {
  const tones: Record<string, string[]> = { "#3a1f10": ["#8a4a26", "#5c2c14", "#2a1208"], "#1b3d2f": ["#7d7a45", "#555326", "#262512"] };
  const tone = tones[d.color ?? "#1b5e3b"] || ["#9a7a54", "#6a4b2e", "#2a190b"];
  stonePlate(g, W, H, tone, d.title.length * 7 + H);
  g.fillStyle = "#f3e2b3"; g.textAlign = "center"; g.textBaseline = "top";
  const hasBody = !!d.body, maxW = W - 150;
  const fit = (txt: string, size: number, bold: boolean, avail: number, lhk: number): { sz: number; ls: string[] } => {
    let sz = size, ls: string[] = [];
    for (let i = 0; i < 14; i++) {
      g.font = `${bold ? "bold " : ""}${sz}px ${SERIF}`;
      ls = wrapLines(g, txt, maxW);
      if (ls.length * sz * lhk <= avail && ls.every((l) => g.measureText(l).width <= maxW + 1)) break;
      sz = Math.round(sz * 0.92);
    }
    return { sz, ls };
  };
  if (!hasBody) {
    const f = fit(d.title, Math.round(H * 0.44), true, H * 0.74, 1.05);
    g.font = `bold ${f.sz}px ${SERIF}`;
    let y = (H - f.ls.length * f.sz * 1.05) / 2;
    f.ls.forEach((l) => {
      g.fillStyle = "#2a1208"; g.fillText(l, W / 2 + 3, y + 4);
      g.fillStyle = "#f3e2b3"; g.fillText(l, W / 2, y);
      y += f.sz * 1.05;
    });
  } else {
    const ft = fit(d.title, Math.round(H * 0.17), true, H * 0.3, 1.1), tH = ft.ls.length * ft.sz * 1.1;
    const fb = fit(d.body ?? "", Math.round(H * 0.095), false, H * 0.84 - tH - 26, 1.27);
    let y = H * 0.07;
    g.font = `bold ${ft.sz}px ${SERIF}`;
    ft.ls.forEach((l) => {
      g.fillStyle = "#2a1208"; g.fillText(l, W / 2 + 3, y + 4);
      g.fillStyle = "#ffd98a"; g.fillText(l, W / 2, y);
      y += ft.sz * 1.1;
    });
    y += 14;
    g.strokeStyle = "#2a1208aa"; g.lineWidth = 5; g.beginPath(); g.moveTo(W * 0.18, y - 6); g.lineTo(W * 0.82, y - 6); g.stroke();
    y += 10;
    g.font = `${fb.sz}px ${SERIF}`;
    fb.ls.forEach((l) => {
      g.fillStyle = "#2a1208"; g.fillText(l, W / 2 + 2, y + 3);
      g.fillStyle = "#f1e3c0"; g.fillText(l, W / 2, y);
      y += fb.sz * 1.27;
    });
  }
}

/** Cartel / tarjeta de texto en 3D (plano con DynamicTexture, sin iluminación ni niebla). */
export function createPanel(scene: Scene, name: string, init: PanelOpts): Panel {
  const opts: PanelOpts = { width: 2, aspect: 0.3, color: "#1b5e3b", ...init };
  const mesh = MeshBuilder.CreatePlane(name, { size: 1 }, scene);
  mesh.isPickable = false;
  mesh.alphaIndex = 10;
  const mat = new StandardMaterial(name + ":mat", scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  let tex: DynamicTexture | null = null;

  const update = (o: Partial<PanelOpts>): void => {
    Object.assign(opts, o);
    const d = opts, aspect = d.aspect ?? 0.3, width = d.width ?? 2;
    const W = d.card ? 2048 : 1024, H = Math.round(W * aspect);
    if (!tex || tex.getSize().width !== W || tex.getSize().height !== H) {
      tex?.dispose();
      tex = new DynamicTexture(name + ":tex", { width: W, height: H }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
      tex.hasAlpha = true;
      tex.anisotropicFilteringLevel = 8;
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
    }
    const g = tex.getContext() as unknown as CanvasRenderingContext2D;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    if (d.card) {
      g.scale(W / 1024, W / 1024);
      drawCard(g, 1024, Math.round(1024 * aspect), d.card);
    } else drawSign(g, W, H, d);
    tex.update(true);
    mesh.scaling.set(width, width * aspect, 1);
  };
  update({});

  return {
    mesh,
    update,
    dispose() {
      tex?.dispose();
      mat.dispose();
      mesh.dispose();
    }
  };
}

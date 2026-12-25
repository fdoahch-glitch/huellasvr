import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Sprite,
  SpriteManager,
  StandardMaterial,
  Texture,
  type Scene
} from "@babylonjs/core";
import type { GameContext } from "../context";

/* ================= Efectos: sombra fantasma, polvo y huellas ================= */

export interface Fx {
  ready: boolean;
  /** Plano fuente (invisible) de la sombra ovalada; cada dinosaurio crea una instancia. */
  shadowSource(): Mesh;
  /** Plano fuente (invisible) de la sombra de contacto pintada, justo bajo las patas (no se desplaza con el sol). */
  contactSource(): Mesh;
  dust(x: number, y: number, z: number, s: number): void;
  print(x: number, y: number, z: number, ang: number, s: number): void;
  /** Precalentamiento: deja visibles huellas y polvo (casi transparentes) para compilar sus shaders durante la carga, no en pleno juego. */
  warm(on: boolean): void;
}

function canvasTex(scene: Scene, name: string, size: number, draw: (g: CanvasRenderingContext2D) => void): DynamicTexture {
  const t = new DynamicTexture(name, { width: size, height: size }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  t.hasAlpha = true;
  draw(t.getContext() as unknown as CanvasRenderingContext2D);
  t.update(true);
  return t;
}

function flatMat(scene: Scene, name: string, tex: DynamicTexture, zOffset: number, fog: boolean): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveTexture = tex;
  m.opacityTexture = tex;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.zOffset = zOffset;
  m.fogEnabled = fog;
  return m;
}

export function createFx(ctx: GameContext): Fx {
  const scene = ctx.scene;
  const disposables: { dispose(): void }[] = [];
  let shadowSrc: Mesh | null = null, contactSrc: Mesh | null = null;
  ctx.onDispose(() => { for (const d of disposables.splice(0)) { try { d.dispose(); } catch { /* ya liberado */ } } });

  const fx: Fx = {
    ready: false,
    shadowSource() {
      if (shadowSrc) return shadowSrc;
      const tex = canvasTex(scene, "fx:shadowTex", 128, (g) => {
        const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
        gr.addColorStop(0, "rgba(0,0,0,.55)"); gr.addColorStop(0.6, "rgba(0,0,0,.28)"); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      });
      const mat = flatMat(scene, "fx:shadowMat", tex, -2, false);
      const m = MeshBuilder.CreatePlane("fx:shadow", { size: 1 }, scene);
      m.material = mat;
      m.alphaIndex = 2;
      m.isPickable = false;
      m.isVisible = false;
      disposables.push(m, mat, tex);
      return (shadowSrc = m);
    },
    contactSource() {
      if (contactSrc) return contactSrc;
      // Sombra de contacto pintada a mano en una textura de 128 px: núcleo oscuro y estrecho bajo el cuerpo y cuatro
      // manchas más densas donde apoyan las patas. Un plano por dinosaurio, sin shaders ni pasadas nuevas.
      const tex = canvasTex(scene, "fx:contactTex", 128, (g) => {
        g.clearRect(0, 0, 128, 128);
        const blob = (x: number, y: number, rx: number, ry: number, a: number): void => {
          g.save(); g.translate(x, y); g.scale(rx, ry);
          const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
          gr.addColorStop(0, `rgba(10,6,2,${a})`); gr.addColorStop(0.55, `rgba(10,6,2,${a * 0.5})`); gr.addColorStop(1, "rgba(10,6,2,0)");
          g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
        };
        blob(64, 64, 34, 52, 0.5);
        for (const [x, y] of [[44, 36], [84, 36], [44, 92], [84, 92]]) blob(x, y, 15, 15, 0.55);
      });
      const mat = flatMat(scene, "fx:contactMat", tex, -3, false);
      const m = MeshBuilder.CreatePlane("fx:contact", { size: 1 }, scene);
      m.material = mat;
      m.alphaIndex = 3;
      m.isPickable = false;
      m.isVisible = false;
      disposables.push(m, mat, tex);
      return (contactSrc = m);
    },
    dust() { /* se reemplaza abajo */ },
    print() { /* se reemplaza abajo */ },
    warm() { /* se reemplaza abajo */ }
  };

  if (ctx.world.hub) return fx;

  /* polvo: sprites con fundido */
  const dtex = canvasTex(scene, "fx:dustTex", 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, "rgba(205,175,135,.7)"); gr.addColorStop(1, "rgba(205,175,135,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const NDUST = 36;
  const mgr = new SpriteManager("fx:dust", dtex.getContext().canvas.toDataURL("image/png"), NDUST, 64, scene);
  mgr.fogEnabled = true;
  mgr.isPickable = false;
  disposables.push(mgr, dtex);
  const dust: { s: Sprite; t: number; life: number; sz: number }[] = [];
  for (let i = 0; i < NDUST; i++) {
    const s = new Sprite("d", mgr);
    s.isVisible = false;
    dust.push({ s, t: 0, life: 1.6, sz: 1 });
  }

  /* huellas: planos horizontales con material compartido; la transparencia va por malla (visibility) */
  const ptex = canvasTex(scene, "fx:printTex", 64, (g) => {
    g.fillStyle = "rgba(40,24,12,.8)";
    g.beginPath(); g.ellipse(32, 40, 15, 17, 0, 0, 7); g.fill();
    for (const p of [[18, 16], [32, 10], [46, 16]]) { g.beginPath(); g.ellipse(p[0], p[1], 7, 10, 0, 0, 7); g.fill(); }
  });
  const pmat = flatMat(scene, "fx:printMat", ptex, -3, true);
  disposables.push(pmat, ptex);
  const NPRINT = 70;
  const prints: { m: Mesh | null; t: number; life: number }[] = [];
  for (let i = 0; i < NPRINT; i++) prints.push({ m: null, t: 99, life: 25 });
  let di = 0, pi = 0;
  // Una sola geometría de plano para las 70 huellas (clon = misma geometría). Los 70 clones se crean AQUÍ, durante la carga:
  // antes cada huella nueva clonaba la malla en pleno juego (≈2 ms en este equipo, más en el celular) y su shader (con escala
  // no uniforme y transparencia) se compilaba al caer la primera huella: un tirón de 100 ms o más en la GPU del celular.
  const planoBase = MeshBuilder.CreatePlane("fx:printBase", { size: 1 }, scene);
  planoBase.setEnabled(false);
  planoBase.isPickable = false;
  disposables.push(planoBase);
  for (let i = 0; i < NPRINT; i++) {
    const m = planoBase.clone("fx:print");
    m.material = pmat;
    m.isPickable = false;
    m.rotation.x = -Math.PI / 2;
    m.scaling.set(0.5, 0.58, 1);   // escala no uniforme igual que en juego: mismo shader que se compilará en juego
    m.setEnabled(false);
    prints[i].m = m;
    disposables.push(m);
  }

  fx.dust = (x, y, z, s) => {
    const p = dust[di++ % NDUST];
    p.s.position.set(x + (Math.random() - 0.5) * s, y + 0.25, z + (Math.random() - 0.5) * s);
    p.t = 0;
    p.sz = s * 1.6;
    p.s.size = p.sz * 0.6;
    p.s.color.set(1, 1, 1, 0);
    p.s.isVisible = true;
  };
  fx.print = (x, y, z, ang, s) => {
    const p = prints[pi++ % NPRINT], m = p.m as Mesh;
    m.position.set(x, y + 0.04, z);
    m.rotation.y = ang + Math.PI;
    m.scaling.set(s, s * 1.15, 1);
    m.visibility = 0.7;
    m.setEnabled(true);
    p.t = 0;
  };
  fx.warm = (on) => {
    for (const p of prints) {
      const m = p.m as Mesh;
      m.alwaysSelectAsActiveMesh = on;
      if (on) { m.position.set(0, -50, 0); m.visibility = 0.01; m.setEnabled(true); } else if (p.t >= p.life) m.setEnabled(false);
    }
    const d = dust[0];
    d.s.position.set(0, -50, 0); d.s.size = 0.1; d.s.color.set(1, 1, 1, 0.01); d.s.isVisible = on;
  };

  ctx.onFrame((dt) => {
    for (const p of dust) {
      if (!p.s.isVisible) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { p.s.isVisible = false; continue; }
      p.s.position.y += dt * 0.35;
      p.s.size = p.sz * (0.6 + k * 1.8);
      p.s.color.a = 0.55 * (1 - k) * (k < 0.1 ? k * 10 : 1);
    }
    for (const p of prints) {
      if (!p.m || p.t >= p.life) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { p.m.setEnabled(false); continue; }
      p.m.visibility = 0.7 * (k < 0.8 ? 1 : (1 - k) * 5);
    }
  });
  fx.ready = true;
  return fx;
}

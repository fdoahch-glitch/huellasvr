import { Camera, Color3, Color4, FreeCamera, Matrix, Mesh, RenderTargetTexture, StandardMaterial, Texture, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import type { GameContext } from "../context";
import { parseSun } from "../createContext";
import { hyp } from "../world/hyp";
import type { Dino } from "./dino";

/* ================= Sombra con la silueta del animal más cercano =================
   Solo el dinosaurio más cercano deja de usar el óvalo y proyecta su forma real. Su modelo LIVIANO (≈5-8 mil triángulos) se dibuja en negro,
   visto desde el sol, en una textura de 192×192, y esa textura se apoya en una rejilla pequeña que sigue el relieve del suelo.
   - Se dibuja una sola vez para los dos ojos y cuadro por medio.
   - El borde sale suave porque la textura es chica: no hay filtro ni lecturas extra.
   - Los demás animales siguen con su óvalo. Con lluvia o de noche se atenúa. ?silueta=0 la apaga. */
const LADO = 192, CELDAS = 10, CAPA = 0x20000000, LEJOS = 24;

export function crearSilueta(ctx: GameContext, dinos: Dino[]): { warm(on: boolean): void } | null {
  if (ctx.world.hub || ctx.quality.name === "baja" || new URLSearchParams(location.search).get("silueta") === "0") return null;
  const scene = ctx.scene, sol = parseSun(ctx.world.sun.pos).normalize();
  if (sol.y < 0.42) { sol.y = 0.42; sol.normalize(); }   // con el sol muy bajo la sombra saldría larguísima y fuera de la rejilla

  const cam = new FreeCamera("siluetaCam", new Vector3(0, 50, 0), scene, false);
  cam.mode = Camera.ORTHOGRAPHIC_CAMERA;
  cam.layerMask = CAPA;
  cam.minZ = 1; cam.maxZ = 120;
  const rt = new RenderTargetTexture("silueta", LADO, scene, { generateMipMaps: false, samplingMode: Texture.BILINEAR_SAMPLINGMODE, generateDepthBuffer: false });
  rt.clearColor = new Color4(0, 0, 0, 0);
  rt.activeCamera = cam;
  rt.ignoreCameraViewport = true;
  rt.wrapU = rt.wrapV = Texture.CLAMP_ADDRESSMODE;
  rt.renderList = [];
  rt.hasAlpha = true;
  const negro = new StandardMaterial("siluetaNegro", scene);
  negro.disableLighting = true;
  negro.emissiveColor = Color3.Black(); negro.diffuseColor = Color3.Black(); negro.specularColor = Color3.Black();
  negro.fogEnabled = false;
  negro.backFaceCulling = false;
  negro.disableDepthWrite = true;

  // rejilla que recibe la sombra
  const n = CELDAS + 1, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx: number[] = [];
  for (let j = 0; j < CELDAS; j++) for (let i = 0; i < CELDAS; i++) { const a = j * n + i; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
  const malla = new Mesh("fx:silueta", scene);
  const vd = new VertexData();
  vd.positions = pos; vd.uvs = uv; vd.indices = idx;
  vd.applyToMesh(malla, true);
  const mat = new StandardMaterial("fx:siluetaMat", scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black(); mat.specularColor = Color3.Black(); mat.emissiveColor = new Color3(0.03, 0.022, 0.015);
  mat.opacityTexture = rt;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  mat.fogEnabled = false;
  malla.material = mat;
  malla.alphaIndex = 2;
  malla.isPickable = false;
  malla.alwaysSelectAsActiveMesh = true;
  malla.setEnabled(false);

  let cual: Dino | null = null, cuadro = 0, busca = 0;
  const vp = new Matrix(), q = new Vector3(), arriba = new Vector3();
  const poner = (d: Dino | null): void => {
    if (d === cual) return;
    cual?.siluetaFin();
    cual = d;
    rt.renderList = d ? d.siluetaIni(CAPA) : [];
    if (rt.renderList.length) rt.setMaterialForRendering(rt.renderList, negro);
    malla.setEnabled(!!rt.renderList.length);
  };
  const dibujar = (d: Dino): void => {
    d.siluetaPose();
    const o = d.root.position, R = Math.max(d.sizeX, d.sizeZ) * 0.5, alto = d.height;
    // centro del dibujo: a media altura del cuerpo; el círculo que abarca lo contiene desde cualquier ángulo
    const r = Math.hypot(R, alto * 0.5) * 1.06;
    q.set(o.x, o.y + alto * 0.5, o.z);
    cam.position.set(q.x + sol.x * 60, q.y + sol.y * 60, q.z + sol.z * 60);
    arriba.set(0, 0, 1);
    cam.upVector = arriba;
    cam.setTarget(q);
    cam.orthoLeft = -r; cam.orthoRight = r; cam.orthoTop = r; cam.orthoBottom = -r;
    cam.getViewMatrix(true);
    cam.getProjectionMatrix(true);
    cam.getViewMatrix().multiplyToRef(cam.getProjectionMatrix(), vp);
    // la sombra cae donde la recta del sol que pasa por el cuerpo toca el suelo
    const cx = o.x - (sol.x / sol.y) * alto * 0.5, cz = o.z - (sol.z / sol.y) * alto * 0.5, S = r / sol.y, hx = Math.hypot(sol.x, sol.z) || 1;
    const ax = sol.x / hx, az = sol.z / hx;   // eje largo: en la dirección del sol
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (i / CELDAS - 0.5) * 2 * S, w = (j / CELDAS - 0.5) * 2 * r, k = j * n + i;
      const x = cx + ax * u - az * w, z = cz + az * u + ax * w, y = ctx.terrain.groundY(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = y + 0.05; pos[k * 3 + 2] = z;
      q.set(x, y, z);
      Vector3.TransformCoordinatesToRef(q, vp, q);
      uv[k * 2] = q.x * 0.5 + 0.5; uv[k * 2 + 1] = q.y * 0.5 + 0.5;
    }
    malla.updateVerticesData(VertexBuffer.PositionKind, pos);
    malla.updateVerticesData(VertexBuffer.UVKind, uv);
    rt.render(false, false);
  };
  ctx.onFrame((dt) => {
    busca -= dt;
    if (busca <= 0 || (cual && !cual.ready)) {
      busca = 0.4;
      const c = ctx.camera.globalPosition;
      let mejor: Dino | null = null, md = LEJOS;
      for (const d of dinos) {
        if (!d.ready || !d.enPantalla) continue;
        const dd = hyp(d.x - c.x, d.z - c.z) - d.length * 0.4 - (d === cual ? 2.5 : 0);   // histéresis: no salta de uno a otro
        if (dd < md) { md = dd; mejor = d; }
      }
      poner(mejor);
    }
    if (!cual || !rt.renderList?.length) return;
    mat.alpha = (ctx.env.mode === "noche" ? 0.25 : 0.56) * (1 - 0.6 * Math.min(1, ctx.env.rain));
    if ((cuadro++ & 1) === 0) dibujar(cual);
  });
  ctx.onDispose(() => { poner(null); rt.dispose(); negro.dispose(); mat.dispose(); malla.dispose(); cam.dispose(); });
  return {
    warm(on) {
      const d = on ? dinos.find((x) => x.ready) ?? null : null;
      poner(d);
      if (d) dibujar(d);
      busca = 0;
    }
  };
}

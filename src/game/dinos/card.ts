import { PointerEventTypes, type Mesh, type Scene } from "@babylonjs/core";
import type { DinoAgent, GameContext, InfoCardApi } from "../context";
import { createPanel, type Panel } from "./panel";
import { CARD_ASPECT } from "./info";
import { getState } from "../controls/state";
import { hyp } from "../world/hyp";

const GROUP = 3; // grupo de render aparte: se dibuja encima de todo (como depthTest=false en el original)

/** Distancia (m, desde el borde del dinosaurio) desde la que se permite abrir la ficha, y a la que se cierra si te acercas. */
export const CARD_OPEN_MIN = 10;
export const CARD_CLOSE_NEAR = 7;

export interface InfoCard extends InfoCardApi {
  /** Abre la ficha; no hace nada (devuelve false) si estás cerca del dinosaurio. */
  show(d: DinoAgent, sizeMax: number): boolean;
  dispose(): void;
}

/** Ficha delante del jugador. Se cierra al tocarla, a los 5 s o con close(). */
export function createInfoCard(ctx: GameContext, onClose: (d: DinoAgent) => void): InfoCard {
  const scene: Scene = ctx.scene;
  let panel: Panel | null = null;
  let mesh: Mesh | null = null;
  let dino: DinoAgent | null = null;
  let timer = 0;
  let openedAt = 0;
  let curId = "";
  let curSize = 0;
  scene.setRenderingAutoClearDepthStencil(GROUP, true, true, true);

  const card: InfoCard = {
    get visible() { return !!mesh && mesh.isEnabled(); },
    get mesh() { return mesh; },
    get dino() { return dino; },
    get openedAt() { return openedAt; },
    close() {
      clearTimeout(timer);
      if (mesh) mesh.setEnabled(false);
      const d = dino;
      dino = null;
      if (d) onClose(d);
    },
    show(d, sizeMax) {
      const cp0 = ctx.camera.globalPosition, dp0 = d.root.position;
      if (hyp(dp0.x - cp0.x, dp0.z - cp0.z) - sizeMax * 0.5 < CARD_OPEN_MIN) return false;
      if (dino && dino !== d) onClose(dino);
      curSize = sizeMax;
      dino = d;
      openedAt = performance.now();
      const title = d.name ?? d.id;
      if (!panel) {
        panel = createPanel(scene, "info", { card: d.id, title, width: 1, aspect: CARD_ASPECT });
        mesh = panel.mesh;
        mesh.renderingGroupId = GROUP;
        mesh.alphaIndex = 999;
        mesh.isPickable = true;
      } else if (curId !== d.id) panel.update({ card: d.id, title });
      curId = d.id;
      const m = mesh as Mesh;
      // ficha pequeña, abajo y al centro de la vista: el dinosaurio y el entorno siguen a la vista
      const cam = ctx.camera, cp = cam.globalPosition, dp = d.root.position;
      const dist = hyp(dp.x - cp.x, dp.z - cp.z) || 1;
      const fw = cam.getForwardRay(1).direction;
      const fl = hyp(fw.x, fw.z) || 1;
      const fx = fw.x / fl, fz = fw.z / fl; // adelante de la cámara (horizontal)
      const stereo = getState(ctx).stereo;
      const cd = Math.min(2.4, Math.max(1.6, dist - sizeMax * 0.35 - 0.5));
      let w: number, drop: number;
      if (stereo) {
        w = 0.5 * cd; // ~28° de ancho en el visor
        drop = 0.3 * cd;
      } else {
        const vh = 2 * cd * Math.tan(cam.fov / 2), vw = vh * ctx.engine.getAspectRatio(cam);
        w = Math.min(0.62 * vw, (0.34 * vh) / CARD_ASPECT);
        drop = Math.max(0, 0.5 * vh - 0.5 * w * CARD_ASPECT - 0.05 * vh);
      }
      m.scaling.set(w, w * CARD_ASPECT, 1);
      m.position.set(cp.x + fx * cd, cp.y - drop, cp.z + fz * cd);
      m.rotation.set(0, Math.atan2(cp.x - m.position.x, cp.z - m.position.z), 0);
      m.setEnabled(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => card.close(), 5000);
      return true;
    },
    dispose() {
      clearTimeout(timer);
      scene.onPointerObservable.remove(obs);
      panel?.dispose();
      panel = null;
      mesh = null;
      dino = null;
    }
  };

  // histéresis: si te acercas al dinosaurio con la ficha abierta, se cierra
  ctx.onFrame(() => {
    if (!dino || !mesh || !mesh.isEnabled()) return;
    const cp = ctx.camera.globalPosition, dp = dino.root.position;
        if (hyp(dp.x - cp.x, dp.z - cp.z) - curSize * 0.5 < CARD_CLOSE_NEAR) card.close();
  });

  // un toque sobre la ficha la cierra
  const obs = scene.onPointerObservable.add((pi) => {
    if (pi.type !== PointerEventTypes.POINTERTAP || !mesh || !mesh.isEnabled()) return;
    const p = scene.pick(scene.pointerX, scene.pointerY, (m) => m === mesh, false, scene.activeCamera);
    if (p?.hit) card.close();
  });
  return card;
}

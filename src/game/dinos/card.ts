import { PointerEventTypes, type Mesh, type Scene } from "@babylonjs/core";
import type { DinoAgent, GameContext, InfoCardApi } from "../context";
import { createPanel, type Panel } from "./panel";
import { CARD_ASPECT } from "./info";
import { getState } from "../controls/state";

const GROUP = 3; // grupo de render aparte: se dibuja encima de todo (como depthTest=false en el original)

export interface InfoCard extends InfoCardApi {
  show(d: DinoAgent, sizeMax: number): void;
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
      if (dino && dino !== d) onClose(dino);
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
      const dist = Math.hypot(dp.x - cp.x, dp.z - cp.z) || 1;
      const fw = cam.getForwardRay(1).direction;
      const fl = Math.hypot(fw.x, fw.z) || 1;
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

  // un toque sobre la ficha la cierra
  const obs = scene.onPointerObservable.add((pi) => {
    if (pi.type !== PointerEventTypes.POINTERTAP || !mesh || !mesh.isEnabled()) return;
    const p = scene.pick(scene.pointerX, scene.pointerY, (m) => m === mesh, false, scene.activeCamera);
    if (p?.hit) card.close();
  });
  return card;
}

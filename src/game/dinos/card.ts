import { PointerEventTypes, Vector3, type Mesh, type Scene } from "@babylonjs/core";
import type { DinoAgent, GameContext, InfoCardApi } from "../context";
import { createPanel, type Panel } from "./panel";

const GROUP = 3; // grupo de render aparte: se dibuja encima de todo (como depthTest=false en el original)

export interface InfoCard extends InfoCardApi {
  show(d: DinoAgent, sizeMax: number): void;
  dispose(): void;
}

/** Ficha delante del jugador. Se cierra al tocarla, a los 9 s o con close(). */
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
        panel = createPanel(scene, "info", { card: d.id, title, width: 3.2, aspect: 0.8 });
        mesh = panel.mesh;
        mesh.renderingGroupId = GROUP;
        mesh.alphaIndex = 999;
        mesh.isPickable = true;
      } else if (curId !== d.id) panel.update({ card: d.id, title });
      curId = d.id;
      const m = mesh as Mesh;
      const cp = ctx.camera.globalPosition, dp = d.root.position;
      const dist = Math.hypot(dp.x - cp.x, dp.z - cp.z);
      const dir = new Vector3(cp.x - dp.x, 0, cp.z - dp.z).normalize();
      const cd = Math.min(3.0, Math.max(2.2, dist - sizeMax * 0.35 - 0.5));
      m.position.set(cp.x - dir.x * cd, cp.y + 0.05, cp.z - dir.z * cd);
      m.rotation.set(0, Math.atan2(cp.x - dp.x, cp.z - dp.z), 0);
      m.setEnabled(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => card.close(), 9000);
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

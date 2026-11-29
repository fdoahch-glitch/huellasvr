import { Color3, DynamicTexture, Texture, Mesh, MeshBuilder, Scene, StandardMaterial, Vector3, type Camera } from "@babylonjs/core";
import type { SpeciesId } from "../domain/habitats";

/** Ficha del dinosaurio (traída de la versión original): grande, nítida, frente al jugador y nunca al revés. */
export const SPECIES_INFO: Record<SpeciesId, { name: string; sci: string; size: string; m: number; diet: string; place: string; era: string }> = {
  atacamatitan: { name: "Atacamatitan", sci: "Atacamatitan chilensis", size: "8 – 10 m", m: 9, diet: "Plantas (herbívoro)", place: "Cerca de Calama", era: "Cretácico superior" },
  arackar: { name: "Arackar", sci: "Arackar licanantay", size: "6 – 8 m", m: 7, diet: "Plantas (herbívoro)", place: "Norte de Copiapó", era: "Cretácico superior" },
  chilesaurus: { name: "Chilesaurus", sci: "Chilesaurus diegosuarezi", size: "3 m", m: 3, diet: "Plantas (herbívoro)", place: "Lago General Carrera, Aysén", era: "Jurásico superior" },
  gonkoken: { name: "Gonkoken", sci: "Gonkoken nanoi", size: "3,5 – 4 m", m: 3.8, diet: "Plantas (pico de pato)", place: "Río de las Chinas", era: "Cretácico superior" },
  stegouros: { name: "Stegouros", sci: "Stegouros elengassen", size: "1,8 – 2 m", m: 1.9, diet: "Plantas (cola con macana)", place: "Río de las Chinas", era: "Cretácico superior" }
};

function rounded(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function drawCard(g: CanvasRenderingContext2D, W: number, H: number, id: SpeciesId): void {
  const I = SPECIES_INFO[id];
  g.clearRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#1f6b48"); gr.addColorStop(1, "#0f3b2b");
  rounded(g, 6, 6, W - 12, H - 12, 56); g.fillStyle = gr; g.fill(); g.lineWidth = 10; g.strokeStyle = "#ffd45a"; g.stroke();
  g.textAlign = "center"; g.textBaseline = "alphabetic"; g.lineJoin = "round";
  g.font = '900 120px "Trebuchet MS", Verdana, sans-serif'; g.lineWidth = 16; g.strokeStyle = "#08241a"; g.strokeText(I.name, W / 2, 135); g.fillStyle = "#ffd45a"; g.fillText(I.name, W / 2, 135);
  g.font = "italic 52px Georgia, serif"; g.fillStyle = "#d9f2e2"; g.fillText(I.sci, W / 2, 205);
  // tamaño comparado con un niño
  const x0 = 70, scale = (W - 330) / 11, bw = Math.max(80, I.m * scale), by = 320;
  rounded(g, 40, 230, W - 80, 170, 28); g.fillStyle = "rgba(255,255,255,.12)"; g.fill();
  g.fillStyle = "#ffd45a"; g.beginPath(); g.arc(x0 + 40, by - 62, 17, 0, 7); g.fill(); g.fillRect(x0 + 28, by - 44, 24, 50);
  rounded(g, x0 + 95, by - 28, bw, 56, 28); g.fillStyle = "#7fd69a"; g.fill();
  g.font = '800 46px "Trebuchet MS", sans-serif'; g.fillStyle = "#08241a"; g.fillText(I.size, x0 + 95 + bw / 2, by + 15);
  g.font = '700 36px "Trebuchet MS", sans-serif'; g.fillStyle = "#d9f2e2"; g.fillText("Tú", x0 + 40, by + 52); g.textAlign = "right"; g.fillText("Largo del dinosaurio", W - 70, by + 52);
  const rows: [string, string, string][] = [["🍃", "Come", I.diet], ["📍", "Vive", I.place], ["⏳", "Época", I.era]];
  rows.forEach((r, i) => {
    const y = 425 + i * 125; rounded(g, 40, y, W - 80, 112, 28); g.fillStyle = "rgba(0,0,0,.3)"; g.fill();
    g.textAlign = "left"; g.font = '72px "Trebuchet MS", sans-serif'; g.fillStyle = "#fff"; g.fillText(r[0], 62, y + 82);
    g.font = '800 36px "Trebuchet MS", sans-serif'; g.fillStyle = "#ffd45a"; g.fillText(r[1], 165, y + 42);
    g.font = '800 48px "Trebuchet MS", sans-serif'; g.fillStyle = "#fff"; g.fillText(r[2], 165, y + 92);
  });
}

export interface InfoCard { mesh: Mesh; show: (id: SpeciesId, dinoPos: Vector3) => void; hide: () => void; readonly visible: boolean; dispose: () => void }

export function createInfoCard(scene: Scene, camera: () => Camera): InfoCard {
  // 1536 px sin mipmaps: la ficha siempre está cerca y de frente (nítida, y 18 MB → 9 MB de memoria gráfica)
  const tex = new DynamicTexture("info-card", { width: 1536, height: 1229 }, scene, false, Texture.BILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true; tex.anisotropicFilteringLevel = 8;
  const mat = new StandardMaterial("info-card-mat", scene);
  mat.diffuseTexture = tex; mat.useAlphaFromDiffuseTexture = true; mat.disableLighting = true; mat.emissiveColor = Color3.White(); mat.fogEnabled = false; mat.backFaceCulling = true;
  const mesh = MeshBuilder.CreatePlane("info-card", { width: 3.2, height: 2.56 }, scene);
  mesh.material = mat; mesh.isVisible = false; mesh.isPickable = true; mesh.renderingGroupId = 1; mesh.metadata = { infoCard: true };
  let timer: number | null = null, current: SpeciesId | null = null;
  const hide = () => { mesh.isVisible = false; if (timer !== null) window.clearTimeout(timer); timer = null; };
  return {
    mesh,
    get visible() { return mesh.isVisible; },
    show: (id, dinoPos) => {
      if (current !== id) { const g = tex.getContext() as CanvasRenderingContext2D; g.setTransform(1.5, 0, 0, 1.5, 0, 0); drawCard(g, 1024, 819, id); g.setTransform(1, 0, 0, 1, 0, 0); tex.update(); current = id; }
      const c = camera().globalPosition, dir = new Vector3(dinoPos.x - c.x, 0, dinoPos.z - c.z); if (dir.lengthSquared() < 1e-4) dir.set(0, 0, 1); dir.normalize();
      const d = Math.min(3, Math.max(2.2, Math.hypot(dinoPos.x - c.x, dinoPos.z - c.z) - 1.5));
      mesh.position.set(c.x + dir.x * d, c.y + 0.05, c.z + dir.z * d);
      mesh.rotation.set(0, Math.atan2(dir.x, dir.z), 0);   // de frente al jugador, legible
      mesh.isVisible = true;
      if (timer !== null) window.clearTimeout(timer); timer = window.setTimeout(hide, 12000);
    },
    hide,
    dispose: () => { hide(); mesh.dispose(); mat.dispose(); tex.dispose(); }
  };
}

/** Botones del suelo (a los pies del jugador): se activan mirándolos 3 segundos o tocándolos. */
export interface FootButton { mesh: Mesh; setLabel: (text: string) => void; activate: () => void }
export function createFootButton(scene: Scene, name: string, label: string, activate: () => void): FootButton {
  const tex = new DynamicTexture(`foot-${name}`, { width: 512, height: 160 }, scene, true); tex.hasAlpha = true;
  const draw = (text: string) => {
    const g = tex.getContext() as CanvasRenderingContext2D; g.clearRect(0, 0, 512, 160);
    rounded(g, 6, 6, 500, 148, 40); g.fillStyle = "rgba(20,64,45,.92)"; g.fill(); g.lineWidth = 8; g.strokeStyle = "#ffd45a"; g.stroke();
    g.font = '800 64px "Trebuchet MS", sans-serif'; g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 256, 84); tex.update();
  };
  draw(label);
  const mat = new StandardMaterial(`foot-mat-${name}`, scene); mat.diffuseTexture = tex; mat.useAlphaFromDiffuseTexture = true; mat.disableLighting = true; mat.emissiveColor = Color3.White(); mat.fogEnabled = false;
  const mesh = MeshBuilder.CreatePlane(`foot-${name}`, { width: 1.0, height: 0.31 }, scene);
  mesh.material = mat; mesh.isPickable = true; mesh.renderingGroupId = 1; mesh.metadata = { footButton: name };
  return { mesh, setLabel: draw, activate };
}

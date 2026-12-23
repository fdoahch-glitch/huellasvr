import type { BaseTexture, Scene } from "@babylonjs/core";

/**
 * Filtro anisotrópico global: texturas del suelo y paredes vistas de lado quedan nítidas en vez de borrosas.
 * Por defecto 8x (4x en celular de calidad baja); ?aniso=16 o ?aniso=1 para comparar. Se recorta a lo que soporte la GPU.
 * Se aplica a las texturas existentes y a las que se agreguen después.
 */
export function anisoObjetivo(scene: Scene, calidadBaja: boolean): number {
  const v = parseInt(new URLSearchParams(location.search).get("aniso") ?? "", 10);
  const max = Math.max(1, scene.getEngine().getCaps().maxAnisotropy || 1);
  const pedido = Number.isFinite(v) && v >= 1 ? v : calidadBaja ? 4 : 8;
  return Math.max(1, Math.min(pedido, max, 16));
}

/** Nivel vigente; lo leen los creadores de texturas que fijan su propio valor después de crearlas. */
export let anisoGlobal = 1;

export function aplicarAniso(scene: Scene, calidadBaja: boolean): void {
  const n = anisoObjetivo(scene, calidadBaja);
  anisoGlobal = n;
  const set = (t: BaseTexture): void => { if (t.anisotropicFilteringLevel < n) t.anisotropicFilteringLevel = n; };
  scene.textures.forEach(set);
  scene.onNewTextureAddedObservable.add(set);
}

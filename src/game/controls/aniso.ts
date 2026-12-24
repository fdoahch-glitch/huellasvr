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
  escenaAniso = scene;
  tope = 16;   // cada mundo nuevo arranca con el filtro completo
  const set = (t: BaseTexture): void => {
    if (t.anisotropicFilteringLevel < n) t.anisotropicFilteringLevel = n;
    if (tope < 16) { originales.set(t, t.anisotropicFilteringLevel); if (t.anisotropicFilteringLevel > tope) t.anisotropicFilteringLevel = tope; }
  };
  scene.textures.forEach(set);
  scene.onNewTextureAddedObservable.add(set);
}

/* Aniso regulable en vivo (lo usa el gobernador de perf.ts): el filtro 8x lee hasta 8 veces más texels en suelos y paredes vistos de
   lado; si la GPU no alcanza, bajarlo a 2x es lo primero que se nota menos (el suelo lejano queda algo más suave) y se devuelve solo. */
let escenaAniso: Scene | null = null;
let tope = 16;
const originales = new WeakMap<BaseTexture, number>();

export function limitarAniso(n: number): void {
  if (!escenaAniso || n === tope) return;
  tope = n;
  for (const t of escenaAniso.textures) {
    const o = originales.get(t) ?? t.anisotropicFilteringLevel;
    originales.set(t, o);
    t.anisotropicFilteringLevel = Math.min(o, n);
  }
}

export const anisoLimitado = (): boolean => tope < 16;

import type { PBRMaterial } from "@babylonjs/core";

/**
 * Celular (Mali): el PBR de Babylon trae términos pensados para entornos (oclusión de radiancia/horizonte, conservación de energía,
 * visibilidad Smith correlacionada, caída de luz física) que aquí no se ven: no hay luz de entorno salvo en el agua. Se quitan; con solo
 * luces directas el aspecto es el mismo y el shader de cada píxel es más corto.
 * `conEntorno`: material con reflectionTexture (pieles de dinosaurio): se quita lo mismo salvo los armónicos esféricos.
 */
export function aligerarPbr(mat: PBRMaterial, conEntorno = false): void {
  mat.useRadianceOcclusion = false;
  mat.useHorizonOcclusion = false;
  mat.useRadianceOverAlpha = false;
  mat.useSpecularOverAlpha = false;
  mat.usePhysicalLightFalloff = false;
  mat.brdf.useEnergyConservation = false;
  mat.brdf.useSmithVisibilityHeightCorrelated = false;
  if (!conEntorno) mat.brdf.useSphericalHarmonics = false;   // con luz de entorno (pieles de dinosaurio) se conserva el difuso del cubo
}

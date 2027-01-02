import { PBRMaterial, VertexBuffer, type Mesh, type Texture } from "@babylonjs/core";
import type { GameContext } from "../context";
import { parseSun } from "../createContext";
import { GlslPlugin } from "./plugin";

/**
 * Relieve del suelo en el celular, casi gratis. La textura de detalle que el terreno YA leía trae la normal (canales G y A) sin usar: aquí se
 * ilumina con la dirección del sol y se multiplica al color: pocas operaciones por píxel y sin calcular tangentes. Reemplaza al mapa de
 * detalle y al normal map general del terreno, que obligaban a armar la base tangente en cada píxel de media pantalla: cuesta menos que antes. Como el sol de cada mundo no se mueve, el resultado es el de un normal map común. ?relieve=0 lo apaga.
 */
export function ponerRelieve(ctx: GameContext, mat: PBRMaterial, malla?: Mesh): void {
  if (new URLSearchParams(location.search).get("relieve") === "0") return;
  const uv = malla?.getVerticesData(VertexBuffer.UVKind), pos = malla?.getVerticesData(VertexBuffer.PositionKind);
  const grano = mat.detailMap.texture as Texture | null;
  if (!malla || !uv || !pos || !grano) return;
  // ¿hacia dónde crecen U y V en el mundo? (la exportación de Blender puede invertir una de las dos)
  const w = malla.computeWorldMatrix(true).m, n = pos.length / 3;
  let sx = 0, sz = 0, su = 0, sv = 0, xu = 0, zv = 0;
  const X = (i: number): number => pos[i * 3] * w[0] + pos[i * 3 + 1] * w[4] + pos[i * 3 + 2] * w[8], Z = (i: number): number => pos[i * 3] * w[2] + pos[i * 3 + 1] * w[6] + pos[i * 3 + 2] * w[10];
  for (let i = 0; i < n; i += 7) { sx += X(i); sz += Z(i); su += uv[i * 2]; sv += uv[i * 2 + 1]; }
  const c = Math.ceil(n / 7);
  for (let i = 0; i < n; i += 7) { xu += (X(i) - sx / c) * (uv[i * 2] - su / c); zv += (Z(i) - sz / c) * (uv[i * 2 + 1] - sv / c); }
  const sol = parseSun(ctx.world.sun.pos).normalize();
  const p = new GlslPlugin(mat, {
    name: "RelieveSuelo",
    uniforms: { uSolT: "vec3" },
    samplers: ["sGrano"],
    fragment: {
      CUSTOM_FRAGMENT_DEFINITIONS: "uniform sampler2D sGrano;",
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        vec4 rG = texture2D(sGrano, vAlbedoUV * ${(grano.uScale).toFixed(1)});
        surfaceAlbedo *= 2.0 * mix(0.5, rG.r, 0.6) * clamp(1.0 + dot(rG.wy * 2.0 - 1.0, uSolT.xy) * uSolT.z, 0.45, 1.5);`
    }
  });
  mat.detailMap.isEnabled = false;
  mat.bumpTexture = null;
  p.textures.set("sGrano", grano);
  ctx.onDispose(() => grano.dispose());
  p.set("uSolT", sol.x * Math.sign(xu || 1), sol.z * Math.sign(zv || 1), 1.5);
}

// Humo de datos del entorno: node scripts/smoke-world.mjs
import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(new URL("../src/data/worlds.generated.json", import.meta.url), "utf8"));
const worlds = Object.values(d.PUB ?? d.worlds ?? d);
const MTN = ["atacamatitan", "arackar", "gonkoken", "stegouros", "aysen"];
let bad = 0;
const fail = (id, m) => { bad++; console.error(`[${id}] ${m}`); };
for (const w of worlds) {
  const id = w.id ?? w.name ?? "?";
  const declared = [...new Set(w.dinos ?? [])].sort();
  const herd = [...new Set((w.herd?.members ?? []).map((m) => m.id))].sort();
  if (JSON.stringify(declared) !== JSON.stringify(herd)) fail(id, `dinos declarados no coinciden con la manada: ${declared.join(",") || "ninguno"} vs ${herd.join(",") || "ninguno"}`);
  if (!w.fog || typeof w.fog.density !== "number" || !/^#/.test(w.fog.color)) fail(id, "fog inválida");
  if (w.terrain && !(w.terrain.height || w.terrain.hm || w.terrain.map || Object.keys(w.terrain).length)) fail(id, "terrain vacío");
  (w.rivers || []).forEach((r, i) => { if (!Array.isArray(r.pts) || r.pts.length < 2 || !(r.w > 0)) fail(id, `río ${i}`); });
  (w.lagoons || []).forEach((l, i) => { if (!(l.rx > 0 && l.rz > 0)) fail(id, `laguna ${i}`); });
  if (w.forest && !MTN.includes(w.forest)) console.warn(`[${id}] forest '${w.forest}' sin montañas MTN`);
  if (w.panorama && !w.sky3d && !w.panoRot && w.panoRot !== 0) console.warn(`[${id}] panorama plano`);
}
console.log(`${worlds.length} mundos revisados, ${bad} errores`);
process.exit(bad ? 1 : 0);

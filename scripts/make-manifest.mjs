// Genera dist/assets.json: lista de modelos, imágenes y librerías con su huella, para que el botón Actualizar los descargue con progreso.
import { readdirSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";

const dist = process.argv[2] ?? "dist";
const build = Number(process.argv[3] ?? 0) || 0;
const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else files.push({ u: relative(dist, p).split("\\").join("/"), s: statSync(p).size, h: createHash("sha1").update(readFileSync(p)).digest("hex").slice(0, 10) });
  }
};
for (const sub of ["models", "img", "lib", "audio"]) { try { walk(join(dist, sub)); } catch { /* carpeta ausente */ } }
writeFileSync(join(dist, "assets.json"), JSON.stringify({ build, files }));
console.log(`assets.json: ${files.length} archivos, ${(files.reduce((a, f) => a + f.s, 0) / 1048576).toFixed(0)} MB`);

// Convierte cada .glb de una carpeta a glTF en texto (.gltf.json) con sus datos embebidos.
// Uso: node scripts/glb-a-gltf-json.mjs dist/models
import { readFileSync, writeFileSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const file of walk(process.argv[2]).filter((f) => f.endsWith(".glb"))) {
  const b = readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error("No es GLB: " + file);
  let off = 12, json = null, bin = null;
  while (off < b.length) {
    const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4), chunk = b.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString("utf8")); else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (bin && json.buffers?.[0]) { json.buffers[0].uri = "data:application/octet-stream;base64," + bin.toString("base64"); }
  writeFileSync(file.replace(/\.glb$/, ".gltf.json"), JSON.stringify(json));
  unlinkSync(file);
}

// Extrae los datos de mundos y dinosaurios del main.js original (A-Frame) a JSON.
// Uso: node scripts/extract-config.mjs <ruta/main.js> <salida.json>
import fs from "node:fs";
import vm from "node:vm";

const [src, out] = process.argv.slice(2);
const lines = fs.readFileSync(src, "utf8").split(/\r?\n/);
const start = lines.findIndex((l) => l.startsWith("const ALL_DINOS"));
const end = lines.findIndex((l) => l.startsWith("const WORLD_KEY"));
const code = lines.slice(start, end).join("\n") + "\n;({ ALL_DINOS, WORLDS, PUB, QUAL, QK, GROUND_HUMID, TXD, PS })";

const sandbox = {
  URLSearchParams,
  location: { search: "" },
  localStorage: { getItem: () => null },
  navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
};
const result = vm.runInNewContext(code, sandbox);
fs.writeFileSync(out, JSON.stringify(result, null, 1));
console.log("mundos:", Object.keys(result.PUB), "legacy:", Object.keys(result.WORLDS));

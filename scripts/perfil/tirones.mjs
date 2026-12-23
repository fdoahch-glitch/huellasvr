// Serie de tiempos de cuadro con el bucle real del juego (sin congelar), caminando, para ver tirones (picos), no el promedio.
// Uso: node scripts/perfil/tirones.mjs [url-base] [mundo] [calidad] [segundos] [ancho] [alto] [salida.json]
import { chromium } from "playwright";
import { existsSync, writeFileSync } from "node:fs";
const [base = "http://127.0.0.1:4175", mundo = "atacamatitan", calidad = "media", seg = "30", w = "480", h = "270", salida = `/tmp/tirones-${mundo}-${calidad}.json`] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined), args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
await page.goto(`${base}/?mundo=${mundo}&q=${calidad}&fps=60`);
await page.waitForFunction(() => document.querySelector("#loadtext")?.textContent === "¡Listo!", null, { timeout: 300000 });
await page.locator("#btnExplore").click();
await page.waitForFunction(() => { const c = window.huellasVR?.ctx; return c && c.scene.getFrameId() > 30 && c.dinos.length > 0; }, null, { timeout: 120000 });
await page.evaluate(() => {
  window.__dts = []; window.__long = [];
  const c = window.huellasVR.ctx; let last = performance.now();
  c.scene.onBeforeRenderObservable.add(() => { const t = performance.now(); window.__dts.push([+(t - last).toFixed(1), +(t / 1000).toFixed(2)]); last = t; });
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([+(e.startTime / 1000).toFixed(2), Math.round(e.duration)]))).observe({ entryTypes: ["longtask"] }); } catch {}
});
await page.keyboard.down("w");
await page.waitForTimeout(+seg * 1000);
await page.keyboard.up("w");
const r = await page.evaluate(() => {
  const d = window.__dts.slice(5), v = d.map((x) => x[0]).sort((a, b) => a - b), n = v.length, q = (p) => v[Math.min(n - 1, Math.floor(n * p))];
  const med = q(0.5);
  const picos = d.filter((x) => x[0] > Math.max(med * 2, 33)).map((x) => x);
  const ctx = window.huellasVR.ctx;
  return { cuadros: n, medianaMs: med, p95: q(0.95), p99: q(0.99), max: v[n - 1], tardios2x: picos.length, picos: picos.slice(0, 40), longtasks: window.__long.slice(0, 40), gob: { escala: ctx.engine.getHardwareScalingLevel() } };
});
console.log(JSON.stringify(r));
writeFileSync(salida, JSON.stringify(r, null, 1));
await browser.close();

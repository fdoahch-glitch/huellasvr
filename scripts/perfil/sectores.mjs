// Comprueba que las montañas se reparten en sectores y que, mirando en una dirección, solo se dibuja una parte.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
const base = process.argv[2] ?? "http://127.0.0.1:4175", mundo = process.argv[3] ?? "atacamatitan";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined), args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 400, height: 225 } });
page.on("console", (m) => { if (/montañas/.test(m.text())) console.log("log:", m.text()); });
await page.goto(`${base}/?mundo=${mundo}&q=media`);
await page.waitForFunction(() => document.querySelector("#loadtext")?.textContent === "¡Listo!", null, { timeout: 300000 });
await page.locator("#btnExplore").click();
await page.waitForFunction(() => { const c = window.huellasVR?.ctx; return c && c.scene.getFrameId() > 30 && c.dinos.length > 0; }, null, { timeout: 120000 });
const r = await page.evaluate(() => {
  const ctx = window.huellasVR.ctx, s = ctx.scene, eng = ctx.engine; eng.stopRenderLoop();
  const m = s.getMeshByName("montanas"); const out = { subMallas: m.subMeshes.length, indicesTotales: m.getTotalIndices(), recibeSombra: m.receiveShadows, porDireccion: [] };
  for (let k = 0; k < 8; k++) {
    ctx.rig.rotation.y = (k * Math.PI) / 4; s.render();
    const vis = m.subMeshes.filter((sm) => sm.isInFrustum(s._frustumPlanes));
    out.porDireccion.push({ grados: k * 45, subMallasVisibles: vis.length, trianguloDibujados: Math.round(vis.reduce((t, sm) => t + sm.indexCount, 0) / 3) });
  }
  return out;
});
console.log(JSON.stringify(r));
await browser.close();

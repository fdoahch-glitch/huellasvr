// A/B en la misma página: montañas enteras y recibiendo sombra (antes) contra montañas en sectores y sin sombra (después).
// Mide ms por cuadro en SwiftShader mirando en 4 direcciones. Es un proxy de CPU/vértices, no de la GPU Mali del celular.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
const base = process.argv[2] ?? "http://127.0.0.1:4175", mundo = process.argv[3] ?? "atacamatitan", cal = process.argv[4] ?? "media";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined), args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
await page.goto(`${base}/?mundo=${mundo}&q=${cal}&sectores=0`);
await page.waitForFunction(() => document.querySelector("#loadtext")?.textContent === "¡Listo!", null, { timeout: 300000 });
await page.locator("#btnExplore").click();
await page.waitForFunction(() => { const c = window.huellasVR?.ctx; return c && c.scene.getFrameId() > 30 && c.dinos.length > 0; }, null, { timeout: 120000 });
await page.waitForTimeout(2000);
const r = await page.evaluate(async () => {
  const { partirEnSectores } = await import("/src/game/world/sectores.ts");
  const ctx = window.huellasVR.ctx, s = ctx.scene, eng = ctx.engine, gl = eng._gl; eng.stopRenderLoop();
  const m = s.getMeshByName("montanas"), px = new Uint8Array(4);
  const t = (n = 8) => { for (let i = 0; i < 2; i++) { s.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } const a = []; for (let i = 0; i < n; i++) { const t0 = performance.now(); s.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); a.push(performance.now() - t0); } a.sort((x, y) => x - y); return a[n >> 1]; };
  const dirs = [0, 90, 180, 270], antes = {}, desp = {};
  m.receiveShadows = true;
  for (const d of dirs) { ctx.rig.rotation.y = (d * Math.PI) / 180; antes[d] = t(); }
  const indicesAntes = m.getTotalIndices();
  m.receiveShadows = false; const n = partirEnSectores(m, 16);
  for (const d of dirs) { ctx.rig.rotation.y = (d * Math.PI) / 180; desp[d] = t(); }
  // repite "antes" a posteriori no es posible (ya partido); se repite "después" para ver la deriva
  const desp2 = {}; for (const d of dirs) { ctx.rig.rotation.y = (d * Math.PI) / 180; desp2[d] = t(); }
  const vis = {}; for (const d of dirs) { ctx.rig.rotation.y = (d * Math.PI) / 180; s.render(); vis[d] = Math.round(m.subMeshes.filter((sm) => sm.isInFrustum(s._frustumPlanes)).reduce((a, sm) => a + sm.indexCount, 0) / 3); }
  return { subMallas: n, trianguloTotales: indicesAntes / 3, trianguloVisiblesPorDireccion: vis, msAntes: antes, msDespues: desp, msDespuesRepetido: desp2 };
});
console.log(JSON.stringify(r));
await browser.close();

// Perfilado de cuadros con GPU emulada (SwiftShader) o la GPU real si existe.
// Uso: node scripts/perfil/perfil.mjs [url-base] [mundo] [calidad] [salida.json]
// Mide ms/cuadro con y sin cada grupo de mallas. En SwiftShader el valor absoluto NO es el del celular,
// pero la proporción entre grupos (relleno de píxeles vs vértices vs llamadas) sí orienta dónde está el costo.
import { chromium } from "playwright";
import { existsSync, writeFileSync } from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:4175";
const mundo = process.argv[3] ?? "atacamatitan";
const calidad = process.argv[4] ?? "media";
const salida = process.argv[5] ?? `/tmp/perfil-${mundo}-${calidad}.json`;
const W = 640, H = 360;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined), args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on("pageerror", (e) => console.error("pageerror", e.message));
await page.goto(`${base}/?mundo=${mundo}&q=${calidad}&debug=1`);
await page.waitForFunction(() => document.querySelector("#loadtext")?.textContent === "¡Listo!", null, { timeout: 300000 });
await page.locator("#btnExplore").click();
await page.waitForFunction(() => { const c = window.huellasVR?.ctx; return c && c.scene.getFrameId() > 30 && c.dinos.length > 0; }, null, { timeout: 120000 });
await page.waitForTimeout(3000);

const res = await page.evaluate(async ({ W, H }) => {
  const ctx = window.huellasVR.ctx, s = ctx.scene, eng = ctx.engine;
  const gl = eng._gl;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "?";
  // Congela el bucle del juego y mide render() a mano para que el costo sea el del cuadro y no el de la espera de vsync.
  eng.stopRenderLoop();
  const px = new Uint8Array(4);
  const una = (n) => {
    const ts = [];
    for (let i = 0; i < n; i++) { const t = performance.now(); s.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ts.push(performance.now() - t); }
    ts.sort((a, b) => a - b);
    return ts[n >> 1];
  };
  const medir = (n = 24) => {
    for (let i = 0; i < 3; i++) { s.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    return { med: +una(n).toFixed(1) };
  };
  // Sándwich: base - variante - base. La deriva del equipo (calentamiento, otros procesos) se promedia con las dos bases.
  const sandwich = (apagar, encender, n = 10) => {
    const b1 = medir(n).med; apagar(); const v = medir(n).med; encender(); const b2 = medir(n).med;
    const base = (b1 + b2) / 2;
    return { base: +base.toFixed(1), variante: v, ahorroMs: +(base - v).toFixed(1), ahorroPct: +(((base - v) / base) * 100).toFixed(1) };
  };
  const grupos = (re) => s.meshes.filter((m) => re.test(m.name) || re.test(m.material?.name ?? ""));
  const pruebas = {
    montanas: grupos(/^montanas$|mountain|^hill|volcano/i),
    terreno: s.meshes.filter((m) => /terreno|terrain/i.test(m.name) && !/^fx:/.test(m.name)),
    arboles: grupos(/^(hojas|corteza)$/),
    rocas: grupos(/^roca/),
    agua: grupos(/^agua|^ribbon/),
    cielo: s.meshes.filter((m) => /sky|cloud|^ray|motes/i.test(m.name) || /sky|cloud|ray|motes/i.test(m.material?.name ?? "")),
    fx: grupos(/^fx:/)
  };
  const dinos = ctx.dinos.map((d) => d.root);
  const out = { gpu, viewport: `${eng.getRenderWidth()}x${eng.getRenderHeight()}`, calidad: ctx.quality.name, mundo: ctx.worldKey };
  out.base = medir();
  const act = s.getActiveMeshes(); let tris = 0; act.forEach((m) => { tris += (m.getTotalIndices?.() ?? 0) / 3; });
  out.escena = { mallasActivas: act.length, triangulosActivos: Math.round(tris), mallasTotal: s.meshes.length, materiales: s.materials.length };
  // Llamadas de dibujo del cuadro
  let dc = 0; const orig = gl.drawElements.bind(gl), orig2 = gl.drawElementsInstanced.bind(gl), orig3 = gl.drawArrays.bind(gl);
  gl.drawElements = (...a) => { dc++; return orig(...a); }; gl.drawElementsInstanced = (...a) => { dc++; return orig2(...a); }; gl.drawArrays = (...a) => { dc++; return orig3(...a); };
  s.render(); out.escena.llamadasDibujo = dc; gl.drawElements = orig; gl.drawElementsInstanced = orig2; gl.drawArrays = orig3;
  out.sin = {};
  for (const [k, lista] of Object.entries(pruebas)) {
    const en = lista.map((m) => m.isEnabled(false));
    out.sin[k] = { mallas: lista.length, ...sandwich(() => lista.forEach((m) => m.setEnabled(false)), () => lista.forEach((m, i) => m.setEnabled(en[i]))) };
  }
  out.sin.dinos = sandwich(() => dinos.forEach((n) => n.setEnabled(false)), () => dinos.forEach((n) => n.setEnabled(true)));
  const sh = s.lights.filter((l) => l.getShadowGenerator?.());
  out.sin.sombras = sandwich(() => sh.forEach((l) => { l.shadowEnabled = false; }), () => sh.forEach((l) => { l.shadowEnabled = true; }));
  const mon = pruebas.montanas.filter((m) => m.receiveShadows);
  out.sin.montanasSinRecibirSombra = { mallas: mon.length, ...sandwich(() => mon.forEach((m) => { m.receiveShadows = false; }), () => mon.forEach((m) => { m.receiveShadows = true; })) };
  const e0 = eng.getHardwareScalingLevel();
  out.sin.mitadResolucionLineal = sandwich(() => { eng.setHardwareScalingLevel(e0 * 2); eng.resize(); }, () => { eng.setHardwareScalingLevel(e0); eng.resize(); });
  return out;
}, { W, H });
console.log(JSON.stringify(res, null, 1));
writeFileSync(salida, JSON.stringify(res, null, 1));
await browser.close();

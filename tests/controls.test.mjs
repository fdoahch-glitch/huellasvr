import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("primera persona: teclado WASD/flechas, arrastrar para mirar y caminar dentro de 60 m", async () => {
  const source = await readFile(new URL("../src/controls/WorldControls.ts", import.meta.url), "utf8");
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "a:", "d:", "w:", "s:"]) {
    assert.ok(source.includes(key), "Falta el control de teclado " + key);
  }
  assert.ok(source.includes("new UniversalCamera("), "La cámara debe ser en primera persona");
  assert.ok(source.includes("walkRadius ?? 30"), "El área caminable es de radio 30 m");
  assert.ok(source.includes("options.groundHeight(x, z) + eye"), "La cámara sigue el relieve");
  assert.ok(source.includes("dwellSeconds ?? 3"), "Mirar el suelo 3 s para caminar");
  assert.match(source, /scene\.pickWithRay\(ray, \(m\) => [^\n]*options\.hotspot/, "La mirada busca los objetos activables");
  assert.match(source, /groundAlong\(ray\.origin, ray\.direction, 60\)/, "La mirada encuentra el suelo avanzando por el rayo sobre la altura del terreno");
});

test("Cardboard: estéreo lado a lado, orientación calibrada y aviso de sensores, sin WebXR", async () => {
  const source = await readFile(new URL("../src/controls/WorldControls.ts", import.meta.url), "utf8");
  assert.ok(source.includes("Camera.RIG_MODE_STEREOSCOPIC_SIDEBYSIDE_PARALLEL"));
  assert.ok(source.includes('window.addEventListener("deviceorientation"'));
  assert.ok(source.includes("requestPermission"));
  assert.ok(source.includes("isUsableOrientation(event.alpha, event.beta, event.gamma)"));
  assert.ok(source.includes("yawOffset = camera.rotation.y - yawOf(lastOrientation)"));
  assert.ok(source.includes("camera.setCameraRigMode(Camera.RIG_MODE_NONE, {})"));
  assert.ok(source.includes('cardboardButton.textContent = "Salir del casco"'));
  assert.ok(!source.includes("WebXRDefaultExperience"));
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="cardboard-button"'));
  assert.ok(html.includes('id="sensor-message"'));
  assert.ok(html.includes("Sensores de movimiento"));
});

test("la orientación del celular se traduce bien a la cámara de Babylon", async () => {
  const { deviceQuaternion, forwardOf, yawOf, withYawOffset, isUsableOrientation } = await import("../src/controls/orientation.ts");
  const f = (a, b, g, s) => forwardOf(deviceQuaternion(a, b, g, s)).map((v) => Math.round(v * 100) / 100 + 0);
  assert.deepEqual(f(0, 90, 0, 0), [0, 0, 1], "celular vertical: mira al frente");
  assert.deepEqual(f(90, 90, 0, 0), [-1, 0, 0], "girar a la izquierda: mira a la izquierda");
  assert.ok(f(0, 120, 0, 0)[1] > 0.4, "inclinar hacia atrás: mira arriba");
  assert.deepEqual(f(0, 0, 0, 0), [0, -1, 0], "acostado: mira al suelo");
  assert.ok(Math.abs(f(0, 0, -90, 90)[1]) < 0.01, "horizontal a 90°: mira al horizonte");
  assert.ok(Math.abs(yawOf(withYawOffset(deviceQuaternion(0, 90, 0, 0), 1)) - 1) < 1e-6, "la calibración fija hacia dónde se mira al entrar");
  assert.equal(isUsableOrientation(null, null, null), false, "sensor bloqueado (null) no se usa");
  assert.equal(isUsableOrientation(0, 0, 0), false, "sensor bloqueado (ceros) no se usa");
  assert.equal(isUsableOrientation(10, 80, 2), true);
});

test("los botones táctiles se liberan al salir del mundo", async () => {
  const source = await readFile(new URL("../src/controls/WorldControls.ts", import.meta.url), "utf8");
  assert.ok(source.includes('querySelectorAll<HTMLElement>("[data-control]")'));
  for (const ev of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) assert.ok(source.includes(ev));
  assert.ok(source.includes("const touchHandlers = new Map"));
  assert.ok(source.includes('button.removeEventListener("pointerdown", handlers.pointerdown)'));
  assert.ok(source.includes('button.removeEventListener("pointercancel", handlers.pointercancel)'));
  assert.ok(source.includes("camera.dispose()"));
  const main = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.ok(main.includes("worldControls?.dispose()"));
  assert.ok(main.includes("setupWorldControls(worldScene, canvas, status, {"));
  assert.ok(main.includes("if (requestId !== worldLoadSequence) return;"));
  assert.ok(main.includes("disposeWorld(false)"));
});

test("los hitos del escenario siguen siendo seleccionables en el modo de navegador", async () => {
  const world = await readFile(new URL("../src/worlds/common/ProceduralWorld.ts", import.meta.url), "utf8");
  const main = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.ok(world.includes("mesh.isPickable = true"));
  assert.ok(main.includes("PointerEventTypes.POINTERPICK"));
  assert.ok(main.includes("metadata.poiId"));
  assert.ok(main.includes("definition.landmarks.find"));
});

test("la medición usa frame-times, estabilización y restaura controles incluso ante error", async () => {
  const main = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.ok(main.includes("const warmupMs = 2000"));
  assert.ok(main.includes("const measurementMs = 10000"));
  assert.ok(main.includes("measuredScene.onBeforeRenderObservable.add"));
  assert.ok(main.includes("measuredEngine.getDeltaTime()"));
  assert.ok(main.includes("finally {"));
  assert.ok(main.includes("performanceMeasuring = false"));
  assert.ok(main.includes("CPU, GPU time, VRAM y memoria física"));
  assert.ok(!main.includes("engine.getFps()"));
});

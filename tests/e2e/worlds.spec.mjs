import { test, expect } from "@playwright/test";

test("abre, renderiza y permite salir de los cinco mundos con WebGL2", async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("[navegador]", m.text().slice(0, 300)); });
  page.on("pageerror", (e) => console.log("[error de página]", e.message.slice(0, 300)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?q=baja&texturas=rgba");
  await expect(page.locator("#home")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("selector-desktop.png"), fullPage: true });

  const worlds = [
    ["Cuenca de Tolar", "Atacamatitan chilensis"],
    ["Cuenca de Hornitos", "Arackar licanantay"],
    ["Cuenca de Toqui", "Chilesaurus diegosuarezi"],
    ["Llanura de Dorotea", "Gonkoken nanoi"],
    ["Canal de Dorotea", "Stegouros elengassen"]
  ];

  for (const [title, species] of worlds) {
    await page.locator(".world-card").filter({ hasText: title }).click();
    await expect(page.locator("#world-title")).toHaveText(title);
    await expect(page.locator("#world-subtitle")).toContainText(species);
    await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
    await expect(page.locator("#cardboard-button")).toBeVisible();
    await expect(page.locator("#touch-controls")).toBeAttached();
    await page.locator("#world-canvas").focus();
    const cameraBeforeKeyboard = await page.evaluate(() => window.__HUELLAS_TEST_CAMERA__?.());
    expect(cameraBeforeKeyboard).toBeTruthy();
    expect(cameraBeforeKeyboard.y - cameraBeforeKeyboard.ground).toBeCloseTo(1.6, 1);
    await page.keyboard.down("ArrowLeft");
    await page.waitForTimeout(150);
    await page.keyboard.up("ArrowLeft");
    const cameraAfterKeyboard = await page.evaluate(() => window.__HUELLAS_TEST_CAMERA__?.());
    console.log("[teclado]", title, JSON.stringify({ antes: cameraBeforeKeyboard, despues: cameraAfterKeyboard, foco: await page.evaluate(() => document.activeElement?.tagName + "#" + document.activeElement?.id) }));
    expect(cameraAfterKeyboard.yaw).toBeLessThan(cameraBeforeKeyboard.yaw);
    await page.keyboard.down("w");
    await page.waitForTimeout(500);
    await page.keyboard.up("w");
    const cameraAfterWalk = await page.evaluate(() => window.__HUELLAS_TEST_CAMERA__?.());
    expect(Math.hypot(cameraAfterWalk.x - cameraBeforeKeyboard.x, cameraAfterWalk.z - cameraBeforeKeyboard.z)).toBeGreaterThan(0.3);
    expect(cameraAfterWalk.y - cameraAfterWalk.ground).toBeCloseTo(1.6, 1);
    await page.locator("#reset-camera").click();
    const cameraAfterReset = await page.evaluate(() => window.__HUELLAS_TEST_CAMERA__?.());
    expect(cameraAfterReset.x).toBeCloseTo(cameraBeforeKeyboard.x, 3);
    expect(cameraAfterReset.z).toBeCloseTo(cameraBeforeKeyboard.z, 3);
    expect(cameraAfterReset.yaw).toBeCloseTo(cameraBeforeKeyboard.yaw, 3);

    await expect(page.locator("#render-status")).toContainText("manada de");
    const herdCount = await page.evaluate(() => window.__HUELLAS_TEST_HERD__?.().count ?? 0);
    expect(herdCount).toBeGreaterThan(3);
    const timeButton = page.locator("#time-button");
    const firstTime = await timeButton.textContent();
    await timeButton.click();
    await expect(timeButton).not.toHaveText(firstTime ?? "");
    const rainButton = page.locator("#rain-button");
    await rainButton.click();
    await expect(rainButton).toHaveAttribute("aria-pressed", "true");
    await rainButton.click();
    await expect(rainButton).toHaveAttribute("aria-pressed", "false");

    const canvas = page.locator("#world-canvas");
    await expect(canvas).toBeVisible();
    const dimensions = await canvas.evaluate((element) => ({
      width: element.clientWidth,
      height: element.clientHeight,
      hasWebGL2: Boolean(element.getContext("webgl2"))
    }));
    expect(dimensions.width).toBeGreaterThan(0);
    expect(dimensions.height).toBeGreaterThan(0);
    expect(dimensions.hasWebGL2).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(title.toLowerCase().replaceAll(" ", "-") + ".png") });

    await page.locator("#back-button").click();
    await expect(page.locator("#home")).toBeVisible();
  }

  expect(pageErrors).toEqual([]);
});

test("el selector y el HUD caben en una pantalla móvil", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  page.on("console", (m) => { if (m.type() === "error") console.log("[navegador móvil]", m.text().slice(0, 300)); });
  page.on("pageerror", (e) => console.log("[error de página móvil]", e.message.slice(0, 300)));
  await page.goto("/?q=baja&texturas=rgba");
  await expect(page.locator("#home")).toBeVisible();
  const cards = page.locator(".world-card");
  await expect(cards).toHaveCount(5);

  const homeBounds = await page.locator("#world-list").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  });
  expect(homeBounds.left).toBeGreaterThanOrEqual(0);
  expect(homeBounds.right).toBeLessThanOrEqual(390);
  expect(homeBounds.bottom).toBeLessThanOrEqual(844);
  await page.screenshot({ path: testInfo.outputPath("selector-mobile.png"), fullPage: true });

  await cards.filter({ hasText: "Cuenca de Tolar" }).click();
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  const uiBounds = await page.evaluate(() => {
    const rect = (selector) => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    };
    return {
      topbar: rect(".world-topbar"),
      info: rect("#world-info"),
      animations: rect("#ambience-controls"),
      touch: rect("#touch-controls"),
      controls: rect(".world-controls"),
      viewport: { width: innerWidth, height: innerHeight }
    };
  });
  for (const key of ["topbar", "info", "animations", "touch", "controls"]) {
    expect(uiBounds[key].left).toBeGreaterThanOrEqual(0);
    expect(uiBounds[key].right).toBeLessThanOrEqual(uiBounds.viewport.width);
  }
  expect(uiBounds.info.bottom).toBeLessThan(0.4 * uiBounds.viewport.height);
  expect(uiBounds.info.bottom).toBeLessThan(uiBounds.animations.top);
  await expect(page.locator("#touch-controls")).toBeVisible();
  await expect(page.locator("#touch-controls [data-control]")).toHaveCount(4);
  const cameraBefore = await page.evaluate(() => window.__HUELLAS_TEST_CAMERA__());
  const forwardButton = page.locator("#touch-controls [data-control=up]");
  const fb = await forwardButton.boundingBox();
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down(); await page.waitForTimeout(500); await page.mouse.up();
  const cameraAfter = await page.evaluate(() => window.__HUELLAS_TEST_CAMERA__());
  expect(Math.hypot(cameraAfter.x - cameraBefore.x, cameraAfter.z - cameraBefore.z)).toBeGreaterThan(0.3);
  expect(uiBounds.controls.bottom).toBeLessThanOrEqual(uiBounds.viewport.height);
  await page.screenshot({ path: testInfo.outputPath("mundo-movil.png") });
});

test("mantiene la exploración normal si el navegador no ofrece giroscopio", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "DeviceOrientationEvent", {
      configurable: true,
      value: undefined
    });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?q=baja&texturas=rgba");
  await page.locator(".world-card").filter({ hasText: "Cuenca de Tolar" }).click();
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  await expect(page.locator("#cardboard-button")).toBeEnabled();
  await page.locator("#cardboard-button").click();
  await expect(page.locator("#render-status")).toContainText("no ofrece sensores de orientación");
  await expect(page.locator("#explorer")).not.toHaveClass(/cardboard-mode/);
  await expect(page.locator("#world-canvas")).toBeVisible();
});


test("libera y reconstruye escenas al cambiar repetidamente de mundo", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?q=baja&texturas=rgba");
  for (const title of ["Cuenca de Tolar", "Cuenca de Hornitos", "Cuenca de Toqui", "Llanura de Dorotea", "Canal de Dorotea", "Cuenca de Tolar"]) {
    await page.locator(".world-card").filter({ hasText: title }).click();
    await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
    await expect(page.locator("#world-canvas")).toHaveCount(1);
    await page.locator("#back-button").click();
    await expect(page.locator("#home")).toBeVisible();
    await expect(page.locator("#explorer")).toHaveClass(/hidden/);
  }
  expect(errors).toEqual([]);
});


test("la última selección de mundo prevalece si se pulsa rápidamente", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/?q=baja&texturas=rgba");
  await page.locator(".world-card").filter({ hasText: "Cuenca de Tolar" }).dispatchEvent("click");
  await page.locator(".world-card").filter({ hasText: "Canal de Dorotea" }).dispatchEvent("click");
  await expect(page.locator("#world-title")).toHaveText("Canal de Dorotea");
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  expect(errors).toEqual([]);
});

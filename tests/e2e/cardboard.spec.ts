import { expect, test } from "@playwright/test";

test("Cardboard mode enables stereo, follows phone orientation and exits cleanly", async ({ page }) => {
  test.setTimeout(300_000);   // el modo casco dibuja dos veces la escena y aquí se renderiza por software
  await page.addInitScript(() => {
    Object.defineProperty(window, "DeviceOrientationEvent", {
      configurable: true,
      value: class extends Event {
        alpha: number | null;
        beta: number | null;
        gamma: number | null;
        constructor(type: string, init: { alpha?: number | null; beta?: number | null; gamma?: number | null } = {}) {
          super(type);
          this.alpha = init.alpha ?? null;
          this.beta = init.beta ?? null;
          this.gamma = init.gamma ?? null;
        }
      }
    });
  });
  await page.addInitScript(() => {
    Object.defineProperty(screen.orientation, "angle", { configurable: true, value: 0 });
  });
  await page.goto("/?q=baja&texturas=rgba");
  await page.locator(".world-card").first().click();
  await expect(page.locator("#explorer")).toBeVisible();
  const button = page.locator("#cardboard-button");
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.locator("#explorer")).toHaveClass(/cardboard-mode/);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(button).toHaveText("Salir del casco");
  await expect.poll(async () => page.evaluate(() => (window as Window & { __HUELLAS_TEST_CAMERA__?: () => { rigCameraCount: number } }).__HUELLAS_TEST_CAMERA__?.().rigCameraCount)).toBe(2);

  await page.evaluate(() => {
    const baseline = new Event("deviceorientation") as DeviceOrientationEvent;
    Object.defineProperties(baseline, { alpha: { value: 40 }, beta: { value: 80 }, gamma: { value: 0 } });
    window.dispatchEvent(baseline);
  });
  await expect(page.locator("#render-status")).toContainText("sensor conectado");
  type Cam = { yaw: number; pitch: number };
  const cam = () => page.evaluate(() => (window as Window & { __HUELLAS_TEST_CAMERA__?: () => Cam }).__HUELLAS_TEST_CAMERA__!());
  const send = (alpha: number, beta: number, gamma = 0) => page.evaluate(([a, b, g]) => {
    const e = new Event("deviceorientation") as DeviceOrientationEvent;
    Object.defineProperties(e, { alpha: { value: a }, beta: { value: b }, gamma: { value: g } });
    window.dispatchEvent(e);
  }, [alpha, beta, gamma]);
  await page.waitForTimeout(150);
  const before = await cam();
  await send(70, 80);
  await expect.poll(async () => Math.abs((await cam()).yaw - before.yaw)).toBeGreaterThan(0.3);
  // mirar arriba: beta mayor
  const level = await cam();
  await send(70, 110);
  await expect.poll(async () => (await cam()).pitch).toBeLessThan(level.pitch - 0.2);

  // En horizontal (90°), inclinar el celular sobre gamma cambia la mirada arriba/abajo.
  await page.evaluate(() => {
    Object.defineProperty(screen.orientation, "angle", { configurable: true, value: 90 });
    window.dispatchEvent(new Event("orientationchange"));
  });
  await send(50, 0, -80);
  await page.waitForTimeout(150);
  const landscape = await cam();
  await send(50, 0, -60);
  await expect.poll(async () => Math.abs((await cam()).pitch - landscape.pitch)).toBeGreaterThan(0.2);

  await button.click();
  await expect(page.locator("#explorer")).not.toHaveClass(/cardboard-mode/);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(button).toHaveText("Modo casco");
});


test("a denied motion permission leaves normal exploration usable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "DeviceOrientationEvent", {
      configurable: true,
      value: Object.assign(class extends Event {}, { requestPermission: async () => "denied" })
    });
  });
  await page.goto("/?q=baja&texturas=rgba");
  await page.locator(".world-card").first().click();
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  const button = page.locator("#cardboard-button");
  await button.click();
  await expect(page.locator("#render-status")).toContainText("Permiso de orientación denegado");
  await expect(page.locator("#explorer")).not.toHaveClass(/cardboard-mode/);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#world-canvas")).toBeVisible();
  await page.locator("#back-button").click();
  await expect(page.locator("#home")).toBeVisible();
});


test("si el sensor está bloqueado aparece el aviso para activarlo y se puede seguir con el dedo", async ({ page }) => {
  await page.goto("/?q=baja&texturas=rgba");
  await page.locator(".world-card").first().click();
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  await page.locator("#cardboard-button").click();
  await page.evaluate(() => { const e = new Event("deviceorientation"); Object.defineProperties(e, { alpha: { value: null }, beta: { value: null }, gamma: { value: null } }); window.dispatchEvent(e); });
  await expect(page.locator("#sensor-message")).toBeVisible({ timeout: 5000 });
  await page.locator("#sensor-skip").click();
  await expect(page.locator("#sensor-message")).toBeHidden();
  await expect(page.locator("#explorer")).not.toHaveClass(/cardboard-mode/);
});

import { expect, test } from "@playwright/test";

type Cam = { x: number; y: number; z: number; yaw: number; pitch: number; ground: number };
const cam = (page: import("@playwright/test").Page) => page.evaluate(() => (window as Window & { __HUELLAS_TEST_CAMERA__?: () => Cam }).__HUELLAS_TEST_CAMERA__!());

test("mirar el suelo 3 segundos lleva al jugador hasta ese punto, sin salir del área de 60 m", async ({ page }) => {
  await page.goto("/?q=baja");
  await page.locator(".world-card").first().click();
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  const before = await cam(page);
  const canvas = page.locator("#world-canvas");
  const box = (await canvas.boundingBox())!;
  // darse vuelta (la manada está delante) y luego arrastrar hacia arriba = mirar hacia abajo, al suelo
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 90, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(3600);
  await expect.poll(async () => { const c = await cam(page); return Math.hypot(c.x - before.x, c.z - before.z); }, { timeout: 8000 }).toBeGreaterThan(1);
  const after = await cam(page);
  expect(Math.hypot(after.x, after.z)).toBeLessThanOrEqual(30.01);
  expect(after.y - after.ground).toBeCloseTo(1.6, 1);
});

test("tocar el suelo hace caminar hasta ahí", async ({ page }) => {
  await page.goto("/");
  await page.locator(".world-card").nth(1).click();
  await expect(page.locator("#render-status")).toContainText("Dinosaurio cargado");
  const before = await cam(page);
  const box = (await page.locator("#world-canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.8);
  await expect.poll(async () => { const c = await cam(page); return Math.hypot(c.x - before.x, c.z - before.z); }, { timeout: 8000 }).toBeGreaterThan(1);
});

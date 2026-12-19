import { expect, test } from "@playwright/test";

const worlds = [
  { key: "portada", dino: null },
  { key: "atacamatitan", dino: "atacamatitan" },
  { key: "arackar", dino: "arackar" },
  { key: "patagonia", dino: "gonkoken" },
  { key: "stegouros", dino: "stegouros" },
  { key: "aysen", dino: "chilesaurus" }
];

for (const world of worlds) {
  test(`mundo ${world.key}: renderiza y carga su dinosaurio`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400 && new URL(response.url()).origin === "http://127.0.0.1:4174") {
        errors.push(`HTTP ${response.status()} ${response.url()}`);
      }
    });

    await page.goto(`/?mundo=${world.key}&q=baja`);
    await expect(page.locator("#loadtext")).toHaveText("¡Listo!", { timeout: 100_000 });

    if (world.key !== "portada") {
      await page.locator("#btnExplore").click();
    }
    await expect(page.locator("#hud")).toBeVisible({ timeout: 10_000 });

    await page.waitForFunction((expectedDino) => {
      const ctx = (window as any).huellasVR?.ctx;
      if (!ctx || ctx.scene.getFrameId() < 10 || ctx.scene.meshes.length < 20) return false;
      return expectedDino === null || ctx.dinos.some((d: { id: string }) => d.id === expectedDino);
    }, world.dino, { timeout: 30_000 });

    const state = await page.evaluate(() => {
      const ctx = (window as any).huellasVR?.ctx;
      return {
        worldKey: ctx?.worldKey,
        frameId: ctx?.scene?.getFrameId?.() ?? 0,
        meshCount: ctx?.scene?.meshes?.length ?? 0,
        canvasWidth: ctx?.canvas?.width ?? 0,
        canvasHeight: ctx?.canvas?.height ?? 0,
        dinoIds: [...new Set((ctx?.dinos ?? []).map((d: { id: string }) => d.id))]
      };
    });

    expect(state.worldKey).toBe(world.key);
    expect(state.frameId).toBeGreaterThan(10);
    expect(state.meshCount).toBeGreaterThan(20);
    expect(state.canvasWidth).toBeGreaterThan(0);
    expect(state.canvasHeight).toBeGreaterThan(0);
    if (world.dino) expect(state.dinoIds).toContain(world.dino);
    expect(errors, errors.join("\\n")).toEqual([]);

    await page.locator("#renderCanvas").screenshot({
      path: testInfo.outputPath(`${world.key}.png`)
    });
  });
}

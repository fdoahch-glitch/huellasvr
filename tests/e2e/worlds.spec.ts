import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const worlds = [
  { key: "portada", dino: null },
  { key: "atacamatitan", dino: "atacamatitan" },
  { key: "arackar", dino: "arackar" },
  { key: "patagonia", dino: "gonkoken" },
  { key: "stegouros", dino: "stegouros" },
  { key: "aysen", dino: "chilesaurus" }
];

for (const world of worlds) {
  test(`mundo ${world.key}: captura línea base y carga su dinosaurio`, async ({ page }, testInfo) => {
    test.setTimeout(420_000);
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
    await expect(page.locator("#loadtext")).toHaveText("¡Listo!", { timeout: 240_000 });

    if (world.key !== "portada") {
      await page.locator("#btnExplore").click();
    }
    await expect(page.locator("#hud")).toBeVisible({ timeout: 10_000 });

    await page.waitForFunction(([expectedDino, minMeshes]) => {
      const ctx = (window as any).huellasVR?.ctx;
      if (!ctx || ctx.scene.getFrameId() < 10 || ctx.scene.meshes.length < (minMeshes as number)) return false;
      return expectedDino === null || ctx.dinos.some((d: { id: string }) => d.id === expectedDino);
    }, [world.dino, world.key === "portada" ? 10 : 20], { timeout: 30_000 });

    // Espera a que el render se estabilice antes de guardar la referencia.
    await page.waitForTimeout(2000);

    const state = await page.evaluate(() => {
      const ctx = (window as any).huellasVR?.ctx;
      const meshes = ctx?.scene?.meshes ?? [];
      const active = ctx?.scene?.getActiveMeshes?.();
      const world = ctx?.world ?? {};
      const totalVertices = meshes.reduce((sum: number, mesh: any) => sum + (mesh.getTotalVertices?.() ?? 0), 0);
      const totalIndices = meshes.reduce((sum: number, mesh: any) => sum + (mesh.getTotalIndices?.() ?? 0), 0);
      return {
        worldKey: ctx?.worldKey,
        quality: ctx?.quality?.name,
        frameId: ctx?.scene?.getFrameId?.() ?? 0,
        meshCount: meshes.length,
        activeMeshCount: active?.length ?? 0,
        totalVertices,
        totalIndices,
        engineFps: Math.round(ctx?.engine?.getFps?.() ?? 0),
        hardwareScalingLevel: ctx?.engine?.getHardwareScalingLevel?.() ?? null,
        canvasWidth: ctx?.canvas?.width ?? 0,
        canvasHeight: ctx?.canvas?.height ?? 0,
        viewportWidth: ctx?.canvas?.clientWidth ?? 0,
        viewportHeight: ctx?.canvas?.clientHeight ?? 0,
        devicePixelRatio: window.devicePixelRatio,
        cameraPosition: ctx?.camera?.position?.asArray?.() ?? null,
        playerPosition: ctx?.playerPosition?.()?.asArray?.() ?? null,
        dinoIds: [...new Set((ctx?.dinos ?? []).map((d: { id: string }) => d.id))],
        configuredDinoCount: world.herd?.members?.reduce((n: number, m: any) => n + (m.n ?? m.sizes?.length ?? 0), 0) ?? 0,
        declaredAssetCount: world.assets?.length ?? 0,
        forest: world.forest ?? null,
        forestN: world.forestN ?? null,
        riverCount: world.rivers?.length ?? 0,
        lagoonCount: world.lagoons?.length ?? 0,
        barCount: world.bars?.length ?? 0,
        panorama: world.panorama ?? null,
        terrainHeight: world.terrain?.height ?? null,
        terrainColor: world.terrain?.color ?? null,
        testRenderer: "GitHub Actions Chromium + SwiftShader (software WebGL2; not a physical-device benchmark)"
      };
    });

    expect(state.worldKey).toBe(world.key);
    expect(state.frameId).toBeGreaterThan(10);
    expect(state.meshCount).toBeGreaterThan(world.key === "portada" ? 10 : 20);
    expect(state.canvasWidth).toBeGreaterThan(0);
    expect(state.canvasHeight).toBeGreaterThan(0);
    expect(state.totalVertices).toBeGreaterThan(0);
    if (world.dino) expect(state.dinoIds).toContain(world.dino);
    expect(errors, errors.join("\\n")).toEqual([]);

    const screenshotPath = testInfo.outputPath(`${world.key}.png`);
    const metricsPath = testInfo.outputPath(`${world.key}.baseline.json`);
    mkdirSync(dirname(screenshotPath), { recursive: true });
    await page.locator("#renderCanvas").screenshot({ path: screenshotPath });
    writeFileSync(metricsPath, JSON.stringify({
      schemaVersion: 1,
      capturedAt: new Date().toISOString(),
      world: world.key,
      screenshot: `${world.key}.png`,
      metrics: state,
      consoleErrors: errors
    }, null, 2));
  });
}

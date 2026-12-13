import { expect, test } from "@playwright/test";

const worlds = ["portada", "atacamatitan", "arackar", "patagonia", "stegouros", "aysen"];

for (const world of worlds) {
  test(`mundo ${world} carga sin errores`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`/?mundo=${world}&q=baja`);
    await expect(page.locator("#loadtext")).toHaveText("¡Listo!", { timeout: 100_000 });
    expect(errors).toEqual([]);
  });
}

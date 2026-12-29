import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Waits for the page to be still, then records everything that animates. */
const record = async (page: Page) => {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.getAnimations().length);
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const frame = () => {
      for (const animation of document.getAnimations()) {
        const { pseudoElement } = animation.effect as KeyframeEffect;
        seen.add(
          animation instanceof CSSTransition
            ? `transition: ${animation.transitionProperty}`
            : (pseudoElement ?? "element"),
        );
      }
      requestAnimationFrame(frame);
    };
    frame();
  });
};
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);

async function expectOneCrossfade(page: Page) {
  await expect(page.locator("html:not(.theme-changing)")).toBeAttached();
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
  expect(seen).toContain("::view-transition-new(root)");
  // The theme picker's thumb may slide. Nothing else may move or fade by itself.
  expect(
    seen.filter((name) => !name.endsWith("(root)") && name !== "transition: transform"),
  ).toEqual([]);
}

for (const path of ["options/index.html?tab=general", "sidepanel/index.html", "welcome/index.html"])
  test(`${path} changes theme all at once`, async ({ ext }) => {
    await ext.settings({ theme: "light" });
    const page = await ext.open(`src/${path}`);
    await expect(page.locator("#root > *").first()).toBeVisible();
    expect(await theme(page)).toBe("light");

    await record(page);
    await ext.settings({ theme: "dark" });
    await expect.poll(() => theme(page)).toBe("dark");
    await expectOneCrossfade(page);

    await page.emulateMedia({ colorScheme: "dark" });
    await ext.settings({ theme: "system" });
    await record(page);
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => theme(page)).toBe("light");
    await expectOneCrossfade(page);
  });

test("changing theme quickly ends on the last choice", async ({ ext }) => {
  const page = await ext.open("src/options/index.html?tab=general");
  for (const name of ["Dark", "Light", "Dark"])
    await page
      .getByRole("radio", { name, exact: true })
      .evaluate((e) => (e as HTMLElement).click());
  await expect.poll(() => theme(page)).toBe("dark");
  await expect(page.locator("html:not(.theme-changing)")).toBeAttached();
  await page.reload();
  await expect.poll(() => theme(page)).toBe("dark");
});

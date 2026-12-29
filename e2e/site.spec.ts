import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("the hero demo condenses the article", async ({ page }) => {
  await page.goto("/");
  const count = page.locator("#demo-count");
  const full = parseInt(await count.innerText());
  await page.getByText("One line").click();
  await expect.poll(async () => parseInt(await count.innerText())).toBeLessThan(full / 3);
  await expect(page.locator("#demo-text")).toContainText("glass prisms");
});

for (const [name, file] of [
  ["Privacy Policy", "PRIVACY.md"],
  ["Terms of Service", "TERMS.md"],
])
  test(`the footer opens the ${name}, which matches ${file}`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    // Compared as bare words, since the file has Markdown in it and the page doesn't.
    const words = (text: string) => text.replace(/\]\([^)]*\)/g, "").match(/[\p{L}\d]+/gu);
    const written = await readFile(file, "utf8");
    expect(words(await page.locator("main").innerText())).toEqual(words(written));
    await page.locator(".brand").click();
    await expect(page.locator("#demo-count")).toBeVisible();
  });

for (const [path, width] of ["/", "/privacy.html", "/terms.html"].flatMap((path) =>
  [320, 768, 1440].map((width) => [path, width] as const),
))
  test(`nothing overflows or is missing on ${path} at ${width}px`, async ({ page }) => {
    const missing: string[] = [];
    page.on("response", (response) => {
      if (response.status() >= 400) missing.push(response.url());
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path, { waitUntil: "networkidle" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(missing).toEqual([]);
    for (const link of await page.locator('a[href^="#"]').all())
      await expect(page.locator((await link.getAttribute("href"))!)).toHaveCount(1);
  });

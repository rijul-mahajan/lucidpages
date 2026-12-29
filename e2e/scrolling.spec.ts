import type { Page } from "@playwright/test";
import { expect, ollama, test } from "./fixtures";

/** How far down the last thing a reader can see ends, ignoring boxes with no edge of their own. */
const measure = `window.contentEnd = (root) => {
  const page = root === document.scrollingElement;
  const top = page ? 0 : root.getBoundingClientRect().top;
  const seen = [...root.querySelectorAll("*")]
    .filter((e) => !e.childElementCount || parseFloat(getComputedStyle(e).borderBottomWidth))
    .filter((e) => !e.closest(".sr-only, dialog:not([open]), script"))
    .map((e) => e.getBoundingClientRect())
    .filter((rect) => rect.height > 0);
  return Math.max(0, ...seen.map((rect) => rect.bottom - top + root.scrollTop));
}`;
declare global {
  interface Window {
    contentEnd: (root: Element) => number;
  }
}

/** Everything on screen that scrolls vertically, and how it is set up. */
function scrollers(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement!;
    return [...document.querySelectorAll<HTMLElement>("*")]
      .filter((element) => {
        if (element.scrollHeight <= element.clientHeight || !element.clientHeight) return false;
        if (element === root) return true;
        return /auto|scroll/.test(getComputedStyle(element).overflowY);
      })
      .map((element) => {
        return {
          name: element === root ? "page" : element.className || element.localName,
          // A textarea has no child elements to measure.
          blank:
            element.localName === "textarea"
              ? 0
              : Math.round(element.scrollHeight - window.contentEnd(element)),
          bar: getComputedStyle(element).scrollbarWidth,
        };
      });
  });
}

/** Only `allowed` may scroll, without empty space past its content, using our scrollbar. */
async function expectScrolling(page: Page, allowed: string[], state: string) {
  await page.waitForTimeout(350);
  await page.evaluate(measure);
  const found = await scrollers(page);
  expect
    .soft(
      found.map((f) => f.name),
      `${state}: what scrolls`,
    )
    .toEqual(allowed);
  for (const { name, blank, bar } of found) {
    expect.soft(blank, `${state}: blank space under ${name}`).toBeLessThanOrEqual(40);
    expect.soft(bar, `${state}: scrollbar of ${name}`).toBe("thin");
  }
  expect
    .soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), state)
    .toBe(true);
}

test("the side panel only ever scrolls inside its current view", async ({ ext }) => {
  await ext.settings(ollama("long"));
  const panel = await ext.pressButton(await ext.visit("/Long"));
  await expect(panel.locator(".tools")).toBeVisible();
  await expectScrolling(panel, ["reading"], "new summary");

  await panel.getByRole("textbox").fill("And then?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.locator(".thread li")).toHaveCount(2);
  await expect(panel.getByRole("button", { name: "Send question" })).toBeVisible();
  await expectScrolling(panel, ["reading"], "after a question");

  await panel.getByRole("button", { name: "History", exact: true }).click();
  await expectScrolling(panel, [], "short history");
  await panel.locator(".entry").click();
  await expect(panel.locator(".summary")).toBeVisible();
  await expectScrolling(panel, ["reading"], "opened from history");
  await panel.getByRole("button", { name: "Start over" }).click();
  await expect(panel.getByRole("button", { name: "Summarize", exact: true })).toBeVisible();
  await expectScrolling(panel, [], "home");
  const { width, height } = await panel.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
  }));
  await panel.setViewportSize({ width, height: 260 });
  await expectScrolling(panel, ["home"], "home in a very short panel");
  expect(
    await panel.locator(".kicker").evaluate((e) => (e as HTMLElement).offsetTop),
  ).toBeGreaterThanOrEqual(0);
  await panel.setViewportSize({ width, height });

  await ext.settings(ollama("fast"));
  await ext.visit("/Brief");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".tools")).toBeVisible();
  await expectScrolling(panel, [], "short summary");
  await ext.visit("/short");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expectScrolling(panel, [], "error");

  await ext.worker.evaluate(async () => {
    const many = Array.from({ length: 29 }, (_, i) => ({
      id: `copy-${i}`,
      kind: "page",
      url: `https://a.com/${i}`,
      title: "An earlier page",
      site: "a.com",
      type: "article",
      words: 100,
      updatedAt: i,
      model: "m",
      style: "",
      summary: "What it said.",
      messages: [],
    }));
    await chrome.storage.local.set({ history: many });
  });
  await panel.getByRole("button", { name: "History", exact: true }).click();
  await expect(panel.locator(".entry")).toHaveCount(31);
  await expectScrolling(panel, ["history"], "long history");

  await panel.getByRole("button", { name: "History", exact: true }).click();
  await panel.getByRole("textbox").fill("line\n".repeat(30));
  await expectScrolling(panel, ["textarea"], "long question");
});

/** Bottom padding of the settings and welcome pages. */
const PADDING = 32;

test("settings and welcome scroll only when their content doesn't fit", async ({ ext }) => {
  const page = await ext.open("src/options/index.html");
  await ext.worker.evaluate(async () => {
    const today = new Date().toLocaleDateString("en-CA");
    const day = { summaries: 1, minutesSaved: 9, minutesOriginal: 10, best: 9 };
    const stats = { [today]: { ...day, article: 1, youtube: 0, pdf: 0 } };
    await chrome.storage.local.set({ stats });
  });
  const check = async (state: string) => {
    await page.setViewportSize({ width: 1200, height: 1200 });
    await page.waitForTimeout(600);
    await page.evaluate(measure);
    const end = Math.ceil(await page.evaluate(() => window.contentEnd(document.documentElement)));
    // A window with just enough room, then one a little too short.
    await page.setViewportSize({ width: 1200, height: end + PADDING + 2 });
    await expectScrolling(page, [], `${state}, just enough room`);
    await page.setViewportSize({ width: 1200, height: end - 20 });
    await expectScrolling(page, ["page"], `${state}, too short`);
  };
  const options = page.url();
  for (const [tab, engine] of [
    ["engine", "free"],
    ["engine", "key"],
    ["engine", "device"],
    ["summaries", "free"],
    ["general", "free"],
    ["activity", "free"],
  ] as const) {
    await ext.settings({ engine });
    await page.goto(`${options}?tab=${tab}`);
    await expect(page.locator("main section").first()).toBeVisible();
    await check(`${tab} with ${engine}`);
  }
  await page.goto(options.replace("options/", "welcome/"));
  await expect(page.locator(".welcome > .button")).toBeVisible();
  await check("welcome");
});

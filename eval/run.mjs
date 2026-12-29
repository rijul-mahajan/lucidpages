/**
 * Summarizes real pages with the built extension and writes down every point next to the
 * quote offered for it, to be read and judged by a person.
 *
 *   npm run build && node eval/run.mjs [first] [count] [kind]
 *
 * It keeps one browser profile, so its settings last.
 * To use another model, choose it in that browser's LucidPages settings.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const [first = 0, count = 5, kind] = process.argv.slice(2);
const here = import.meta.dirname;
const dist = resolve(here, "../dist");
const profile = join(here, ".profile");
const pages = Object.entries(JSON.parse(readFileSync(join(here, "pages.json"), "utf8")))
  .flatMap(([group, urls]) => urls.map((url) => ({ group, url })))
  .filter((page) => !kind || page.group === kind)
  .slice(Number(first), Number(first) + Number(count));

const proxy = process.env.HTTPS_PROXY;
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  ...(proxy && { proxy: { server: proxy } }),
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    "--remote-debugging-port=0",
  ],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
await worker.evaluate(async () => {
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({ settings: { ...settings, freeConsent: true } });
  indexedDB.deleteDatabase("lucidpages");
});
const [port] = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n");

async function openPanel() {
  const page = await context.newPage();
  // Too little to read, so that opening the panel here costs no request.
  await page.route("http://empty.example/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Empty</title><p>Nothing.</p>" }),
  );
  await page.goto("http://empty.example/");
  await page.waitForSelector("#lucidpages-root", { state: "attached" });
  const { width, height } = page.viewportSize();
  await page.mouse.click(width - 30, height * 0.78 + 20);
  for (let tries = 0; tries < 20; tries++) {
    await new Promise((done) => setTimeout(done, 300));
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const panel = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().includes("/sidepanel/"));
    if (panel) return panel;
  }
  throw new Error("The side panel didn't open.");
}

async function judge(panel, { group, url }) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForTimeout(1500);
    await panel.locator(".home .page-title").waitFor({ timeout: 8000 });
    const start = Date.now();
    await panel.getByRole("button", { name: "Summarize", exact: true }).click({ timeout: 8000 });
    await panel.locator(".summary, .error").first().waitFor({ timeout: 60_000 });
    const wait = ((Date.now() - start) / 1000).toFixed(1);
    await panel.locator(".tools, .error").first().waitFor({ timeout: 60_000 });
    const failed = await panel.locator(".error").allInnerTexts();
    if (failed.length) return { group, url, error: failed[0] };
    await page.waitForTimeout(700);
    const marked = await page.evaluate(() => CSS.highlights.get("lucidpages")?.size ?? 0);
    const {
      summary,
      proofs = [],
      model,
    } = await worker.evaluate(async () => {
      const wait = (request) =>
        new Promise((resolve) => (request.onsuccess = () => resolve(request.result)));
      const db = await wait(indexedDB.open("lucidpages"));
      const all = await wait(db.transaction("entries").objectStore("entries").getAll());
      db.close();
      return all.sort((a, b) => b.updatedAt - a.updatedAt)[0];
    });
    return { group, url, model, wait, marked, summary, proofs };
  } catch (error) {
    const state = await panel
      .locator("main")
      .innerText()
      .catch(() => "");
    return { group, url, error: `${String(error).split("\n")[0]} Panel: ${state.slice(0, 200)}` };
  } finally {
    await page.close();
  }
}

const results = [];
try {
  const panel = await openPanel();
  for (const page of pages) {
    const result = await judge(panel, page);
    results.push(result);
    const found = result.proofs?.filter((proof) => proof.found).length;
    console.log(
      page.url,
      result.error ??
        `${found}/${result.proofs.length} found, ${result.marked} marked, first words ${result.wait} s`,
    );
  }
} finally {
  await context.close();
}

const text = results.map((result) => {
  if (result.error) return `## ${result.url}\n\nNot summarized: ${result.error}`;
  const points = result.summary.split("\n").flatMap((line, index) => {
    if (!line.trim()) return [];
    const proof = result.proofs.find((entry) => entry.line === index + 1);
    const place = proof?.page
      ? ` (p. ${proof.page})`
      : proof?.seconds
        ? ` (${proof.seconds} s)`
        : "";
    const quote = proof
      ? `${proof.found ? "FOUND" : "MISSING"}${place}: ${proof.quote}`
      : "NO QUOTE";
    return [line, `    ${quote}`, ""];
  });
  return `## ${result.url}\n\n${result.group}, ${result.model}, first words ${result.wait} s, ${result.marked} marked\n\n${points.join("\n")}`;
});
mkdirSync(join(here, "results"), { recursive: true });
const file = join(here, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
writeFileSync(file, `${text.join("\n\n")}\n`);
console.log(file);

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test as base, chromium, expect, type Page, type Worker } from "@playwright/test";
import type { Settings } from "../src/core/settings";
import { startServer } from "./server";

const DIST = resolve("dist");

interface Extension {
  server: Awaited<ReturnType<typeof startServer>>;
  worker: Worker;
  /** Opens a page to read, in the window the side panel belongs to. */
  visit: (path: string) => Promise<Page>;
  /** Opens one of the extension's own pages in a tab. */
  open: (path: string) => Promise<Page>;
  /** Presses the on-page button and returns the real side panel. */
  pressButton: (page: Page) => Promise<Page>;
  panel: () => Promise<Page>;
  settings: (change: Partial<Settings>) => Promise<void>;
}

export const test = base.extend<{ ext: Extension }>({
  ext: async ({}, use) => {
    const server = await startServer();
    const profile = await mkdtemp(join(tmpdir(), "lucidpages-"));
    const context = await chromium.launchPersistentContext(profile, {
      // To try another browser, or the oldest Chrome we support, as CI does.
      ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chromium" }),
      // Playwright hides scrollbars by default, which would hide scrolling bugs too.
      ignoreDefaultArgs: ["--hide-scrollbars"],
      args: [
        "--host-resolver-rules=MAP chromewebstore.google.com ~NOTFOUND",
        "--proxy-bypass-list=chromewebstore.google.com",
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        "--remote-debugging-port=0",
      ],
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    await expect.poll(() => context.pages().some((p) => p.url().includes("welcome"))).toBe(true);
    const id = new URL(worker.url()).host;

    // Playwright doesn't list side panels, but a second connection to the browser does.
    const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
    const panel = async () => {
      let found: Page | undefined;
      await expect(async () => {
        const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        found = browser
          .contexts()
          .flatMap((c) => c.pages())
          .find((p) => p.url().includes("/sidepanel/"));
        expect(found).toBeDefined();
      }).toPass();
      return found!;
    };

    const settings = async (change: Partial<Settings>) => {
      await worker.evaluate(async (next) => {
        const { settings } = await chrome.storage.local.get<{ settings?: object }>("settings");
        await chrome.storage.local.set({ settings: { ...settings, ...next } });
      }, change);
    };
    const useModel = (model: string) => ({
      engine: "key" as const,
      provider: "ollama" as const,
      ollamaUrl: server.url,
      models: { google: "g", openai: "o", anthropic: "a", ollama: model },
    });
    await settings(useModel("fast"));

    await use({
      server,
      worker,
      panel,
      settings,
      visit: async (path) => {
        const page = await context.newPage();
        await page.goto(server.url + path);
        return page;
      },
      open: async (path) => {
        const page = await context.newPage();
        await page.goto(`chrome-extension://${id}/${path}`);
        return page;
      },
      pressButton: async (page) => {
        await page.waitForSelector("#lucidpages-root", { state: "attached" });
        const { width, height } = page.viewportSize()!;
        // Its shadow root is closed, so tests reach it the way people do: by where it is.
        await page.mouse.click(width - 30, height * 0.78 + 20);
        return panel();
      },
    });
    await context.close();
    server.close();
    await rm(profile, { recursive: true, force: true });
  },
});

export const ollama = (model: string) => ({
  models: { google: "g", openai: "o", anthropic: "a", ollama: model },
});
export { expect };

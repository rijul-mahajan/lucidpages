import { expect, ollama, test } from "./fixtures";
import type { Settings } from "../src/core/settings";
import { LAST_WORDS, QUESTIONS, SUMMARY } from "./server";

type Entry = import("../src/core/history").Entry;
/** What is in the extension's database, newest first. */
const stored = <T>(worker: import("@playwright/test").Worker, store: "entries" | "texts") =>
  worker.evaluate(async (name) => {
    if (!(await indexedDB.databases()).length) return [];
    const wait = <R>(request: IDBRequest<R>) =>
      new Promise<R>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await wait(indexedDB.open("lucidpages"));
    const all = await wait(db.transaction(name).objectStore(name).getAll());
    db.close();
    return all;
  }, store) as Promise<T[]>;
const history = async (worker: import("@playwright/test").Worker) =>
  (await stored<Entry>(worker, "entries")).sort((a, b) => b.updatedAt - a.updatedAt);

test("the page button summarizes, and the result can be copied, saved, rewritten and discussed", async ({
  ext,
}) => {
  const page = await ext.visit("/Lighthouses");
  const panel = await ext.pressButton(page);
  await expect(panel.getByRole("heading", { name: "Lighthouses" })).toBeVisible();
  await expect(panel.locator(".summary strong")).toHaveText("they waste less light");
  await expect(panel.locator(".summary li")).toHaveCount(2);
  // The article is sent, without the navigation around it.
  expect(ext.server.requests[0].messages[1].content).toContain("lighthouse keeper");
  expect(ext.server.requests[0].messages[1].content).not.toContain("Home Shop");
  await expect.poll(async () => (await history(ext.worker)).length).toBe(1);

  await panel.getByRole("button", { name: "Copy" }).click();
  await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();

  await panel.getByRole("button", { name: "Save as Markdown" }).click();
  await expect(panel.getByText("Saved to your downloads")).toBeVisible();

  await panel.getByRole("button", { name: "Write again" }).click();
  await expect.poll(() => ext.server.requests.length).toBe(2);

  await panel.getByRole("textbox").fill("Who trims the lamp?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.locator(".thread li").last()).toContainText("Re: Who trims the lamp?");
  const { messages } = ext.server.requests[2];
  expect(messages[0].content).toContain("lighthouse keeper");
  expect(messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual([
    "Who trims the lamp?",
  ]);
  await expect
    .poll(async () => (await history(ext.worker)).map((entry) => entry.messages.length))
    .toEqual([2]);
});

test("a finished summary is reused until its settings change", async ({ ext }) => {
  const page = await ext.visit("/Reuse");
  const panel = await ext.pressButton(page);
  await expect(panel.locator(".tools")).toBeVisible();
  await panel.getByRole("button", { name: "Start over" }).click();
  await expect(panel.getByRole("button", { name: /Open summary from/ })).toBeVisible();
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.getByText(/^Saved/)).toBeVisible();
  expect(ext.server.requests).toHaveLength(1);

  await panel.getByRole("button", { name: "Start over" }).click();
  await panel.getByText("Long", { exact: true }).click();
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect.poll(() => ext.server.requests.length).toBe(2);
  expect(ext.server.requests[1].messages[0].content).toContain("400 to 600");
});

test("stopping keeps what was written, but never at the cost of a finished summary", async ({
  ext,
}) => {
  await ext.settings(ollama("slow"));
  const page = await ext.visit("/Stop");
  const panel = await ext.pressButton(page);
  await expect(panel.locator(".summary")).toContainText("Lenses");
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(panel.locator(".tools")).toBeVisible();
  expect(await panel.locator(".summary").innerText()).not.toContain("Two");

  await ext.settings(ollama("fast"));
  await panel.getByRole("button", { name: "Write again" }).click();
  await expect(panel.locator(".summary li")).toHaveCount(2);
  await ext.settings(ollama("slow"));
  await expect(panel.locator(".tools")).toBeVisible();
  await panel.getByRole("button", { name: "Write again" }).click();
  await expect(panel.locator(".summary")).toContainText("Lenses");
  await expect(panel.locator(".summary li")).toHaveCount(0);
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(panel.locator(".summary li")).toHaveCount(2);
  expect((await history(ext.worker))[0].summary).toBe(SUMMARY);
});

test("a reply cut short says so, and is never taken for a whole one", async ({ ext }) => {
  await ext.settings(ollama("cut"));
  const panel = await ext.pressButton(await ext.visit("/Cut"));
  const warning = panel.getByRole("alert").getByText("This was cut short");
  await expect(warning).toBeVisible();
  await expect(panel.locator(".summary")).toContainText("Lenses beat");
  await expect.poll(async () => (await history(ext.worker))[0]?.partial).toBe(true);

  // Opened again it is still marked, and summarizing starts afresh instead of reusing it.
  await panel.getByRole("button", { name: "Start over" }).click();
  await panel.getByRole("button", { name: /Open summary from/ }).click();
  await expect(panel.getByText("This summary was cut short.")).toBeVisible();
  await panel.getByRole("button", { name: "Start over" }).click();
  await ext.settings(ollama("fast"));
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".summary li")).toHaveCount(2);
  await expect(panel.getByText("cut short")).toHaveCount(0);
  await expect.poll(async () => (await history(ext.worker))[0].partial).toBe(false);

  // A rewrite that is cut short doesn't replace a whole summary.
  await ext.settings(ollama("cut"));
  await panel.getByRole("button", { name: "Write again" }).click();
  await expect(warning).toBeVisible();
  await expect(panel.locator(".summary li")).toHaveCount(2);
  expect((await history(ext.worker))[0].summary).toBe(SUMMARY);

  // Trying an answer again replaces the answer, not the summary.
  await panel.getByRole("textbox").fill("Who trims the lamp each night?");
  await panel.getByRole("textbox").press("Enter");
  const answers = panel.locator('.thread [data-role="assistant"]');
  await expect(answers).toHaveText(/Re: Who trims the la$/);
  await expect(warning).toBeVisible();
  await ext.settings(ollama("fast"));
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(answers).toHaveText(/lamp each night\?$/);
  await expect(answers).toHaveCount(1);
  await expect(warning).toHaveCount(0);
});

test("a selection is summarized on its own and doesn't pass for the page", async ({ ext }) => {
  const page = await ext.visit("/Selection");
  await page.waitForSelector("#lucidpages-root", { state: "attached" });
  const box = (await page.locator("p").first().boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height - 8, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const fonts = () =>
    page.evaluate(() => [...document.fonts].map(({ family, status }) => `${family}: ${status}`));
  // The server's pages forbid all fonts, and the pill's has to load regardless.
  expect(await fonts()).toEqual(["LucidPages Sans: loaded"]);
  // The pill sits under the selection, because there's no room above it.
  const { x, y } = await page.evaluate(() => {
    const rect = getSelection()!.getRangeAt(0).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top > 56 ? rect.top - 28 : rect.bottom + 24 };
  });
  await page.mouse.click(x + 40, y);
  const panel = await ext.panel();
  await expect(panel.getByText(/^Selection,/)).toBeVisible();
  await expect(panel.locator(".tools")).toBeVisible();
  expect(ext.server.requests[0].messages[1].content).toContain("<selection>");

  await panel.getByRole("button", { name: "Start over" }).click();
  await expect(panel.getByRole("button", { name: "Summarize", exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: /Open summary/ })).toHaveCount(0);
});

test("the selection pill leaves by itself, unless someone is using it", async ({ ext }) => {
  const page = await ext.visit("/Selection");
  await page.waitForSelector("#lucidpages-root", { state: "attached" });
  await page.evaluate(() => (document.body.style.padding = "200px 0 3000px"));
  const box = (await page.locator("p").first().boundingBox())!;
  const pill = { x: 0, y: 0 };
  const select = async () => {
    await page.mouse.move(box.x + 2, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 4, box.y + box.height - 8, { steps: 4 });
    await page.mouse.up();
    const top = await page.evaluate(() => {
      const rect = getSelection()!.getRangeAt(0).getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top - 26 };
    });
    Object.assign(pill, top);
    await expect.poll(() => shown()).toBe(true);
  };
  const shown = (dy = 0) =>
    page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id === "lucidpages-root", {
      x: pill.x,
      y: pill.y - dy,
    });

  await select();
  await page.waitForTimeout(3000);
  expect(await shown()).toBe(true);
  await expect.poll(() => shown()).toBe(false);
  // The text is still selected, and using it doesn't bring the pill back.
  expect(await page.evaluate(() => getSelection()!.toString().length)).toBeGreaterThan(100);
  await page.keyboard.press("Shift");
  await page.mouse.click(box.x + 40, box.y + 12, { button: "right" });
  await page.waitForTimeout(300);
  expect(await shown()).toBe(false);

  await page.mouse.click(5, 5);
  await select();
  await page.mouse.move(pill.x, pill.y);
  await page.waitForTimeout(5000);
  expect(await shown()).toBe(true);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(3000);
  expect(await shown()).toBe(true);
  await expect.poll(() => shown()).toBe(false);

  await page.mouse.click(5, 5);
  await select();
  await page.evaluate(() => scrollBy(0, 40));
  await page.waitForTimeout(400);
  expect(await shown(40)).toBe(true);
  await page.evaluate(() => scrollBy(0, 60));
  await page.waitForTimeout(400);
  expect(await shown(40)).toBe(false);
  await page.evaluate(() => scrollTo(0, 0));

  await page.mouse.click(5, 5);
  await select();
  await page.keyboard.press("ControlOrMeta+c");
  await page.waitForTimeout(400);
  expect(await shown()).toBe(false);
});

test("PDFs are read", async ({ ext }) => {
  const first = await ext.visit("/Any");
  const panel = await ext.pressButton(first);
  await expect(panel.locator(".tools")).toBeVisible();
  const pdf = await ext.visit("/paper.pdf");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".tools")).toBeVisible();
  expect(ext.server.requests[1].messages[1].content).toContain("Fresnel lenses bend light");
  await panel.getByRole("button", { name: "Show source, p. 1" }).click();
  await expect.poll(() => pdf.url()).toMatch(/paper\.pdf#page=1$/);
});

test("a PDF that names its characters by a standard Japanese table is read", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/Any"));
  await expect(panel.locator(".tools")).toBeVisible();
  await ext.visit("/japanese.pdf");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".tools")).toBeVisible();
  expect(ext.server.requests[1].messages[1].content).toContain("灯台のレンズは光を集める");
});

test("videos are read from their transcript, or say when there is none", async ({ ext }) => {
  const page = await ext.visit("/Any");
  let captions = true;
  await page.context().route("https://www.youtube.com/**", (route) => {
    const url = route.request().url();
    if (url.includes("/timedtext"))
      return route.fulfill({
        body: `<text start="0" dur="1">${"Glass bends the light. ".repeat(80)}</text><text start="75" dur="2">A lighthouse keeper trims the lamp</text>`,
      });
    if (url.includes("/youtubei/"))
      return route.fulfill({
        json: {
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: captions
                ? [{ languageCode: "en", baseUrl: "https://www.youtube.com/api/timedtext" }]
                : [],
            },
          },
        },
      });
    return route.fulfill({
      contentType: "text/html",
      body: `<title>Lenses - YouTube</title><video></video><div id="description-inline-expander">${"About lenses. ".repeat(40)}</div>`,
    });
  });
  await page.goto("https://www.youtube.com/watch?v=abcdefghijk");
  const panel = await ext.pressButton(page);
  await expect(panel.locator(".tools")).toBeVisible();
  expect(ext.server.requests[0].messages[1].content).toContain("Glass bends the light.");
  await expect(panel.locator(".notice")).toHaveCount(0);
  await panel.getByRole("button", { name: "Show source, 1:15" }).click();
  await expect
    .poll(() => page.evaluate(() => document.querySelector("video")!.currentTime))
    .toBe(75);

  captions = false;
  await page.goto("https://www.youtube.com/watch?v=lmnopqrstuv");
  await panel.getByRole("button", { name: "Start with this one" }).click();
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.getByText("No transcript, so only the description was read.")).toBeVisible();
});

test("tabs keep their own sessions, and moving on offers a fresh start", async ({ ext }) => {
  const page = await ext.visit("/One");
  const panel = await ext.pressButton(page);
  await expect(panel.locator(".tools")).toBeVisible();
  const other = await ext.visit("/Two");
  await expect(panel.getByRole("heading", { name: "Two" })).toBeVisible();
  await expect(panel.locator(".summary")).toHaveCount(0);
  await other.close();
  await page.bringToFront();
  await expect(panel.locator(".summary")).toBeVisible();

  await page.goto(`${ext.server.url}/Three`);
  await expect(panel.getByText("You've moved to another page.")).toBeVisible();
  await panel.getByRole("button", { name: "Start with this one" }).click();
  await expect(panel.getByRole("heading", { name: "Three" })).toBeVisible();
});

test("problems are explained with a way forward", async ({ ext }) => {
  const short = await ext.visit("/short");
  const panel = await ext.pressButton(short);
  await expect(panel.getByRole("alert")).toContainText("Not enough text here");

  await ext.settings(ollama("missing"));
  await ext.visit("/Error");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Model not found");
  await ext.settings(ollama("fast"));
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel.locator(".tools")).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
});

test("free models hand over when one runs out, then say when all have", async ({ ext }) => {
  await ext.settings({ ...ollama("slow") });
  const panel = await ext.pressButton(await ext.visit("/Free"));
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  const tried: string[] = [];
  let exhausted = false;
  await panel.route("https://lucidpages-api.*/**", (route) => {
    tried.push(/models\/([^:]+)/.exec(route.request().url())![1]);
    if (exhausted || tried.length === 1)
      return route.fulfill({ status: 429, body: "Daily free limit reached" });
    return route.fulfill({
      body: 'data: {"candidates":[{"content":{"parts":[{"text":"From the relay"}]},"finishReason":"STOP"}]}\n\n',
    });
  });
  await ext.settings({ engine: "free" });
  await ext.visit("/Relay");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();

  // Asked once, whichever way the first request is made, and nothing is sent before the answer.
  const agree = panel.getByRole("button", { name: "Agree and continue" });
  await expect(agree).toBeVisible();
  await expect(panel.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
    "href",
    /^https:.*\/privacy\.html$/,
  );
  await panel.getByRole("textbox").fill("Why?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.locator(".thread li")).toHaveCount(1);
  await expect(agree).toBeVisible();
  expect(tried).toEqual([]);
  await ext.settings({ engine: "key" });
  await expect(agree).toBeHidden();
  await ext.settings({ engine: "free" });
  await panel.getByRole("button", { name: "Start over" }).click();
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await agree.click();
  await expect(panel.locator(".summary")).toContainText("From the relay");
  await expect(panel.locator(".byline")).toHaveText("Gemini 3.1 Flash-Lite");
  expect(tried).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);

  exhausted = true;
  await ext.visit("/Used-up");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Today's free requests are used up");
});

test("signing in gives someone their own free requests, and can be undone", async ({ ext }) => {
  await ext.settings({ engine: "free", freeConsent: true });
  const keys: string[] = [];
  let approved = false;
  await ext.settings({ ...ollama("slow"), engine: "key" });
  const panel = await ext.pressButton(await ext.visit("/Shared"));
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  const standIn = async (page: typeof panel) => {
    await page.route("https://lucidpages-api.*/**", (route) => {
      const request = route.request();
      if (request.url().endsWith("/session")) {
        if (request.method() === "GET") return route.fulfill({ json: { clientId: "client" } });
        const { idToken, nonce } = request.postDataJSON() as Record<string, string>;
        return route.fulfill(
          idToken === `proof-${nonce}` ? { json: { pass: "mine" } } : { status: 401 },
        );
      }
      const key = request.headers()["x-goog-api-key"];
      keys.push(key);
      if (key !== "free:mine")
        return route.fulfill({
          status: 429,
          body: "Daily free limit reached. Sign in to continue",
        });
      return route.fulfill({
        headers: { "x-free-left": "9" },
        body: 'data: {"candidates":[{"content":{"parts":[{"text":"Just for you"}]},"finishReason":"STOP"}]}\n\n',
      });
    });
    await page.exposeFunction("approves", () => approved);
    await page.evaluate(() => {
      // Google's own page can't be reached from a test.
      chrome.identity.launchWebAuthFlow = async ({ url }: { url: string }) => {
        const { origin, searchParams } = new URL(url);
        const asked = [origin, searchParams.get("client_id"), searchParams.get("scope")].join(" ");
        if (asked !== "https://accounts.google.com client openid") throw new Error(asked);
        if (!(await (window as unknown as { approves: () => Promise<boolean> }).approves()))
          throw new Error("The user did not approve access.");
        return `${searchParams.get("redirect_uri")}#id_token=proof-${searchParams.get("nonce")}`;
      };
    });
  };
  await standIn(panel);
  await ext.settings({ engine: "free" });
  await ext.visit("/Mine");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Sign in with Google to get more");
  expect(keys).toEqual(["free:", "free:"]);

  // Closing Google's window changes nothing.
  const signIn = panel.getByRole("button", { name: "Continue with Google" });
  await signIn.click();
  await expect(panel.getByText("Sign-in didn't finish")).toBeVisible();
  approved = true;
  await signIn.click();
  await expect(panel.locator(".summary")).toContainText("Just for you");
  expect(keys.at(-1)).toBe("free:mine");

  const options = await ext.open("src/options/index.html?tab=engine");
  await expect(options.getByText("9 of 10 left today")).toBeVisible();
  await options.getByRole("button", { name: "Sign out" }).click();
  await expect(options.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(options.getByText("10 of 10 left today")).toHaveCount(2);
});

test("history can be searched, reopened, undone and cleared", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/Alpha"));
  await expect(panel.locator(".tools")).toBeVisible();
  await ext.visit("/Beta");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".tools")).toBeVisible();

  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel.locator(".entry")).toHaveCount(2);
  await panel.getByRole("searchbox").fill("alp");
  await expect(panel.locator(".entry")).toHaveCount(1);
  await panel.locator(".entry").click();
  await expect(panel.getByRole("heading", { name: "Alpha" })).toBeVisible();
  await panel.getByRole("textbox").fill("Still there?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.getByText("answers use the saved summary")).toBeVisible();

  await panel.getByRole("button", { name: "History" }).click();
  await panel.locator("li").first().hover();
  await panel.getByRole("button", { name: "Delete" }).first().click();
  await expect(panel.locator(".entry")).toHaveCount(1);
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(panel.locator(".entry")).toHaveCount(2);

  await panel.getByRole("button", { name: "Clear history" }).click();
  await panel.getByRole("dialog").getByRole("button", { name: "Clear history" }).click();
  await expect(panel.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
});

test("history from before the database is moved into it", async ({ ext }) => {
  await ext.worker.evaluate(() => {
    const old = (n: number) => ({
      id: `old-${n}`,
      kind: "page",
      url: `https://a.com/${n}`,
      title: `Old page ${n}`,
      site: "a.com",
      type: "article",
      words: 100,
      updatedAt: n,
      model: "m",
      style: "",
      summary: "Kept.",
      messages: [{ id: "m", role: "user", content: "Why?" }],
    });
    return chrome.storage.local.set({ history: [old(2), old(1)] });
  });
  const panel = await ext.pressButton(await ext.visit("/Alpha"));
  await expect(panel.locator(".tools")).toBeVisible();
  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel.locator(".entry-title")).toHaveText(["Alpha", "Old page 2", "Old page 1"]);
  expect((await history(ext.worker)).at(-1)).toMatchObject({ id: "old-1", summary: "Kept." });
  expect(await ext.worker.evaluate(() => chrome.storage.local.get("history"))).toEqual({});
});

test("history carries on after Chrome clears its database", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/Alpha"));
  await expect(panel.locator(".tools")).toBeVisible();
  const cdp = await panel.context().newCDPSession(panel);
  const { origin } = new URL(ext.worker.url());
  await cdp.send("Storage.clearDataForOrigin", {
    origin: origin === "null" ? `chrome-extension://${new URL(ext.worker.url()).host}` : origin,
    storageTypes: "indexeddb",
  });
  await ext.visit("/Beta");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".tools")).toBeVisible();
  await panel.getByRole("button", { name: "History" }).click();
  await expect(panel.locator(".entry-title")).toHaveText(["Beta"]);
});

test("memory is offered after three summaries, and keeps, finds, exports and forgets text", async ({
  ext,
}) => {
  const texts = () => stored<{ content: string }>(ext.worker, "texts");
  const panel = await ext.pressButton(await ext.visit("/Lighthouse"));
  const offer = panel.getByRole("region", { name: "Remember what you read?" });
  const summarize = async (path: string) => {
    const page = await ext.visit(path);
    await panel.getByRole("button", { name: "Summarize", exact: true }).click();
    await expect(panel.locator(".tools")).toBeVisible();
    return page;
  };
  await expect(panel.locator(".tools")).toBeVisible();
  await summarize("/Two");
  await expect(offer).toBeHidden();
  const third = await summarize("/coffee");
  await expect(offer).toBeVisible();
  expect(await texts()).toEqual([]);

  // The page being read is kept too, and nothing from before it.
  await offer.getByRole("button", { name: "Turn on" }).click();
  await expect(offer).toBeHidden();
  await expect.poll(async () => (await texts()).length).toBe(1);
  await third.close();
  await summarize("/football");
  await expect(panel.locator(".related")).toBeHidden();

  // Two pages on one subject find each other.
  await summarize("/espresso");
  const related = panel.getByRole("complementary", { name: "Related page you've read" });
  await expect(related.getByRole("link", { name: "coffee" })).toHaveAttribute(
    "href",
    /\/coffee#:~:text=/,
  );
  await expect(related).toContainText("roast");

  // Nothing about the kept page is sent until it's compared, and its text goes along then.
  const sent = () => ext.server.requests.at(-1)!.messages[0].content;
  expect(sent()).not.toContain("A dark roast tastes bitter");
  await expect(related).toContainText("Their text goes to your Ollama server.");
  await related.getByRole("button", { name: "What's new here?" }).click();
  await expect(panel.locator(".thread li")).toHaveCount(2);
  await expect(panel.locator(".thread .with")).toHaveText("With coffee");
  expect(sent()).toContain("what the page being read adds");
  expect(sent()).toContain("A dark roast tastes bitter");
  await expect(related.getByRole("button")).toBeHidden();
  await expect(panel.getByText("Re: What's new here?")).toBeInViewport();

  // Words that are only in the page's text, in any order.
  await panel.getByRole("button", { name: "History" }).click();
  await panel.getByRole("searchbox").fill("goalkeeper striker");
  await expect(panel.locator(".entry-title")).toHaveText(["football"]);
  await expect(panel.locator(".entry-preview")).toContainText("goalkeeper");

  // A page that's no longer open is answered from what was kept.
  await panel.locator(".entry").click();
  await panel.getByRole("textbox").fill("Who saves the shot?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.getByText("answers use the text you kept")).toBeVisible();
  expect(ext.server.requests.at(-1)!.messages[0].content).toContain("The goalkeeper");

  const options = await ext.open("src/options/index.html?tab=memory");
  await expect(options.getByRole("switch")).toBeChecked();
  await expect(options.getByText("full text of 3 pages")).toBeVisible();
  // The second connection that finds the side panel keeps Playwright from seeing downloads.
  await options.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob: Blob) => {
      void blob.text().then((text) => (document.body.dataset.file = text));
      return create(blob);
    };
  });
  await options.getByRole("button", { name: "Export" }).click();
  await expect(options.getByText("Saved to your downloads")).toBeVisible();
  await expect(options.locator("body")).toHaveAttribute("data-file", /./);
  const file = JSON.parse((await options.locator("body").getAttribute("data-file"))!) as (Entry & {
    text?: string;
  })[];
  expect(file).toHaveLength(5);
  expect(file.filter((entry) => entry.text)).toHaveLength(3);

  await options.getByRole("button", { name: "Delete" }).click();
  await options.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(options.getByText("full text of 0 pages")).toBeVisible();
  expect(await texts()).toEqual([]);
  expect(await history(ext.worker)).toHaveLength(5);
});

test("a question can be about several open tabs, until they are taken away", async ({ ext }) => {
  const football = await ext.visit("/football");
  const gone = await ext.visit("/espresso");
  const panel = await ext.pressButton(await ext.visit("/Proof"));
  await expect(panel.locator(".tools")).toBeVisible();
  await panel.getByRole("button", { name: "Ask across pages" }).click();
  const dialog = panel.getByRole("dialog", { name: "Ask across pages" });
  await expect(dialog).toContainText("Nothing is sent until you ask.");
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  await dialog.getByRole("checkbox", { name: "espresso" }).check();
  await dialog.getByRole("searchbox").fill("foot");
  await dialog.getByRole("searchbox").press("Enter");
  await dialog.getByRole("checkbox", { name: "football" }).check();
  await dialog.getByRole("button", { name: "Done" }).click();
  const beside = panel.getByRole("list", { name: "Pages beside this one" });
  await expect(beside.getByRole("listitem")).toHaveCount(2);

  await gone.close();
  const box = panel.getByRole("textbox", { name: "Ask about these pages" });
  await box.fill("Which has a goalkeeper?");
  await box.press("Enter");
  await expect(
    panel.getByText("Couldn't read “espresso”, so the answer leaves it out."),
  ).toBeVisible();
  const { content } = ext.server.requests.at(-1)!.messages[0];
  expect(content).toContain(LAST_WORDS);
  expect(content).toContain("The goalkeeper saves the shot");
  // This one is on the page being read, so it isn't credited to another.
  await expect(panel.locator(".thread .proof")).toHaveAccessibleName("Show on page");

  // With no other page left to read, it says so instead of answering about one.
  await beside.getByRole("button", { name: "Remove espresso" }).click();
  await football.close();
  await box.fill("And now?");
  await box.press("Enter");
  await expect(panel.getByRole("alert")).toContainText("Couldn't read the other pages");
  await beside.getByRole("button", { name: "Remove football" }).click();
  await panel.getByRole("textbox", { name: "Ask about this page" }).fill("Alone?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.getByText("Re: Alone?")).toBeVisible();
  expect(ext.server.requests.at(-1)!.messages[0].content).not.toContain("Another page");
});

test("a small model reads parts from all of a long page", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/long"));
  await expect(panel.getByText("only parts of it were read, from beginning to end")).toBeVisible();
  const { messages } = ext.server.requests.at(-1)!;
  expect(messages.at(-1)!.content).toContain("The very last words.");
  await panel.getByRole("textbox").fill("What colour was the zebra?");
  await panel.getByRole("textbox").press("Enter");
  await expect(panel.getByText("only the parts closest to your question were read")).toBeVisible();
  expect(ext.server.requests.at(-1)!.messages[0].content).toContain("The zebra was painted green.");
});

test("settings save as they change and reach open pages", async ({ ext }) => {
  const page = await ext.visit("/Settings");
  const root = page.locator("#lucidpages-root");
  await root.waitFor({ state: "attached" });
  const options = await ext.open("src/options/index.html");

  await options.getByText("OpenAI", { exact: true }).click();
  await options.getByRole("textbox", { name: "API key" }).fill("sk-test");
  await options.getByRole("button", { name: "Show" }).click();
  await options.route("https://api.openai.com/**", (route) =>
    route.fulfill({
      body: 'data: {"type":"response.output_text.delta","delta":"ready"}\n\ndata: {"type":"response.completed"}\n\n',
    }),
  );
  await options.getByRole("button", { name: "Test connection" }).click();
  await expect(options.getByText("Connected and ready.")).toBeVisible();

  await options.getByRole("button", { name: "Summaries" }).click();
  await options.getByLabel(/^Tone/).selectOption("Simple");
  await options.getByLabel(/^Custom prompt/).fill("Only verbs.");
  await options.getByRole("button", { name: "General" }).click();
  await options.getByText("Dark", { exact: true }).click();
  await expect(options.locator("html")).toHaveCSS("color-scheme", "dark");
  await options.getByRole("switch", { name: /Page button/ }).click();

  await options.reload();
  await expect(options.getByRole("switch", { name: /Page button/ })).not.toBeChecked();
  await expect(options.locator("html")).toHaveCSS("color-scheme", "dark");
  await options.getByRole("button", { name: "Model" }).click();
  await expect(options.getByRole("textbox", { name: "API key" })).toHaveValue("sk-test");
  await options.getByRole("button", { name: "Summaries" }).click();
  await expect(options.getByLabel(/^Tone/)).toHaveValue("Simple");
  await expect(options.getByLabel(/^Custom prompt/)).toHaveValue("Only verbs.");

  // With the button off, pressing where it used to be does nothing.
  await page.bringToFront();
  const { width, height } = page.viewportSize()!;
  await page.mouse.click(width - 30, height * 0.78 + 20);
  await page.waitForTimeout(500);
  expect(ext.server.requests).toHaveLength(0);
});

test("the welcome page chooses an engine", async ({ ext }) => {
  const welcome = await ext.open("src/welcome/index.html");
  await welcome.getByText("On this device").click();
  await expect
    .poll(() =>
      ext.worker.evaluate(
        async () =>
          (await chrome.storage.local.get<{ settings: { engine: string } }>("settings")).settings
            .engine,
      ),
    )
    .toBe("device");
});

test("a custom prompt is offered only where it works", async ({ ext }) => {
  await ext.settings({ customPrompt: "Only verbs." });
  const options = await ext.open("src/options/index.html?tab=summaries");
  const prompt = options.getByLabel(/^Custom prompt/);
  await expect(prompt).toHaveValue("Only verbs.");

  for (const engine of ["free", "device"] as const) {
    await ext.settings({ engine });
    await expect(prompt).toHaveCount(0);
  }
  await options.getByRole("button", { name: "Choose a model" }).press("Enter");
  await expect(options.getByRole("heading", { name: "Model", exact: true })).toBeVisible();
  await expect(options.getByRole("button", { name: "Model", exact: true })).toBeFocused();

  await expect(options.getByRole("radio", { name: /^Your own key/ })).toBeChecked();
  await options.getByRole("button", { name: "Summaries", exact: true }).click();
  await expect(prompt).toHaveValue("Only verbs.");
});

test("nothing can be asked where Chrome keeps extensions out", async ({ ext }) => {
  const article = await ext.visit("/Asked");
  const panel = await ext.pressButton(article);
  await expect(panel.locator(".tools")).toBeVisible();
  const input = panel.getByRole("textbox", { name: "Ask about this page" });
  const send = panel.getByRole("button", { name: "Send question" });
  const requests = ext.server.requests.length;

  for (const url of ["chrome://version", "https://chromewebstore.google.com/detail/x"]) {
    const page = await article.context().newPage();
    // The store is out of reach in tests, but its error page has the same address.
    await page.goto(url).catch(() => {});
    await expect(panel.getByText("Nothing to read here")).toBeVisible();
    await expect(input).toBeDisabled();
    await expect(send).toBeDisabled();
    for (const part of [panel.locator(".composer"), input, send])
      await expect(part).toHaveCSS("cursor", "not-allowed");
    await send.click({ force: true });
  }
  expect(ext.server.requests).toHaveLength(requests);

  // Where questions work, an empty one is only waiting to be typed.
  await article.bringToFront();
  await expect(input).toBeEnabled();
  await expect(send).toHaveCSS("cursor", "default");
  await input.fill("Why?");
  await expect(send).toBeEnabled();
});

test("a dropdown works by mouse, keyboard and typing", async ({ ext }) => {
  const options = await ext.open("src/options/index.html?tab=summaries");
  const errors: string[] = [];
  options.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  const language = options.getByLabel(/^Language/);
  const open = () => language.evaluate((element) => element.matches(":open"));

  await language.click();
  await expect.poll(open).toBe(true);
  await options.getByRole("option", { name: "Hindi" }).click();
  await expect(language).toHaveValue("Hindi");
  // It sits in a label, whose clicks could open it again.
  await options.waitForTimeout(300);
  expect(await open()).toBe(false);

  await expect(language).toBeFocused();
  await options.keyboard.press("Space");
  await expect.poll(open).toBe(true);
  await expect(options.getByRole("option", { name: "Hindi" })).toBeFocused();
  await options.keyboard.press("ArrowDown");
  await options.keyboard.press("Escape");
  await expect.poll(open).toBe(false);
  await expect(language).toHaveValue("Hindi");

  await options.keyboard.press("Space");
  await options.keyboard.type("tam");
  await options.keyboard.press("Enter");
  await expect(language).toHaveValue("Tamil");
  await expect.poll(open).toBe(false);

  await language.click();
  await options.mouse.click(5, 5);
  await expect.poll(open).toBe(false);
  await options.reload();
  await expect(language).toHaveValue("Tamil");
  expect(errors).toEqual([]);
});

test("suggested questions come from the page", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/Lighthouses"));
  await expect(panel.locator(".starters button")).toHaveText(QUESTIONS);
  await expect(panel.locator(".summary")).not.toContainText("%%%");
  expect((await history(ext.worker))[0]).toMatchObject({ summary: SUMMARY, questions: QUESTIONS });

  // They are kept with the summary.
  await panel.getByRole("button", { name: "Start over" }).click();
  await panel.getByRole("button", { name: /Open summary from/ }).click();
  await expect(panel.locator(".starters button")).toHaveText(QUESTIONS);

  // Before a summary, the author's own come first and nothing is sent.
  // The page is slowed down, because our script then starts well after it has loaded.
  const before = ext.server.requests.length;
  const page = await ext.visit("/Other");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 20 });
  await page.goto(`${ext.server.url}/Asks`);
  await expect(panel.locator(".questions button")).toHaveText([
    "Why did keepers live alone?",
    "What's the main argument?",
    "What evidence is given?",
  ]);
  expect(ext.server.requests).toHaveLength(before);
});

test("a suggested question can be asked without a summary", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/First"));
  await expect(panel.locator(".tools")).toBeVisible();
  await ext.visit("/Second");
  const question = panel.getByRole("button", { name: "What evidence is given?" });
  await expect(panel.getByRole("button", { name: "Summarize", exact: true })).toBeVisible();
  const before = ext.server.requests.length;
  await question.click();
  await expect(panel.locator('.thread [data-role="assistant"]')).toContainText(
    "What evidence is given?",
  );
  await expect(panel.locator(".summary")).toHaveCount(0);
  expect(ext.server.requests).toHaveLength(before + 1);

  await (await ext.open("src/options/index.html")).goto("chrome://version");
  await expect(panel.getByText("Nothing to read here")).toBeVisible();
  await expect(question).toHaveCount(0);
});

test("reading aloud moves to a voice on the device when the online one fails", async ({ ext }) => {
  await ext.settings({ engine: "key", provider: "openai" });
  await ext.worker.evaluate(() => chrome.storage.local.set({ keys: { openai: "sk" } }));
  const panel = await ext.pressButton(await ext.visit("/Aloud"));
  await panel.route("https://api.openai.com/**", (route) =>
    route.fulfill({
      body: 'data: {"type":"response.output_text.delta","delta":"First sentence."}\n\ndata: {"type":"response.completed"}\n\n',
    }),
  );
  await panel.getByRole("button", { name: /Try again|Write again/ }).click();
  await expect(panel.locator(".summary")).toContainText("First sentence.");
  // Stands in for the computer's voices, which tests don't have.
  await panel.evaluate(() => {
    const voice = (name: string, localService: boolean) => ({
      ...{ name, lang: "en-GB", localService },
    });
    const log: string[] = [];
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => [voice("Local", true), voice("Google UK English Female", false)],
      cancel() {},
      resume() {},
      speak(next: { voice: { name: string }; text: string; onerror(): void; onend(): void }) {
        log.push(`${next.voice.name}: ${next.text}`);
        setTimeout(() => (next.voice.name === "Local" ? next.onend() : next.onerror()));
      },
    });
    Object.defineProperty(window, "speechSynthesis", { value: synth });
    Object.assign(window, {
      log,
      SpeechSynthesisUtterance: class {
        constructor(readonly text: string) {}
      },
    });
  });
  const said = () => panel.evaluate(() => (window as unknown as { log: string[] }).log.length);
  const log = () => panel.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
  await panel.getByRole("button", { name: "Listen" }).click();
  await expect.poll(said).toBe(2);
  await expect(panel.getByRole("button", { name: "Listen" })).toBeVisible();
  expect(await log()).toEqual([
    "Google UK English Female: First sentence.",
    "Local: First sentence.",
  ]);

  await ext.settings({ provider: "ollama" });
  await expect(async () => {
    await panel.getByRole("button", { name: "Listen" }).click();
    expect(await log()).toEqual(["Local: First sentence."]);
  }).toPass();
});

test("agreeing on the welcome page is asked only for free models, and only once", async ({
  ext,
}) => {
  await ext.settings({ engine: "free" });
  const welcome = await ext.open("src/welcome/index.html");
  const agree = welcome.getByRole("button", { name: "Agree and try it on an article" });
  const plain = welcome.getByRole("button", { name: "Try it on an article", exact: true });
  const notice = welcome.getByText("They send page text and your questions to Google.");
  const agreed = () =>
    ext.worker.evaluate(
      async () =>
        (await chrome.storage.local.get<{ settings: Settings }>("settings")).settings.freeConsent,
    );
  await expect(notice).toBeVisible();
  await expect(agree).toBeVisible();

  // Any other choice needs no agreement, and choosing it isn't taken for one.
  await welcome.getByText("On this device").click();
  await expect(plain).toBeVisible();
  await expect(notice).toBeHidden();
  await welcome.context().route("https://en.wikipedia.org/**", (route) => route.abort());
  await plain.click();
  expect(await agreed()).toBeFalsy();

  await ext.settings({ engine: "free" });
  await agree.click();
  await expect.poll(agreed).toBe(true);
  await expect(notice).toBeHidden();

  // The first summary then starts without another question.
  const panel = await ext.panel();
  await panel.route("https://lucidpages-api.*/**", (route) =>
    route.fulfill({
      body: 'data: {"candidates":[{"content":{"parts":[{"text":"From the relay"}]},"finishReason":"STOP"}]}\n\n',
    }),
  );
  await ext.visit("/Agreed");
  await panel.getByRole("button", { name: "Summarize", exact: true }).click();
  await expect(panel.locator(".summary")).toContainText("From the relay");
});

test("points lead to their words on the page, and only if they are there", async ({ ext }) => {
  const page = await ext.visit("/Proof");
  const marked = (name: string) =>
    page.evaluate(
      (key) => [...(CSS.highlights.get(key) ?? [])].map((range) => String(range)),
      name,
    );
  const panel = await ext.pressButton(page);
  const proof = panel.locator(".summary").getByRole("button", { name: "Show on page" });
  await expect(proof).toHaveCount(1);
  await expect(panel.locator(".summary li").first()).toContainText("No matching passage found");
  await expect(panel.locator(".summary li").last()).toHaveText("Two");
  await expect.poll(() => marked("lucidpages")).toEqual(["A lighthouse keeper trims the lamp"]);
  expect((await history(ext.worker))[0].summary).toBe(SUMMARY);

  // An answer's passage is far down the page, which moves to it.
  await panel.getByRole("textbox").fill("When did it end?");
  await panel.getByRole("textbox").press("Enter");
  const answer = panel.locator(".thread").getByRole("button", { name: "Show on page" });
  await answer.click();
  await expect(panel.locator(".passage")).toHaveText(/last lamp went dark/);
  await expect.poll(() => marked("lucidpages-shown")).toEqual([LAST_WORDS.slice(0, -1)]);
  await expect(page.getByText(LAST_WORDS)).toBeInViewport();
  expect(await marked("lucidpages")).toHaveLength(2);

  // Marks can be turned off, which leaves single passages working.
  await panel.getByRole("button", { name: "Hide marks on page" }).click();
  await expect.poll(() => marked("lucidpages")).toEqual([]);
  await proof.click();
  await expect.poll(() => marked("lucidpages-shown")).toHaveLength(1);
  await panel.getByRole("button", { name: "Mark the page" }).click();
  await expect.poll(() => marked("lucidpages")).toHaveLength(2);
  await panel.getByRole("button", { name: "Start over" }).click();
  await expect.poll(() => marked("lucidpages")).toEqual([]);

  // Saved summaries keep their proof, and take the reader back to the page.
  await ext.visit("/Elsewhere");
  await panel.getByRole("button", { name: "History" }).click();
  await panel.getByText("Proof", { exact: true }).click();
  const opened = page.context().waitForEvent("page");
  await proof.click();
  expect((await opened).url()).toContain("/Proof");
});

test("a word is explained where it stands, without losing the summary", async ({ ext }) => {
  const page = await ext.visit("/Words");
  const panel = await ext.pressButton(page);
  await expect(panel.locator(".tools")).toBeVisible();
  await page.evaluate(() => (document.body.style.padding = "200px 0 3000px"));
  const box = (await page.locator("p").first().boundingBox())!;
  await page.mouse.dblclick(box.x + 40, box.y + 10);
  await page.waitForTimeout(400);
  const word = await page.evaluate(() => getSelection()!.toString().trim());
  const at = await page.evaluate(() => {
    const rect = getSelection()!.getRangeAt(0).getBoundingClientRect();
    return { x: Math.max(rect.left + rect.width / 2, 50), y: rect.top - 26 };
  });
  await page.mouse.click(at.x, at.y);
  await expect(panel.locator(".thread li").first()).toContainText(`Explain “${word}”`);
  await expect(panel.locator('.thread [data-role="assistant"]')).toContainText("Lenses");
  await expect(panel.locator(".summary li")).toHaveCount(2);
  const { messages } = ext.server.requests[1];
  expect(messages[1].content).toBe(`<selection>\n${word}\n</selection>`);
  // Its paragraph goes along, not the whole page.
  expect(messages[0].content).toContain("lighthouse keeper");
  expect(messages[0].content.length).toBeLessThan(2500);

  // Asked for while something is being written, it waits instead of cutting that short.
  await ext.settings(ollama("slow"));
  await panel.getByRole("button", { name: "Write again" }).click();
  await expect(panel.locator(".summary")).toContainText("Lenses");
  await ext.settings(ollama("fast"));
  await page.mouse.click(5, 5);
  await page.mouse.dblclick(box.x + 40, box.y + 10);
  await page.waitForTimeout(400);
  await page.mouse.click(at.x, at.y);
  await expect(panel.getByText(/^Explaining this as soon/)).toBeVisible();
  const answers = panel.locator('.thread [data-role="assistant"]');
  await expect(answers).toHaveCount(2, { timeout: 20_000 });
  await expect(panel.locator(".summary li")).toHaveCount(2);
});

test("a page is read even while its cookie dialog hides the rest", async ({ ext }) => {
  const panel = await ext.pressButton(await ext.visit("/Cookies"));
  await expect(panel.locator(".tools")).toBeVisible();
  expect(ext.server.requests[0].messages[1].content).toContain("lighthouse keeper");
});

test("selecting a word shows the pill, except in text being written", async ({ ext }) => {
  const page = await ext.visit("/Writing");
  await page.waitForSelector("#lucidpages-root", { state: "attached" });
  await page.evaluate(() => {
    document.body.style.padding = "100px 0 3000px";
    const box = document.createElement("textarea");
    box.value = "lighthouse keepers";
    document.body.prepend(box);
  });
  // Looks for the pill anywhere left of the page button.
  const shown = () =>
    page.evaluate(() => {
      for (let y = 5; y < innerHeight; y += 10)
        for (let x = 5; x < innerWidth - 60; x += 20)
          if (document.elementFromPoint(x, y)?.id === "lucidpages-root") return true;
      return false;
    });
  await page.locator("textarea").dblclick({ position: { x: 20, y: 12 } });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => getSelection()!.toString())).toContain("lighthouse");
  expect(await shown()).toBe(false);
  await page
    .locator("p")
    .first()
    .dblclick({ position: { x: 40, y: 10 } });
  await expect.poll(shown).toBe(true);
});

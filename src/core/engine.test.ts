import { beforeEach, expect, test, vi } from "vitest";
import { generate } from "./engine";
import { FREE_MODELS } from "./models";
import { DEFAULT_SETTINGS, initSettings, remainingToday, useSettings } from "./settings";
import { quotaDay } from "./text";

const prompt = { system: "S", turns: [{ role: "user" as const, content: "Q" }] };
const handlers = () => ({ signal: new AbortController().signal, onText: vi.fn() });
const stream = (text: string, finishReason?: string) => () =>
  new Response(
    `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] })}\n\n`,
  );
const good = stream("Hi", "STOP");

/** Answers per model id, and records the order models were tried in. */
function relay(answers: Record<string, () => Response>) {
  const tried: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const model = /models\/([^:]+):/.exec(url)![1];
    tried.push(model);
    return (answers[model] ?? (() => new Response("", { status: 429 })))();
  });
  return tried;
}

beforeEach(() => {
  vi.stubGlobal("chrome", {
    storage: { local: { set: async () => {} } },
  });
  useSettings.setState({
    settings: { ...DEFAULT_SETTINGS, freeConsent: true },
    usage: { day: quotaDay(), left: {} },
  });
});

const [first, second] = FREE_MODELS.map((model) => model.id);

test("a free model that is out of capacity hands over to the next, without changing settings", async () => {
  const tried = relay({ [second]: good });
  const reply = await generate(prompt, handlers());
  expect(tried).toEqual([first, second]);
  expect(reply).toEqual({ text: "Hi", cutOff: false, model: FREE_MODELS[1].name });
  expect(useSettings.getState().settings.freeModel).toBe(first);
});

test("nothing is sent to a free model before consent", async () => {
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  const tried = relay({ [first]: good });
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "consent" });
  expect(tried).toEqual([]);
});

test("what's left today is what the relay says, and only for today", async () => {
  const left = (model: string) => remainingToday(useSettings.getState().usage, model);
  relay({
    [first]: () => new Response("Daily free limit reached", { status: 429 }),
    [second]: () => new Response(good().body, { headers: { "x-free-left": "3" } }),
  });
  await generate(prompt, handlers());
  expect([left(first), left(second)]).toEqual([0, 3]);

  // Another network may have some left, so the relay is always asked.
  const tried = relay({ [first]: good });
  await generate(prompt, handlers());
  expect(tried).toEqual([first]);
  useSettings.setState({ usage: { day: "2020-01-01", left: { [first]: 0 } } });
  expect(left(first)).toBe(10);
});

test("signing in is offered when it would help, and an expired pass is dropped", async () => {
  const ask = "Daily free limit reached. Sign in to continue";
  useSettings.setState({ pass: "old" });
  relay({
    [first]: () => new Response(ask, { status: 429 }),
    [second]: () => new Response("", { status: 503 }),
  });
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "sign-in" });
  expect(useSettings.getState().pass).toBe("");
});

const refuse = (status: number, body: string) =>
  Object.fromEntries(FREE_MODELS.map(({ id }) => [id, () => new Response(body, { status })]));

test("running out for the day and being asked to wait a minute are told apart", async () => {
  for (const [body, code] of [
    ["Daily free limit reached", "daily-limit"],
    ['"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"', "daily-limit"],
    ['"quotaId": "GenerateContentInputTokensPerModelPerMinute-FreeTier"', "rate-limit"],
  ]) {
    const tried = relay(refuse(429, body));
    await expect(generate(prompt, handlers())).rejects.toMatchObject({ code });
    expect(tried).toHaveLength(FREE_MODELS.length);
  }
});

test("a refused relay key isn't blamed on the user", async () => {
  relay({ [first]: () => new Response("", { status: 401 }) });
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "unavailable" });
});

test("an overloaded model hands over at once, since the relay has already retried", async () => {
  const tried = relay({ [first]: () => new Response("", { status: 503 }), [second]: good });
  expect((await generate(prompt, handlers())).model).toBe(FREE_MODELS[1].name);
  expect(tried).toEqual([first, second]);
  relay(refuse(503, ""));
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "unavailable" });
});

test("a region the relay can't serve is explained, without trying every model", async () => {
  const tried = relay(refuse(451, "Not available in this region"));
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "region" });
  expect(tried).toEqual([first]);
});

test("an empty reply is an error, not a blank summary", async () => {
  relay({ [first]: stream("", "STOP") });
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "empty" });
});

test("a reply that stops early is kept and marked, or handed over if nothing had arrived", async () => {
  const tried = relay({ [first]: stream("Hal") });
  expect(await generate(prompt, handlers())).toMatchObject({ text: "Hal", cutOff: true });
  expect(tried).toEqual([first]);

  relay({ [first]: () => new Response(""), [second]: good });
  expect(await generate(prompt, handlers())).toMatchObject({
    text: "Hi",
    cutOff: false,
    model: FREE_MODELS[1].name,
  });
});

test("your own key goes straight to the provider, and is required", async () => {
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, engine: "key", provider: "openai" } });
  await expect(generate(prompt, handlers())).rejects.toMatchObject({ code: "no-key" });
  useSettings.setState({ keys: { google: "", openai: "sk", anthropic: "" } });
  const fetch = vi.fn<(url: string) => Promise<Response>>(
    async () =>
      new Response(
        'data: {"type":"response.output_text.delta","delta":"Hi"}\n\ndata: {"type":"response.completed"}\n\n',
      ),
  );
  vi.stubGlobal("fetch", fetch);
  await generate(prompt, handlers());
  expect(fetch.mock.calls[0][0]).toBe("https://api.openai.com/v1/responses");
});

test("a model that writes nothing is given up on, and one that has begun is not", async () => {
  vi.useFakeTimers();
  try {
    const tried: string[] = [];
    vi.stubGlobal("fetch", (url: string, { signal }: RequestInit) => {
      const model = /models\/([^:]+):/.exec(url)![1];
      tried.push(model);
      if (model === first)
        return new Promise((_, reject) =>
          signal!.addEventListener("abort", () => reject(signal!.reason as Error)),
        );
      const event = (text: string, finishReason?: string) =>
        new TextEncoder().encode(
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] })}\n\n`,
        );
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(event("Slow, "));
          setTimeout(() => {
            controller.enqueue(event("but fine", "STOP"));
            controller.close();
          }, 90_000);
        },
      });
      return Promise.resolve(new Response(body));
    });
    const reply = generate(prompt, handlers());
    await vi.advanceTimersByTimeAsync(140_000);
    expect(await reply).toMatchObject({ text: "Slow, but fine", cutOff: false });
    expect(tried).toEqual([first, second]);
  } finally {
    vi.useRealTimers();
  }
});

test("a saved choice of a model no longer offered goes back to the default", async () => {
  for (const freeModel of ["gemma-4-26b-a4b-it", "gemma-4-31b-it"]) {
    vi.stubGlobal("chrome", {
      storage: {
        onChanged: { addListener: () => {} },
        local: { get: async () => ({ settings: { freeModel, tone: "Casual" } }) },
        sync: { get: async () => ({}) },
      },
    });
    await initSettings();
    expect(useSettings.getState().settings).toMatchObject({ freeModel: first, tone: "Casual" });
  }
});

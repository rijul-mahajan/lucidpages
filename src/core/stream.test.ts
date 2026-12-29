import { afterEach, expect, test, vi } from "vitest";
import { AppError } from "./errors";
import { readEvents, streamReply, type Target } from "./stream";

afterEach(() => vi.unstubAllGlobals());

const bytes = (...chunks: (string | Uint8Array)[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks)
        controller.enqueue(typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk);
      controller.close();
    },
  });

async function reply(provider: Target["provider"], response: () => Response, model = "m") {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    response(),
  );
  vi.stubGlobal("fetch", fetch);
  const target: Target = { provider, model, key: "k", baseUrl: "https://api.test" };
  const prompt = { system: "S", turns: [{ role: "user" as const, content: "Q" }] };
  let text = "";
  let error: unknown;
  try {
    for await (const delta of streamReply(target, prompt, new AbortController().signal))
      text += delta;
  } catch (caught) {
    error = caught;
  }
  const [url, init] = fetch.mock.calls[0];
  return { text, error, url, init, body: JSON.parse(init.body as string), calls: fetch.mock.calls };
}

test("events survive chunks that split lines and characters", async () => {
  const line = new TextEncoder().encode('data: {"t":"é"}\r\n\r\ndata: [DONE]\n{"n":1}');
  const events = [];
  // One byte at a time is the harshest split there is.
  for await (const event of readEvents(bytes(...Array.from(line, (byte) => Uint8Array.of(byte)))))
    events.push(event);
  expect(events).toEqual([{ t: "é" }, { n: 1 }]);
});

test("Google: skips thoughts, and puts Gemma 3's instructions in the first turn", async () => {
  const stream = () =>
    new Response(
      bytes(
        'data: {"candidates":[{"content":{"parts":[{"text":"hmm","thought":true},{"text":"Hi"}]},"finishReason":"STOP"}]}\n\n',
      ),
    );
  const gemma = await reply("google", stream, "gemma-3-27b-it");
  expect(gemma.text).toBe("Hi");
  expect(gemma.body.systemInstruction).toBeUndefined();
  expect(gemma.body.contents[0].parts[0].text).toBe("S\n\nQ");
  const newer = await reply("google", stream, "gemma-4-31b-it");
  expect(newer.body.systemInstruction.parts[0].text).toBe("S");
  expect(newer.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
  expect(gemma.body.generationConfig.thinkingConfig).toBeUndefined();
});

test("OpenAI: reads deltas and doesn't let responses be stored", async () => {
  const { text, body, init } = await reply(
    "openai",
    () => new Response(bytes('data: {"type":"response.output_text.delta","delta":"Hi"}\n\n')),
  );
  expect(text).toBe("Hi");
  expect(body.store).toBe(false);
  expect(new Headers(init.headers).get("authorization")).toBe("Bearer k");
});

test("Anthropic: sends the browser header and reports errors inside the stream", async () => {
  const { text, error, init } = await reply(
    "anthropic",
    () =>
      new Response(
        bytes(
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n\n',
          'data: {"type":"error","error":{"type":"overloaded_error","message":"busy"}}\n\n',
        ),
      ),
  );
  expect(text).toBe("Hi");
  expect((error as AppError).code).toBe("cut-off");
  expect(new Headers(init.headers).get("anthropic-dangerous-direct-browser-access")).toBe("true");
});

test("Ollama: reads newline-delimited JSON and asks for a big enough window", async () => {
  const { text, url, body } = await reply(
    "ollama",
    () => new Response(bytes('{"message":{"content":"Hi"}}\n{"message":{"content":"!"}}\n')),
  );
  expect(text).toBe("Hi!");
  expect(url).toBe("https://api.test/api/chat");
  expect(body.options.num_ctx).toBeGreaterThan(2000);
});

test.each([
  ["google", 400, "API key not valid. Please pass a valid API key.", "bad-key"],
  ["openai", 401, "Incorrect API key", "bad-key"],
  ["openai", 404, "no such model", "no-model"],
  ["openai", 400, '{"code":"context_length_exceeded"}', "too-long"],
  ["anthropic", 429, "", "rate-limit"],
  ["ollama", 403, "", "ollama"],
  ["openai", 429, '{"error":{"code":"insufficient_quota"}}', "no-credit"],
  ["anthropic", 400, "Your credit balance is too low to access the API", "no-credit"],
  ["google", 429, "You exceeded your current quota, please check your billing", "rate-limit"],
] as const)("%s %i %s is reported as %4$s", async (provider, status, body, code) => {
  const { error } = await reply(provider, () => new Response(body, { status }));
  expect((error as AppError).code).toBe(code);
});

const google = (text: string, finishReason?: string) =>
  `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] })}\n\n`;
const overloaded = 'data: {"error":{"code":503,"message":"high demand"}}\n\n';

test.each([
  ["google", [google("Hi", "STOP")], undefined],
  ["google", [google("Hi")], "cut-off"],
  ["google", [google("Hi", "MAX_TOKENS")], "cut-off"],
  ["google", [google("Hi"), overloaded], "cut-off"],
  ["google", [overloaded], "unavailable"],
  ["google", [google("", "PROHIBITED_CONTENT")], "blocked"],
  ["google", [google("Hi"), 'data: {"candi'], "cut-off"],
  ["openai", ['data: {"type":"response.completed"}\n\n'], undefined],
  ["openai", ['data: {"type":"response.incomplete"}\n\n'], "cut-off"],
  [
    "anthropic",
    ['data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n'],
    undefined,
  ],
  [
    "anthropic",
    ['data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\n'],
    "cut-off",
  ],
  ["ollama", ['{"message":{"content":""},"done":true,"done_reason":"stop"}\n'], undefined],
  ["ollama", ['{"message":{"content":""},"done":true,"done_reason":"length"}\n'], "cut-off"],
] as const)("%s %j ends as %s", async (provider, events, code) => {
  const { error } = await reply(provider, () => new Response(bytes(...events)));
  expect((error as AppError | undefined)?.code).toBe(code);
});

test("a connection lost midway is a cut-off", async () => {
  let sent = false;
  const dropped = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent) return controller.error(new TypeError("network error"));
      sent = true;
      controller.enqueue(new TextEncoder().encode(google("Hi")));
    },
  });
  const { text, error } = await reply("google", () => new Response(dropped));
  expect(text).toBe("Hi");
  expect((error as AppError).code).toBe("cut-off");
});

test("a server error is retried once", async () => {
  const { error, calls } = await reply("openai", () => new Response("", { status: 503 }));
  expect((error as AppError).code).toBe("unavailable");
  expect(calls).toHaveLength(2);
});

test("a reply Google stops says why, for the log", async () => {
  const event = {
    candidates: [{ content: { parts: [{ text: "Hi" }] }, finishReason: "RECITATION" }],
  };
  const { text, error } = await reply(
    "google",
    () => new Response(`data: ${JSON.stringify(event)}\n\n`),
  );
  expect(text).toBe("Hi");
  expect(error).toMatchObject({ code: "cut-off", message: expect.stringContaining("RECITATION") });
});

import { AppError, errorFromResponse, isAbort } from "./errors";
import type { Provider } from "./models";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface Prompt {
  system: string;
  turns: ChatTurn[];
}

export interface Target {
  provider: Provider;
  model: string;
  key: string;
  baseUrl: string;
  /** Told how many free requests are left today, when the relay says. */
  onLeft?: (left: number) => void;
}

const MAX_OUTPUT = 8192;

interface Wire {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  /** Extracts new text from one decoded event. Throws on in-band errors. */
  read: (event: never) => string | undefined;
  /** Whether this event says the reply is whole. A connection can close without one. */
  done: (event: never) => boolean;
}

export const BASE_URLS = {
  google: "https://generativelanguage.googleapis.com",
  openai: "https://api.openai.com",
  anthropic: "https://api.anthropic.com",
};

interface GoogleEvent {
  error?: { code?: number; message?: string };
  promptFeedback?: { blockReason?: string };
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
}
interface OpenAIEvent {
  type: string;
  delta?: string;
  message?: string;
  response?: { error?: { message?: string } };
}
interface AnthropicEvent {
  type: string;
  delta?: { type?: string; text?: string; stop_reason?: string };
  error?: { type?: string; message?: string };
}
interface OllamaEvent {
  message?: { content?: string };
  done?: boolean;
  done_reason?: string;
  error?: string;
}

/** The reasons Google gives for stopping a reply because of what it says. */
const BLOCKED = /^(SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII)$/;

const WIRES: Record<Provider, (target: Target, prompt: Prompt) => Wire> = {
  google: ({ model, key, baseUrl }, { system, turns }) => {
    // Gemma 3 has no system role, so its instructions lead the first turn. Gemma 4 has one,
    // and without it spends a minute or more thinking over the instructions first.
    const inTurn = model.startsWith("gemma-3");
    const contents = turns.map(({ role, content }, index) => ({
      role: role === "assistant" ? "model" : "user",
      parts: [{ text: inTurn && index === 0 ? `${system}\n\n${content}` : content }],
    }));
    return {
      url: `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      headers: { "x-goog-api-key": key },
      body: {
        ...(inTurn ? {} : { systemInstruction: { parts: [{ text: system }] } }),
        contents,
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT,
          temperature: 0.4,
          // Gemma 4 only knows on and off, and this is off. Flash-Lite is minimal already.
          ...(model.startsWith("gemma-4") && { thinkingConfig: { thinkingLevel: "minimal" } }),
        },
      },
      read: (event: GoogleEvent) => {
        if (event.error)
          throw errorFromResponse(event.error.code ?? 500, event.error.message ?? "");
        const candidate = event.candidates?.[0];
        if (event.promptFeedback?.blockReason || BLOCKED.test(candidate?.finishReason ?? ""))
          throw new AppError("blocked");
        return candidate?.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text ?? "")
          .join("");
      },
      done: (event: GoogleEvent) => event.candidates?.[0]?.finishReason === "STOP",
    };
  },

  openai: ({ model, key, baseUrl }, { system, turns }) => ({
    url: `${baseUrl}/v1/responses`,
    headers: { authorization: `Bearer ${key}` },
    body: {
      model,
      instructions: system,
      input: turns,
      max_output_tokens: MAX_OUTPUT,
      store: false,
      stream: true,
    },
    read: (event: OpenAIEvent) => {
      if (event.type === "error" || event.type === "response.failed")
        throw errorFromResponse(500, event.message ?? event.response?.error?.message ?? "");
      return event.type === "response.output_text.delta" ? event.delta : undefined;
    },
    done: (event: OpenAIEvent) => event.type === "response.completed",
  }),

  anthropic: ({ model, key, baseUrl }, { system, turns }) => ({
    url: `${baseUrl}/v1/messages`,
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      // Without this Anthropic rejects every request that comes from a browser.
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: { model, system, messages: turns, max_tokens: MAX_OUTPUT, stream: true },
    read: (event: AnthropicEvent) => {
      if (event.type === "error") {
        const status = event.error?.type === "rate_limit_error" ? 429 : 529;
        throw errorFromResponse(status, event.error?.message ?? "");
      }
      if (event.delta?.stop_reason === "refusal") throw new AppError("blocked");
      return event.delta?.type === "text_delta" ? event.delta.text : undefined;
    },
    done: (event: AnthropicEvent) =>
      ["end_turn", "stop_sequence"].includes(event.delta?.stop_reason ?? ""),
  }),

  ollama: ({ model, baseUrl }, { system, turns }) => {
    const characters = system.length + turns.reduce((sum, turn) => sum + turn.content.length, 0);
    return {
      url: `${baseUrl.replace(/\/+$/, "")}/api/chat`,
      headers: {},
      body: {
        model,
        stream: true,
        messages: [{ role: "system", content: system }, ...turns],
        // Ollama's small default window would silently drop most of a page.
        options: { num_ctx: Math.min(32_768, Math.ceil(characters / 3) + 2048) },
      },
      read: (event: OllamaEvent) => {
        if (event.error) throw errorFromResponse(500, event.error);
        return event.message?.content;
      },
      done: (event: OllamaEvent) => event.done === true && event.done_reason !== "length",
    };
  },
};

/** Streams a reply as text deltas, or throws an `AppError`: "cut-off" if it ends too soon. */
export async function* streamReply(
  target: Target,
  prompt: Prompt,
  signal: AbortSignal,
): AsyncGenerator<string> {
  const { url, headers, body, read, done } = WIRES[target.provider](target, prompt);
  const request = () =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    }).catch((error: unknown) => {
      if (isAbort(error)) throw error;
      throw new AppError(target.provider === "ollama" ? "ollama" : "offline", String(error));
    });

  let response = await request();
  // The relay already retries. Doing it here too would use up the daily allowance twice as fast.
  const relayed = target.key.startsWith("free:");
  if (response.status >= 500 && !relayed) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    signal.throwIfAborted();
    response = await request();
  }
  const left = response.headers.get("x-free-left");
  if (left) target.onLeft?.(Number(left));
  if (!response.ok || !response.body) {
    // Ollama answers 403 when its allowed origins don't include extensions.
    if (target.provider === "ollama" && response.status === 403) throw new AppError("ollama");
    throw errorFromResponse(response.status, await response.text());
  }
  let started = false;
  let finished = false;
  let reason = "no finish signal";
  try {
    for await (const event of readEvents(response.body)) {
      const text = read(event as never);
      finished ||= done(event as never);
      started ||= Boolean(text);
      // Google can stop a reply for its own reasons, and only says which one here.
      reason = (event as GoogleEvent).candidates?.[0]?.finishReason ?? reason;
      if (text) yield text;
    }
  } catch (error) {
    if (isAbort(error) || signal.aborted) throw error;
    const lost = !(error instanceof AppError) || (started && error.code === "unavailable");
    throw lost ? new AppError("cut-off", String(error)) : error;
  }
  signal.throwIfAborted();
  if (!finished) throw new AppError("cut-off", `The stream ended early: ${reason}`);
}

/** Decodes both server-sent events (`data: {…}`) and newline-delimited JSON. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  let buffer = "";
  const parse = (line: string): unknown[] => {
    const json = line.replace(/^data:/, "").trim();
    return json.startsWith("{") ? [JSON.parse(json)] : [];
  };
  for await (const chunk of body.pipeThrough(
    new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>,
  )) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) yield* parse(line);
  }
  yield* parse(buffer);
}

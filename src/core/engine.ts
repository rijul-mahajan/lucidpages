import { streamFromDevice } from "./device";
import { AppError, type ErrorCode } from "./errors";
import { DEVICE_MODEL_NAME, FREE_MODELS, freeModelName, type Provider } from "./models";
import { recordLeft, updatePass, useSettings, type Settings } from "./settings";
import { BASE_URLS, streamReply, type Prompt, type Target } from "./stream";

export const WORKER_URL: string =
  import.meta.env.VITE_WORKER_URL || "https://lucidpages-api.lucidpagesdev.workers.dev";

export interface Reply {
  text: string;
  /** Display name of the model that answered. */
  model: string;
  /** The model stopped early, so `text` is only the beginning. */
  cutOff: boolean;
}

interface Handlers {
  signal: AbortSignal;
  onText: (text: string) => void;
  onDownload?: (fraction: number) => void;
}

/** How much page text the chosen engine can take, in characters. */
export function contentLimit({ engine, provider }: Settings): number {
  if (engine === "device") return 14_000;
  if (engine === "key" && provider === "ollama") return 80_000;
  return Infinity;
}

export function modelLabel(settings: Settings): string {
  if (settings.engine === "device") return DEVICE_MODEL_NAME;
  if (settings.engine === "free") return freeModelName(settings.freeModel);
  return settings.models[settings.provider] || "Choose a model";
}

export function ownKeyTarget(
  provider: Provider,
  { models, ollamaUrl }: Settings,
  keys: Partial<Record<Provider, string>>,
): Target {
  const model = models[provider].trim();
  const key = keys[provider]?.trim() ?? "";
  if (!model || (provider !== "ollama" && !key)) throw new AppError("no-key");
  return {
    provider,
    model,
    key,
    baseUrl: provider === "ollama" ? ollamaUrl.trim() : BASE_URLS[provider],
  };
}

/** Runs a prompt on whichever engine the user chose, passing on the text as it grows. */
export async function generate(prompt: Prompt, handlers: Handlers): Promise<Reply> {
  const { settings, keys } = useSettings.getState();
  if (settings.engine === "free") return generateFree(prompt, handlers);

  const source =
    settings.engine === "device"
      ? streamFromDevice(
          prompt,
          settings.language,
          handlers.signal,
          handlers.onDownload ?? (() => {}),
        )
      : streamReply(ownKeyTarget(settings.provider, settings, keys), prompt, handlers.signal);
  return { ...(await collect(source, handlers)), model: modelLabel(settings) };
}

/** Long enough for a book on a busy day. Some models think for minutes without writing a word. */
const FIRST_WORDS_MS = 40_000;

/** Tries the chosen free model, then the others. The relay decides who has requests left. */
async function generateFree(prompt: Prompt, handlers: Handlers): Promise<Reply> {
  const { settings, pass } = useSettings.getState();
  // Checked here because every free request passes through, however it was started.
  if (!settings.freeConsent) throw new AppError("consent");
  // Stable, so the others keep their order.
  const candidates = [...FREE_MODELS].sort(
    (a, b) => Number(b.id === settings.freeModel) - Number(a.id === settings.freeModel),
  );

  const failures = new Map<ErrorCode, AppError>();
  for (const { id: model } of candidates) {
    let started = false;
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), FIRST_WORDS_MS);
    const signal = AbortSignal.any([handlers.signal, late.signal]);
    try {
      const target: Target = {
        provider: "google",
        model,
        key: `free:${pass}`,
        baseUrl: WORKER_URL,
        onLeft: (left) => void recordLeft(model, left),
      };
      const reply = await collect(streamReply(target, prompt, signal), {
        ...handlers,
        signal,
        onText: (partial) => {
          clearTimeout(timer);
          started = true;
          handlers.onText(partial);
        },
      });
      return { ...reply, model: freeModelName(model) };
    } catch (error) {
      if (late.signal.aborted && !handlers.signal.aborted) {
        failures.set("unavailable", new AppError("unavailable", `${model} wrote nothing in time`));
        continue;
      }
      if (started || !(error instanceof AppError)) throw error;
      // The key belongs to the service, so these aren't the user's to fix.
      if (error.code === "bad-key" || error.code === "no-model")
        throw new AppError("unavailable", error.message);
      // Another model can only help when this one is out of capacity.
      if (error.code === "cut-off") {
        failures.set("unavailable", error);
        continue;
      }
      if (error.code !== "rate-limit" && error.code !== "unavailable") throw error;
      // The relay says "daily", Google says "PerDay". Google's other limits last a minute.
      const daily = error.code === "rate-limit" && /daily|per ?day/i.test(error.message);
      const code = !daily ? error.code : /sign in/i.test(error.message) ? "sign-in" : "daily-limit";
      // Asking someone with a pass to sign in means that the pass has expired.
      if (code === "sign-in" && useSettings.getState().pass) await updatePass("");
      if (daily) await recordLeft(model, 0);
      failures.set(code, error);
    } finally {
      clearTimeout(timer);
    }
  }
  // Report whichever is soonest over.
  for (const code of ["sign-in", "rate-limit", "unavailable"] as const)
    if (failures.has(code)) throw new AppError(code, failures.get(code)!.message);
  throw new AppError("daily-limit");
}

async function collect(
  source: AsyncGenerator<string>,
  handlers: Handlers,
): Promise<Omit<Reply, "model">> {
  let text = "";
  let cutOff = false;
  try {
    for await (const delta of source) {
      text += delta;
      handlers.onText(text);
    }
  } catch (error) {
    // What did arrive is still worth reading.
    cutOff = error instanceof AppError && error.code === "cut-off" && text.trim() !== "";
    if (!cutOff) throw error;
    console.warn("[LucidPages]", error);
  }
  // Some streams end quietly when aborted instead of throwing.
  handlers.signal.throwIfAborted();
  if (!text.trim()) throw new AppError("empty");
  return { text, cutOff };
}

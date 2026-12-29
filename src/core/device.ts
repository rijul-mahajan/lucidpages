import { AppError } from "./errors";
import type { Prompt } from "./stream";

/** The parts of Chrome's built-in Prompt API that we use. */
interface LanguageModelApi {
  availability(options: object): Promise<DeviceStatus>;
  create(options: object): Promise<{
    promptStreaming(text: string, options: { signal: AbortSignal }): ReadableStream<string>;
    destroy(): void;
  }>;
}

export type DeviceStatus = "available" | "downloadable" | "downloading" | "unavailable";

const LANGUAGE_CODES: Record<string, string> = {
  English: "en",
  Spanish: "es",
  Japanese: "ja",
  German: "de",
  French: "fr",
};

function api(): LanguageModelApi | undefined {
  return (globalThis as { LanguageModel?: LanguageModelApi }).LanguageModel;
}

function languageOptions(language: string) {
  const languages = [...new Set(["en", LANGUAGE_CODES[language] ?? "en"])];
  return {
    expectedInputs: [{ type: "text", languages }],
    expectedOutputs: [{ type: "text", languages: [LANGUAGE_CODES[language] ?? "en"] }],
  };
}

export async function deviceStatus(language = "English"): Promise<DeviceStatus> {
  return (await api()?.availability(languageOptions(language))) ?? "unavailable";
}

export async function* streamFromDevice(
  { system, turns }: Prompt,
  language: string,
  signal: AbortSignal,
  onDownload: (fraction: number) => void,
): AsyncGenerator<string> {
  const model = api();
  if (!model || (await deviceStatus(language)) === "unavailable")
    throw new AppError("device-unavailable");

  const session = await model.create({
    ...languageOptions(language),
    signal,
    initialPrompts: [{ role: "system", content: system }, ...turns.slice(0, -1)],
    monitor: (monitor: EventTarget) =>
      monitor.addEventListener("downloadprogress", (event) =>
        onDownload((event as ProgressEvent).loaded),
      ),
  });
  try {
    for await (const chunk of session.promptStreaming(turns[turns.length - 1].content, { signal }))
      yield chunk;
  } catch (error) {
    if (error instanceof Error && error.name === "QuotaExceededError")
      throw new AppError("too-long");
    throw error;
  } finally {
    session.destroy();
  }
}

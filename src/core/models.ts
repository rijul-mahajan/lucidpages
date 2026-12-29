export type Engine = "free" | "key" | "device";
export type Provider = "google" | "openai" | "anthropic" | "ollama";

export interface FreeModel {
  id: string;
  name: string;
  note: string;
  perDay: number;
}

/** In the order they stand in for each other. Keep in step with `worker/src/policy.ts`. */
export const FREE_MODELS: FreeModel[] = [
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    note: "Best for most pages. Usually the quickest, and takes long documents.",
    perDay: 10,
  },
  {
    id: "gemini-3.1-flash-lite",
    name: "Gemini 3.1 Flash-Lite",
    note: "The previous version. A good backup that also takes long documents.",
    perDay: 10,
  },
];

export const PROVIDERS: Record<
  Provider,
  { name: string; defaultModel: string; keyHint: string; url: string }
> = {
  google: {
    name: "Google",
    defaultModel: "gemini-3.5-flash-lite",
    keyHint: "AIza…",
    url: "https://aistudio.google.com/apikey",
  },
  openai: {
    name: "OpenAI",
    defaultModel: "gpt-6-luna",
    keyHint: "sk-…",
    url: "https://platform.openai.com/api-keys",
  },
  anthropic: {
    name: "Anthropic",
    defaultModel: "claude-haiku-5-5",
    keyHint: "sk-ant-…",
    url: "https://platform.claude.com/settings/keys",
  },
  ollama: {
    name: "Ollama",
    defaultModel: "",
    keyHint: "",
    url: "https://ollama.com/library",
  },
};

export const DEVICE_MODEL_NAME = "Gemini Nano";

export function freeModelName(id: string): string {
  return FREE_MODELS.find((model) => model.id === id)?.name ?? id;
}

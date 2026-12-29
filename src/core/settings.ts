import { create } from "zustand";
import { DEFAULT_CONTROLS, type PageControls } from "./controls";
import { FREE_MODELS, PROVIDERS, type Engine, type Provider } from "./models";
import { quotaDay } from "./text";

export const LENGTHS = ["Short", "Medium", "Long"] as const;
export const FORMATS = ["Overview", "Key points", "Headline", "Teaser"] as const;
export const TONES = [
  "Professional",
  "Casual",
  "Academic",
  "Creative",
  "Direct",
  "Simple",
] as const;
export const SAME_LANGUAGE = "Same as the page";
export const LANGUAGES = [
  SAME_LANGUAGE,
  "English",
  "Arabic",
  "Bengali",
  "Chinese (Simplified)",
  "Chinese (Traditional)",
  "Dutch",
  "French",
  "German",
  "Gujarati",
  "Hindi",
  "Indonesian",
  "Italian",
  "Japanese",
  "Korean",
  "Marathi",
  "Polish",
  "Portuguese",
  "Russian",
  "Spanish",
  "Tamil",
  "Telugu",
  "Turkish",
  "Ukrainian",
  "Urdu",
  "Vietnamese",
];

export type Theme = "system" | "light" | "dark";

export interface Settings {
  engine: Engine;
  freeModel: string;
  /** Agreed that Google may use and review what the free models are sent. */
  freeConsent: boolean;
  provider: Provider;
  models: Record<Provider, string>;
  ollamaUrl: string;
  length: (typeof LENGTHS)[number];
  format: (typeof FORMATS)[number];
  tone: (typeof TONES)[number];
  language: string;
  customPrompt: string;
  /** Highlight what a summary rests on, on the page itself. */
  marks: boolean;
  /** Keep the text of pages that are summarized or asked about. */
  memory: boolean;
  /** Memory has been offered, or changed in Settings, so it isn't offered again. */
  memoryAsked: boolean;
  theme: Theme;
}

export type Keys = Record<Exclude<Provider, "ollama">, string>;

export interface Usage {
  day: string;
  /** What the relay last said is left, per model. */
  left: Record<string, number>;
}

export const DEFAULT_SETTINGS: Settings = {
  engine: "free",
  freeModel: FREE_MODELS[0].id,
  freeConsent: false,
  provider: "google",
  models: {
    google: PROVIDERS.google.defaultModel,
    openai: PROVIDERS.openai.defaultModel,
    anthropic: PROVIDERS.anthropic.defaultModel,
    ollama: "",
  },
  ollamaUrl: "http://localhost:11434",
  length: "Medium",
  format: "Overview",
  tone: "Professional",
  language: SAME_LANGUAGE,
  customPrompt: "",
  marks: true,
  memory: false,
  memoryAsked: false,
  theme: "system",
};
const NO_KEYS: Keys = { google: "", openai: "", anthropic: "" };

interface SettingsState {
  ready: boolean;
  settings: Settings;
  keys: Keys;
  /** Proves to the relay that someone signed in, without saying who. Empty otherwise. */
  pass: string;
  usage: Usage;
  controls: PageControls;
}

export const useSettings = create<SettingsState>(() => ({
  ready: false,
  settings: DEFAULT_SETTINGS,
  keys: NO_KEYS,
  pass: "",
  usage: { day: quotaDay(), left: {} },
  controls: DEFAULT_CONTROLS,
}));

/** The saved model may have been withdrawn since. */
function withOfferedModel(settings: Settings): Settings {
  return FREE_MODELS.some(({ id }) => id === settings.freeModel)
    ? settings
    : { ...settings, freeModel: DEFAULT_SETTINGS.freeModel };
}

/** Loads settings and keeps this page in step with changes made in any other. */
export async function initSettings(): Promise<void> {
  const apply = (local: Record<string, unknown>, sync: Record<string, unknown>) =>
    useSettings.setState((state) => ({
      ready: true,
      settings: withOfferedModel({ ...state.settings, ...(local.settings as Partial<Settings>) }),
      keys: { ...state.keys, ...(local.keys as Partial<Keys>) },
      pass: (local.pass as string | undefined) ?? state.pass,
      usage: { ...state.usage, ...(local.usage as Partial<Usage>) },
      controls: { ...state.controls, ...(sync.controls as Partial<PageControls>) },
    }));

  chrome.storage.onChanged.addListener((changes, area) => {
    const next = Object.fromEntries(
      Object.entries(changes).map(([key, change]) => [key, change.newValue]),
    );
    if (area === "local") apply(next, {});
    if (area === "sync") apply({}, next);
  });
  const [local, sync] = await Promise.all([
    chrome.storage.local.get(["settings", "keys", "pass", "usage"]),
    chrome.storage.sync.get("controls"),
  ]);
  apply(local, sync);
}

export async function updateSettings(partial: Partial<Settings>): Promise<void> {
  const settings = { ...useSettings.getState().settings, ...partial };
  useSettings.setState({ settings });
  await chrome.storage.local.set({ settings });
}

export async function updateKeys(partial: Partial<Keys>): Promise<void> {
  const keys = { ...useSettings.getState().keys, ...partial };
  useSettings.setState({ keys });
  await chrome.storage.local.set({ keys });
}

export async function updateControls(partial: Partial<PageControls>): Promise<void> {
  const controls = { ...useSettings.getState().controls, ...partial };
  useSettings.setState({ controls });
  await chrome.storage.sync.set({ controls });
}

/** Signs in with a pass, or out without one. Either way another daily limit applies. */
export async function updatePass(pass: string): Promise<void> {
  const usage: Usage = { day: quotaDay(), left: {} };
  useSettings.setState({ pass, usage });
  await chrome.storage.local.set({ pass, usage });
}

export function remainingToday(usage: Usage, model: string): number {
  const limit = FREE_MODELS.find((m) => m.id === model)?.perDay ?? 0;
  return usage.day === quotaDay() ? (usage.left[model] ?? limit) : limit;
}

export async function recordLeft(model: string, left: number): Promise<void> {
  const { usage } = useSettings.getState();
  const day = quotaDay();
  const next: Usage = { day, left: { ...(usage.day === day && usage.left), [model]: left } };
  useSettings.setState({ usage: next });
  await chrome.storage.local.set({ usage: next });
}

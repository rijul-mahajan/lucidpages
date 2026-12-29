import { DEFAULT_CONTROLS, type PageControls } from "./controls";
import { addToStats, type Entry, type Message, type Stats } from "./history";
import { FREE_MODELS } from "./models";
import type { PageType } from "./page";
import { DEFAULT_SETTINGS, LENGTHS, type Keys, type Settings } from "./settings";
import { dayKey, siteOf } from "./text";

/** Storage written by builds from before the 2.0 rebuild. */
export interface LegacyStorage {
  preferences?: {
    aiTier?: "cloud-free" | "byok" | "local";
    selectedModel?: string;
    quickAccessEnabled?: boolean;
    highlightMenuEnabled?: boolean;
    summaryLength?: string;
    summaryFormat?: string;
    summaryTone?: string;
    customSummaryPrompt?: string;
  };
  byokCredentials?: {
    googleApiKey?: string;
    openaiApiKey?: string;
    anthropicApiKey?: string;
    ollamaEndpoint?: string;
    ollamaModel?: string;
  };
  summaryHistory?: LegacyEntry[];
  chatHistory?: LegacyEntry[];
}
interface LegacyEntry {
  id: string;
  url: string;
  title: string;
  siteName: string;
  createdAt: number;
  modelUsed: string;
  summary?: string;
  pageType?: PageType;
  wordCount?: number;
  timeSaved?: number;
  originalReadingTime?: number;
  chatMessages?: Message[];
}

export const LEGACY_KEYS = [
  "preferences",
  "byokCredentials",
  "summaryHistory",
  "chatHistory",
  "dailyUsage",
  "fabPosition",
  "installedAt",
];

/** Names this version uses, which a 1.x build may have used for something else. */
const OWN_KEYS = ["settings", "keys", "history", "stats", "usage"];

/**
 * Moves 1.x data out of the way of ours. Nothing is known about how 1.x stored things, so it is kept
 * under another name rather than read or deleted.
 */
export function setAside(stored: Record<string, unknown>, previousVersion = "") {
  if (!previousVersion.startsWith("1.")) return { kept: {}, moved: [] };
  const moved = OWN_KEYS.filter((key) => key in stored);
  return { kept: Object.fromEntries(moved.map((key) => [`v1:${key}`, stored[key]])), moved };
}

/** Keeps the values of an object that are text or switches, which is all ours ever were. */
function textOnly<T extends object>(value: T | undefined): Partial<T> {
  return Object.fromEntries(
    Object.entries(value ?? {}).filter(([, item]) => ["string", "boolean"].includes(typeof item)),
  ) as Partial<T>;
}

const timeOf = (value: unknown) => new Date(value as string | number).getTime();

/** Leaves out anything that isn't what it should be, instead of failing on it. */
function usable(entries: unknown): LegacyEntry[] {
  if (!Array.isArray(entries)) return [];
  return (entries as Partial<LegacyEntry>[]).flatMap((entry) => {
    if (typeof entry?.url !== "string" || !timeOf(entry.createdAt)) return [];
    const messages = Array.isArray(entry.chatMessages) ? entry.chatMessages : [];
    return {
      ...entry,
      id: String(entry.id ?? crypto.randomUUID()),
      url: entry.url,
      title: String(entry.title ?? entry.url),
      siteName: String(entry.siteName ?? siteOf(entry.url)),
      createdAt: timeOf(entry.createdAt),
      modelUsed: String(entry.modelUsed ?? ""),
      summary: typeof entry.summary === "string" ? entry.summary : "",
      chatMessages: messages.filter((message) => typeof message?.content === "string"),
    };
  });
}

/** Keys whose contents were carried over in full, and so can go. */
export function convertedKeys(old: LegacyStorage): string[] {
  const whole = (entries: unknown) =>
    entries === undefined || (Array.isArray(entries) && usable(entries).length === entries.length);
  return LEGACY_KEYS.filter(
    (key) => (key !== "summaryHistory" && key !== "chatHistory") || whole(old[key]),
  );
}

export function migrateLegacy(old: LegacyStorage): {
  local: { settings: Settings; keys: Keys; history: Entry[]; stats: Stats };
  controls: PageControls;
} {
  const prefs = textOnly(old.preferences);
  const creds = textOnly(old.byokCredentials);
  const provider = (
    {
      "gpt-5-nano": "openai",
      "claude-haiku-4-5": "anthropic",
      "ollama/model": "ollama",
    } as const
  )[prefs.selectedModel ?? ""];
  const formats: Record<string, Settings["format"]> = {
    "Key Points": "Key points",
    Headline: "Headline",
    Teaser: "Teaser",
  };
  const tones: Record<string, Settings["tone"]> = {
    Casual: "Casual",
    Academic: "Academic",
    Creative: "Creative",
    Direct: "Direct",
    ELI5: "Simple",
  };

  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    engine: ({ byok: "key", local: "device" } as const)[prefs.aiTier as "byok" | "local"] ?? "free",
    freeModel:
      FREE_MODELS.find((model) => model.id === prefs.selectedModel)?.id ??
      DEFAULT_SETTINGS.freeModel,
    provider: provider ?? "google",
    models: { ...DEFAULT_SETTINGS.models, ollama: creds.ollamaModel ?? "" },
    ollamaUrl: creds.ollamaEndpoint || DEFAULT_SETTINGS.ollamaUrl,
    length: LENGTHS.find((length) => length === prefs.summaryLength) ?? "Medium",
    format: formats[prefs.summaryFormat ?? ""] ?? "Overview",
    tone: tones[prefs.summaryTone ?? ""] ?? "Professional",
    customPrompt: prefs.customSummaryPrompt ?? "",
  };

  const toEntry = (entry: LegacyEntry): Entry => ({
    id: entry.id,
    kind: "page",
    url: entry.url,
    title: entry.title,
    site: entry.siteName,
    type: entry.pageType ?? "article",
    words: entry.wordCount ?? 0,
    updatedAt: entry.createdAt,
    model: entry.modelUsed,
    style: "",
    summary: entry.summary ?? "",
    messages: (entry.chatMessages ?? []).map(({ id, role, content }) => ({ id, role, content })),
  });
  const summaries = usable(old.summaryHistory).map(toEntry);
  // Those builds stored a chat about a summary twice. Keep only chats that aren't already in a summary.
  const known = new Set(summaries.flatMap((entry) => entry.messages.map((message) => message.id)));
  const chats = usable(old.chatHistory)
    .map(toEntry)
    .filter((entry) => !entry.messages.some((message) => known.has(message.id)));

  const stats = usable(old.summaryHistory).reduce<Stats>(
    (all, entry) =>
      typeof entry.originalReadingTime !== "number"
        ? all
        : addToStats(
            all,
            dayKey(new Date(entry.createdAt)),
            entry.pageType ?? "article",
            entry.originalReadingTime,
            entry.timeSaved ?? 0,
          ),
    {},
  );

  return {
    local: {
      settings,
      keys: {
        google: creds.googleApiKey ?? "",
        openai: creds.openaiApiKey ?? "",
        anthropic: creds.anthropicApiKey ?? "",
      },
      history: [...summaries, ...chats].sort((a, b) => b.updatedAt - a.updatedAt),
      stats,
    },
    controls: {
      ...DEFAULT_CONTROLS,
      button: prefs.quickAccessEnabled !== false,
      selection: prefs.highlightMenuEnabled !== false,
    },
  };
}

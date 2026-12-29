import { expect, test } from "vitest";
import { convertedKeys, migrateLegacy, setAside, type LegacyStorage } from "./migrate";
import { DEFAULT_SETTINGS } from "./settings";

const chat = {
  id: "h1",
  url: "https://a.com",
  title: "A",
  siteName: "a.com",
  createdAt: 2,
  modelUsed: "gemma",
  chatMessages: [{ id: "m1", role: "user" as const, content: "Why?" }],
};

test("older settings, keys and history carry over", () => {
  const { local, controls } = migrateLegacy({
    preferences: {
      aiTier: "byok",
      selectedModel: "claude-haiku-4-5",
      summaryLength: "Long",
      summaryTone: "ELI5",
      quickAccessEnabled: false,
    },
    byokCredentials: { anthropicApiKey: "k", ollamaModel: "llama3" },
    summaryHistory: [
      { ...chat, summary: "S", wordCount: 900, originalReadingTime: 4, timeSaved: 3 },
    ],
    // The same conversation, which older builds saved a second time.
    chatHistory: [
      { ...chat, id: "c1" },
      {
        ...chat,
        id: "c2",
        createdAt: 3,
        chatMessages: [{ id: "m2", role: "user", content: "Who?" }],
      },
    ],
  });
  expect(local.settings).toMatchObject({
    engine: "key",
    provider: "anthropic",
    length: "Long",
    tone: "Simple",
  });
  expect(local.settings.models.ollama).toBe("llama3");
  expect(local.keys.anthropic).toBe("k");
  expect(local.history.map((entry) => entry.id)).toEqual(["c2", "h1"]);
  expect(Object.values(local.stats)[0]).toMatchObject({ summaries: 1, minutesSaved: 3 });
  expect(controls.button).toBe(false);
  expect(controls.selection).toBe(true);
});

test("an empty older profile becomes the defaults", () => {
  expect(migrateLegacy({}).local.settings).toEqual(DEFAULT_SETTINGS);
});

test("damaged or unfamiliar history is skipped, and kept where it was", () => {
  const old = {
    summaryHistory: [
      { ...chat, summary: "S", createdAt: "2025-03-01T10:00:00Z", chatMessages: "none" },
      { ...chat, id: "bad", url: undefined },
      null,
    ],
    chatHistory: { not: "a list" },
    preferences: { customSummaryPrompt: 5, summaryLength: "Long" },
  } as unknown as LegacyStorage;
  const { local } = migrateLegacy(old);
  expect(local.settings).toMatchObject({ customPrompt: "", length: "Long" });
  expect(local.history).toMatchObject([{ id: "h1", summary: "S", messages: [] }]);
  expect(local.history[0].updatedAt).toBe(Date.UTC(2025, 2, 1, 10));
  expect(convertedKeys(old)).not.toContain("summaryHistory");
  expect(convertedKeys(old)).not.toContain("chatHistory");
  expect(convertedKeys({ summaryHistory: [chat] })).toContain("summaryHistory");
});

test("1.x data under our names is moved aside, and later versions' data left alone", () => {
  const stored = { history: "?", theme: "dark" };
  expect(setAside(stored, "1.7.1")).toEqual({ kept: { "v1:history": "?" }, moved: ["history"] });
  expect(setAside(stored, "2.0.0").moved).toEqual([]);
  expect(setAside(stored).moved).toEqual([]);
});

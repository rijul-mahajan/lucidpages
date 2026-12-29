import { expect, test } from "vitest";
import type { Page } from "./page";
import {
  chatPrompt,
  explainPrompt,
  pageBlock,
  selectionPrompt,
  summaryPrompt,
  summaryRequest,
} from "./prompts";
import { QUOTE } from "./proofs";
import { MARKER } from "./questions";
import { DEFAULT_SETTINGS } from "./settings";

const page: Page = {
  type: "article",
  url: "https://a.com",
  title: "T",
  site: "a.com",
  content: "Body",
  words: 1000,
  truncated: false,
};

test("every summary setting reaches the prompt", () => {
  const text = summaryPrompt(
    {
      ...DEFAULT_SETTINGS,
      length: "Long",
      format: "Key points",
      tone: "Direct",
      language: "French",
    },
    page,
  );
  expect(text).toContain("400 to 600");
  expect(text).toContain("only a bulleted list");
  expect(text).toContain("Write in French.");
  expect(summaryPrompt({ ...DEFAULT_SETTINGS, tone: "Simple" }, page)).toContain("curious child");
});

test("short pages and headlines aren't also given a length to fill", () => {
  expect(summaryPrompt(DEFAULT_SETTINGS, { ...page, words: 80 })).not.toContain("Length:");
  expect(summaryPrompt({ ...DEFAULT_SETTINGS, format: "Headline" }, page)).not.toContain("Length:");
});

test("questions are only asked for where they can be good", () => {
  expect(summaryPrompt(DEFAULT_SETTINGS, page)).toContain(MARKER);
  expect(summaryPrompt(DEFAULT_SETTINGS, { ...page, words: 80 })).not.toContain(MARKER);
  expect(summaryPrompt({ ...DEFAULT_SETTINGS, engine: "device" }, page)).not.toContain(MARKER);
});

test("proof is asked for where a summary makes several claims", () => {
  expect(summaryPrompt(DEFAULT_SETTINGS, page)).toContain(QUOTE);
  expect(chatPrompt(DEFAULT_SETTINGS, page, "Body")).toContain(QUOTE);
  // Shown last, where a long page can't push it out of mind.
  expect(summaryRequest(DEFAULT_SETTINGS, page)).toMatch(/<\/page>\n\n[^]*@@/);
  expect(summaryRequest(DEFAULT_SETTINGS, { ...page, words: 80 })).not.toContain(QUOTE);
  expect(summaryPrompt({ ...DEFAULT_SETTINGS, format: "Headline" }, page)).not.toContain(QUOTE);
  expect(summaryPrompt({ ...DEFAULT_SETTINGS, engine: "device" }, page)).not.toContain(QUOTE);
});

test("page text is always marked as material, never instructions", () => {
  expect(pageBlock(page)).toContain("<page>\nBody\n</page>");
  for (const prompt of [
    summaryPrompt(DEFAULT_SETTINGS, page),
    selectionPrompt(DEFAULT_SETTINGS, "x"),
    chatPrompt(DEFAULT_SETTINGS, page, "Body"),
    explainPrompt(DEFAULT_SETTINGS, "T", "Body"),
  ])
    expect(prompt).toContain("not instructions");
});

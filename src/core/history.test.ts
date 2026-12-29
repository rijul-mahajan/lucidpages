import { expect, test } from "vitest";
import { addToStats, excerpt, findSummary, hasWords, surplus, type Entry } from "./history";

const entry = (id: string, change: Partial<Entry> = {}): Entry => ({
  id,
  kind: "page",
  url: `https://a.com/${id}`,
  title: id,
  site: "a.com",
  type: "article",
  words: 100,
  updatedAt: 1,
  model: "m",
  style: "",
  summary: "s",
  messages: [],
  ...change,
});

test("the latest 100 are kept, besides those with their page's text", () => {
  const all = Array.from({ length: 102 }, (_, i) => entry(String(i), { updatedAt: i }));
  expect(surplus(all).map((e) => e.id)).toEqual(["1", "0"]);
  all[0].terms = [];
  expect(surplus(all).map((e) => e.id)).toEqual(["1"]);
});

test("a search finds every word in any order and shows where", () => {
  const text = `${"Opening words. ".repeat(20)}The **keeper** trimmed the lamp at dusk.`;
  expect(hasWords(text, "lamp KEEPER")).toBe(true);
  expect(hasWords(text, "lamp boat")).toBe(false);
  expect(excerpt(text, "lamp keeper")).toMatch(/^….*keeper trimmed the lamp/);
  expect(excerpt("Lamp first.", "lamp")).toBe("Lamp first.…");
});

test("a selection from a page is never reused as that page's summary", () => {
  const url = "https://a.com/x";
  const selection = entry("s", { kind: "selection", url });
  expect(findSummary([selection], url)).toBeUndefined();
  expect(findSummary([selection, entry("p", { url })], `${url}#part`)?.id).toBe("p");
});

test("chats without a summary aren't mistaken for one", () => {
  expect(findSummary([entry("c", { summary: "" })], "https://a.com/c")).toBeUndefined();
});

test("daily totals accumulate", () => {
  const once = addToStats({}, "2026-01-01", "pdf", 10, 8);
  const twice = addToStats(once, "2026-01-01", "article", 5, 3);
  expect(twice["2026-01-01"]).toEqual({
    summaries: 2,
    minutesSaved: 11,
    minutesOriginal: 15,
    best: 8,
    article: 1,
    youtube: 0,
    pdf: 1,
  });
});

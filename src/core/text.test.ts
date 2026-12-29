import { expect, test } from "vitest";
import {
  durationToMinutes,
  fileName,
  formatAgo,
  formatMinutes,
  pageKey,
  stripMarkdown,
  truncate,
} from "./text";

test("durations parse, and anything else counts as unknown", () => {
  expect(durationToMinutes("1:02:30")).toBe(62.5);
  expect(durationToMinutes("10:30")).toBe(10.5);
  expect(durationToMinutes("Live")).toBe(0);
  expect(durationToMinutes(undefined)).toBe(0);
});

test("minutes round before splitting into hours", () => {
  expect(formatMinutes(59.6)).toBe("1 h");
  expect(formatMinutes(95)).toBe("1 h 35 min");
  expect(formatMinutes(0.2)).toBe("0 min");
});

test("ages read naturally", () => {
  const now = Date.now();
  expect(formatAgo(now - 30_000, now)).toBe("just now");
  expect(formatAgo(now - 3 * 3_600_000, now)).toBe("3 h ago");
  expect(formatAgo(now - 26 * 3_600_000, now)).toBe("yesterday");
});

test("pages match across anchors but not across hash routes", () => {
  expect(pageKey("https://a.com/x#part")).toBe("https://a.com/x");
  expect(pageKey("https://a.com/#/inbox")).not.toBe(pageKey("https://a.com/#/sent"));
});

test("truncation prefers a sentence end and never exceeds the limit", () => {
  const text = `${"word ".repeat(18)}end. ${"tail ".repeat(20)}`;
  const cut = truncate(text, 100);
  expect(cut.truncated).toBe(true);
  expect(cut.text.endsWith("end.")).toBe(true);
  expect(truncate("x".repeat(50), 10).text).toHaveLength(10);
  expect(truncate("short", 10)).toEqual({ text: "short", truncated: false });
});

test("Markdown reduces to prose", () => {
  expect(stripMarkdown("## Title\n\n- **Bold** and [link](https://a.com)\n1. two")).toBe(
    "Title\n\nBold and link\ntwo",
  );
});

test("file names are safe on every system", () => {
  expect(fileName('a/b: "c"?')).toBe("a b c.md");
  expect(fileName("...")).toBe("summary.md");
});

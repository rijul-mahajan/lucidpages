import { expect, test } from "vitest";
import {
  closest,
  passagesOf,
  pickPassages,
  rankPassages,
  shareRoom,
  termsOf,
  wordsOf,
} from "./passages";

const filler = (n: number) =>
  Array.from({ length: n }, (_, i) => `Paragraph ${i} is about the sea and its weather.`).join(
    "\n\n",
  );
const long = `Opening line.\n\n${filler(800)}\n\nThe lamp burned colza oil.\n\n${filler(800)}\n\nClosing line.`;

test("passages cover the whole text once, in any language", () => {
  for (const text of [long, "あ".repeat(5000), "x".repeat(2500), ""])
    expect(
      passagesOf(text)
        .map(([start, end]) => text.slice(start, end))
        .join(""),
    ).toBe(text);
});

test("a text that fits is left alone", () => {
  expect(pickPassages("short", 100)).toBe("short");
});

test("a long text keeps its opening, its end and what the question is about", () => {
  const picked = pickPassages(long, 14_000, "What oil did the lamp burn?");
  expect(picked.length).toBeLessThanOrEqual(14_000);
  expect(picked).toMatch(/^Opening line/);
  expect(picked).toContain("colza oil");
  const even = pickPassages(long, 14_000);
  expect(even.length).toBeGreaterThan(10_000);
  expect(even).toContain("Closing line");
});

test("words match across accents, plurals and scripts without spaces", () => {
  expect(wordsOf("Lamps, Café")).toEqual(["lamp", "cafe"]);
  expect(wordsOf("灯台守")).toEqual(["灯台", "台守"]);
  const text = `${"海の天気について。".repeat(200)}灯台のランプは油で燃えた。`;
  const [[start, end]] = rankPassages(text, "ランプの油");
  expect(text.slice(start, end)).toContain("ランプは油");
});

test("the related page shares a subject, not just everyday words", () => {
  const page = (words: string) => ({ terms: termsOf(`${words} which there would `.repeat(3)) });
  const lamp = page("lighthouse beacon keeper mirror");
  const others = [page("coffee roast bean"), page("lighthouse beacon tower"), page("goal match")];
  expect(closest(lamp, others).map(({ other }) => other)).toEqual([others[1]]);
  expect(closest(page("violin bow string"), others)).toEqual([]);
  expect(closest(lamp, [])).toEqual([]);
});

test("short pages leave their unused room to long ones", () => {
  expect(shareRoom([50, 1000, 10], 160)).toEqual([50, 100, 10]);
  expect(shareRoom([500, 500], 100)).toEqual([50, 50]);
});

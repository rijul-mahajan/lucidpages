import { expect, test } from "vitest";
import { findQuote, lettersOf } from "./match";
import type { Page } from "./page";
import { addressOf, checkAcross, checkProofs, splitProofs } from "./proofs";

const locate = (text: string, quote: string) =>
  findQuote(lettersOf(text), quote).map(([start, end]) => text.slice(start, end));

test("a quote is found whatever happened to its looks", () => {
  const text =
    "He said: “The **lens** wasn’t\n heavy”[12],\\[3\\] at 3–4 m. Café keepers\u00a0agreed.";
  expect(locate(text, "the lens wasn't heavy, at 3-4 m")).toEqual([
    "The **lens** wasn’t\n heavy”[12],\\[3\\] at 3–4 m",
  ]);
  expect(locate(text, "cafe\u0301 keepers agreed")).toEqual(["Café keepers\u00a0agreed"]);
  expect(locate("灯台は、海を照らす光です。", "海を照らす光です")).toEqual(["海を照らす光です"]);
  expect(locate("One lamp is lit. One lamp is lit.", "one lamp is lit")).toHaveLength(2);
});

test("other words, and too few of them, are not found", () => {
  expect(locate("The lens was heavy.", "the lens was not heavy")).toEqual([]);
  expect(locate("The lens was heavy.", "the lens")).toEqual([]);
  expect(locate("The lens was heavy.", "…")).toEqual([]);
  expect(locate("[Image: A lens on a tower] Lit.", "a lens on a tower")).toEqual([]);
});

test("quotes never show, at any point of a reply", () => {
  const reply =
    'Glass **won**.\n\n@@ "glass won the day"\n\n- One\n  > @@ <q>number one</q>\n- Two > 1 @@ two is more\n';
  const shown = "Glass **won**.\n\n- One\n- Two > 1\n";
  for (let end = 1; end <= reply.length; end++)
    expect(shown.startsWith(splitProofs(reply.slice(0, end)).text.trimEnd())).toBe(true);
  expect(splitProofs(reply)).toEqual({
    text: shown,
    quotes: [
      { line: 1, quote: "glass won the day" },
      { line: 3, quote: "number one" },
      { line: 4, quote: "two is more" },
    ],
  });
  expect(splitProofs("```\n@@ print(1)\n```").quotes).toEqual([]);
});

test("each quote is looked up, and placed in a document or video", () => {
  const content = "[Page 1]\nRings of glass prisms.\n\n[Page 2]\nIt was lit at Cordouan.";
  expect(
    checkProofs({ type: "pdf", content }, [
      { line: 1, quote: "It was lit at Cordouan" },
      { line: 3, quote: "It was lit at Eddystone" },
      { line: 3, quote: "rings of glass prisms" },
    ]),
  ).toEqual([
    { line: 1, quote: "It was lit at Cordouan", found: true, page: 2 },
    { line: 3, quote: "rings of glass prisms", found: true, page: 1 },
  ]);
  const times: [number, number][] = [
    [0, 0],
    [13, 95],
  ];
  const video = { type: "youtube" as const, content: "Good evening. The lamp was lit.", times };
  expect(checkProofs(video, [{ line: 1, quote: "the lamp was lit" }])[0].seconds).toBe(95);
});

test("a passage elsewhere gets an address of its own", () => {
  const proof = { line: 1, quote: "well-lit, at sea", found: true };
  expect(addressOf("https://a.com/x#top", proof)).toBe(
    "https://a.com/x#:~:text=well%2Dlit%2C%20at%20sea",
  );
  expect(addressOf("https://a.com/x.pdf", { ...proof, page: 4 })).toBe(
    "https://a.com/x.pdf#page=4",
  );
  expect(addressOf("https://www.youtube.com/watch?v=a", { ...proof, seconds: 95 })).toBe(
    "https://www.youtube.com/watch?v=a&t=95s",
  );
});

test("a quote that names a tag is found, with or without the tag", () => {
  const page = { type: "article" as const, content: "Use elements such as <mark> or extra cues." };
  for (const reply of [
    "- A\n@@ elements such as <mark> or extra cues",
    "- A\n@@ elements such as or extra cues",
  ])
    expect(checkProofs(page, splitProofs(reply).quotes)[0].found).toBe(true);
});

test("a quote about several pages is traced to the one it came from", () => {
  const page = (url: string, content: string): Page => ({
    type: "article",
    url,
    title: url,
    site: "",
    content,
    words: 9,
    truncated: false,
  });
  const pages = [page("one", "The lamp burned colza oil."), page("two", "The keeper lived alone.")];
  const quotes = ["The lamp burned colza oil", "The keeper lived alone", "Nobody ever said this"];
  const proofs = checkAcross(
    pages,
    quotes.map((quote, index) => ({ line: index + 1, quote })),
  );
  expect(proofs.map(({ found, from }) => [found, from?.url])).toEqual([
    [true, undefined],
    [true, "two"],
    [false, undefined],
  ]);
});

import { expect, test } from "vitest";
import { fillQuestions, questionsFrom, splitReply } from "./questions";

test("the marker and what follows never show, at any point of a reply", () => {
  const reply = "Lenses **win**.\n\n- 5% less\n\n%%%\nWhy rings?\nHow was it lit?\nWho paid?";
  for (let end = 1; end <= reply.length; end++) {
    const { summary } = splitReply(reply.slice(0, end));
    expect("Lenses **win**.\n\n- 5% less".startsWith(summary)).toBe(true);
  }
  expect(splitReply(reply)).toEqual({
    summary: "Lenses **win**.\n\n- 5% less",
    quotes: [],
    questions: ["Why rings?", "How was it lit?", "Who paid?"],
  });
});

test("questions are cleaned up, and unusable ones left out", () => {
  const { questions } = splitReply(
    'S\n**%%%**\nHere are three questions:\n1. **Why rings of glass?**\n- "Why rings of glass?"\n灯台はなぜ必要ですか？\nHow did Fresn',
  );
  expect(questions).toEqual(["Why rings of glass?", "灯台はなぜ必要ですか？"]);
  expect(splitReply("Only a summary").questions).toEqual([]);
});

test("a page's own questions are used, but not its furniture", () => {
  const found = questionsFrom([
    "How does the risk\n change with age?",
    "How does the risk change with age?",
    "Was this page helpful to you?",
    "Do you have questions?",
    "Still have questions about us?",
    "Why now?",
    "History",
  ]);
  expect(found).toEqual(["How does the risk change with age?"]);
  expect(fillQuestions(found)).toHaveLength(3);
  expect(fillQuestions(["a", "b", "c"])).toEqual(["a", "b", "c"]);
});

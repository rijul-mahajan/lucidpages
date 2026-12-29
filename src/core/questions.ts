import { splitProofs } from "./proofs";

/** Offered when there is nothing better: they suit any page. */
const STARTERS = ["What's the main argument?", "What evidence is given?", "Explain it simply"];
const COUNT = 3;

/** Separates a summary from the questions written along with it. */
export const MARKER = "%%%";

const ENDS_AS_QUESTION = /[?？؟]$/;
/** Site furniture that happens to be phrased as a question. */
const FURNITURE =
  /\b(help(ful)?|feedback|subscri\w+|newsletter|sign (up|in)|log in|cookies?|contact|account|password|(have|got|any|more|other) questions|ready to|looking for|want (more|to)|did you)\b/i;

/** Splits a reply, finished or still arriving, so that only the summary itself is shown. */
export function splitReply(reply: string) {
  const [head, tail = ""] = reply.split(/(?:^|\n)[ \t*]*%%%/, 2);
  // The marker can arrive in pieces.
  const { text, quotes } = splitProofs(head.replace(/\n[ \t*]*%{0,2}$/, ""));
  return {
    summary: text.trimEnd(),
    quotes,
    questions: tidy(
      tail
        .split("\n")
        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/[*_"“”]/g, "")),
    ),
  };
}

/** Picks out the questions a page asks in its own headings. */
export const questionsFrom = (headings: string[]) =>
  tidy(headings.filter((text) => text.trim().split(/\s+/).length > 3 && !FURNITURE.test(text)));

/** Always three, with the general ones making up the number. */
export const fillQuestions = (questions: string[]) => [...questions, ...STARTERS].slice(0, COUNT);

function tidy(lines: string[]): string[] {
  const seen = new Map<string, string>();
  for (const line of lines) {
    const question = line.replace(/\s+/g, " ").trim();
    // A reply that was cut off ends in half a question, which this leaves out too.
    if (question.length < 8 || question.length > 140 || !ENDS_AS_QUESTION.test(question)) continue;
    const key = question.toLowerCase();
    if (!seen.has(key)) seen.set(key, question);
  }
  return [...seen.values()].slice(0, COUNT);
}

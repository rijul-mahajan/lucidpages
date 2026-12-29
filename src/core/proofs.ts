import { findQuote, lettersOf } from "./match";
import type { Page } from "./page";

/** Starts a line that holds a quote. Models mix up anything that resembles Markdown. */
export const QUOTE = "@@";

/** The words on the page behind one paragraph or bullet of a reply. */
export interface Proof {
  /** The line of the reply it belongs to, counted from 1. */
  line: number;
  quote: string;
  /** Whether those words are really on the page. */
  found: boolean;
  /** Where in a PDF. */
  page?: number;
  /** When in a video. */
  seconds?: number;
  /** Which page, if it isn't the one being read. */
  from?: { url: string; title: string };
}

/** Takes the quotes out of a reply, finished or still arriving, so that they never show in it. */
export function splitProofs(reply: string): { text: string; quotes: Omit<Proof, "found">[] } {
  const kept: string[] = [];
  const quotes: Omit<Proof, "found">[] = [];
  let code = false;
  const lines = reply.split("\n");
  for (const [index, line] of lines.entries()) {
    if (/^\s*```/.test(line)) code = !code;
    // Usually on a line of its own, but some models carry on after the point itself.
    const quote = code ? null : /^(.*?)(?:^|\s)[-*>\s]*@@+(.*)$/.exec(line);
    // The marker can arrive in pieces.
    const last = !code && index === lines.length - 1;
    const arriving = last && /^\s*(>\s*@?|@)$/.test(line);
    if (quote?.[1].trim()) kept.push(quote[1].trimEnd());
    else if (!quote && !arriving) kept.push(last ? line.replace(/\s@$/, "") : line);
    // Without this, the gap left behind would loosen a list.
    else while (kept.length && !kept.at(-1)!.trim()) kept.pop();
    const words = quote?.[2].replace(/<\/?\w+>/g, "").trim();
    if (words && kept.length)
      quotes.push({ line: kept.length, quote: words.replace(/^["“”«„]+|["“”»]+$/g, "") });
  }
  return { text: kept.join("\n"), quotes };
}

/** Looks each quote up in the text the model was given. The model's word isn't enough. */
export function checkProofs(
  page: Pick<Page, "type" | "content" | "times">,
  quotes: Omit<Proof, "found">[],
): Proof[] {
  if (!quotes.length) return [];
  const source = lettersOf(page.content);
  const byLine = new Map<number, Proof>();
  for (const { line, quote } of quotes) {
    if (byLine.get(line)?.found) continue;
    const start = findQuote(source, quote)[0]?.[0];
    const proof: Proof = { line, quote, found: start !== undefined };
    if (start !== undefined && page.type === "pdf") {
      const label = [...page.content.slice(0, start).matchAll(/^\[Page (\d+)\]$/gm)].at(-1);
      if (label) proof.page = Number(label[1]);
    }
    if (start !== undefined && page.times)
      proof.seconds = page.times.findLast(([at]) => at <= start)?.[1];
    if (!byLine.has(line) || proof.found) byLine.set(line, proof);
  }
  return [...byLine.values()];
}

/** The same for an answer about several pages. The first is the one being read. */
export function checkAcross(pages: Page[], quotes: Omit<Proof, "found">[]): Proof[] {
  const [mine, ...others] = pages.map((page) => checkProofs(page, quotes));
  return mine.map((proof, index) => {
    if (proof.found) return proof;
    const at = others.findIndex((proofs) => proofs[index].found);
    if (at < 0) return proof;
    const { url, title } = pages[at + 1];
    return { ...others[at][index], from: { url, title } };
  });
}

/** The address of the quoted passage, for when its page isn't the one that's open. */
export function addressOf(url: string, { quote, page, seconds }: Proof): string {
  if (seconds !== undefined) {
    const address = new URL(url);
    address.searchParams.set("t", `${seconds}s`);
    return address.href;
  }
  const base = url.split("#", 1)[0];
  if (page) return `${base}#page=${page}`;
  return `${base}#:~:text=${encodeURIComponent(quote).replace(/-/g, "%2D")}`;
}

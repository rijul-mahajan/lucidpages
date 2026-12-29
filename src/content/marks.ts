import type { MarksRequest } from "../core/actions";
import { findQuote, lettersOf, type Letters } from "../core/match";

const ALL = "lucidpages";
const ONE = "lucidpages-shown";
/** Fixed colours, because the page's own could be anything. The line is for those who can't see them. */
const STYLES = `
::highlight(${ALL}) { background-color: #ffee93; color: #171b2b; text-decoration: underline #c79a00; }
::highlight(${ONE}) { background-color: #ffd60a; color: #171b2b; text-decoration: underline 2px #171b2b; }`;

let sheet: CSSStyleSheet | undefined;

/**
 * Highlights passages without changing the page, so nothing on it can break.
 * Says whether the passage to show was there to be shown.
 */
export function mark({ quotes, show, seconds }: MarksRequest): boolean {
  const video = seconds === undefined ? null : document.querySelector("video");
  if (video) {
    video.currentTime = seconds!;
    video.scrollIntoView({ block: "center" });
    return true;
  }
  if (!sheet) {
    // Unlike a <style> element, this works whatever the page's security policy.
    sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLES);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  const text = readText();
  CSS.highlights.set(ALL, new Highlight(...quotes.flatMap((quote) => rangeOf(text, quote) ?? [])));
  const range = show && rangeOf(text, show);
  const one = new Highlight(...(range ? [range] : []));
  one.priority = 1;
  CSS.highlights.set(ONE, one);
  if (range) scrollTo(range);
  return !!range;
}

export function clearMarks() {
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(ONE);
}

interface PageText {
  letters: Letters;
  nodes: { node: Text; start: number }[];
}

function readText(): PageText {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement?.closest("script, style, noscript, template, textarea")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  );
  const nodes: PageText["nodes"] = [];
  let all = "";
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push({ node, start: all.length });
    all += node.data;
  }
  return { letters: lettersOf(all), nodes };
}

/** The first place where the quote can be seen. Pages often hold a second, hidden copy. */
function rangeOf({ letters, nodes }: PageText, quote: string): Range | undefined {
  for (const [start, end] of findQuote(letters, quote)) {
    const range = document.createRange();
    const first = nodes.findLast((entry) => entry.start <= start)!;
    const last = nodes.findLast((entry) => entry.start < end)!;
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    const visible = first.node.parentElement?.checkVisibility({ visibilityProperty: true });
    if (visible && range.getClientRects().length) return range;
  }
}

function scrollTo(range: Range) {
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const behavior = smooth ? "smooth" : "instant";
  // Moves any scrolling box the passage is in. The passage can still be far down a long element.
  const element = range.startContainer.parentElement!;
  if (element.getBoundingClientRect().height < innerHeight / 2)
    return element.scrollIntoView({ block: "center", behavior });
  element.scrollIntoView({ block: "nearest", behavior: "instant" });
  scrollBy({ top: range.getBoundingClientRect().top - innerHeight / 2, behavior });
}

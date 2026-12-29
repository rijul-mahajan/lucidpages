import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import type { Page, PageShape } from "../core/page";

type RawPage = Omit<Page, "words" | "truncated">;

const NOISE =
  "script, style, noscript, template, nav, footer, header, aside, iframe, #lucidpages-root, [role=navigation], [role=banner], [role=complementary], [aria-hidden=true]:not(:has(main, article))";

export function readArticle(url: string): RawPage {
  // Parse a copy built from markup. Cloning the live document runs custom-element
  // polyfills in the wrong context and crashes on some sites.
  const copy = new DOMParser().parseFromString(document.documentElement.outerHTML, "text/html");
  // An open cookie dialog often marks everything behind it as hidden.
  copy
    .querySelectorAll("[aria-hidden]:has(main, article)")
    .forEach((el) => el.removeAttribute("aria-hidden"));
  copy.getElementById("lucidpages-root")?.remove();
  // Single-page apps often leave the previous page's metadata in <head>.
  if (isHeadStale(url)) copy.head.querySelectorAll("meta, link").forEach((el) => el.remove());

  const article = new Readability(copy, { charThreshold: 100, nbTopCandidates: 10 }).parse();
  const shape = shapeOf(url);
  const content = article?.content ? toMarkdown(article.content) : visibleText();
  // Meant for articles, the parser often drops the replies in a thread, and everything on a shop's page.
  const all = shape === "discussion" || content.length < 500 ? visibleText() : "";
  return {
    type: "article",
    shape,
    url,
    title: article?.title || document.title || url,
    site: "",
    author: article?.byline || undefined,
    language: article?.lang || document.documentElement.lang || undefined,
    content: all.length > content.length * 1.5 ? all : content,
  };
}

const DISCUSSION =
  /^(news\.ycombinator\.com\/item|([\w-]+\.)?reddit\.com\/r\/[^/]+\/comments\/|lobste\.rs\/s\/|([\w-]+\.)?stackexchange\.com\/questions\/\d|stackoverflow\.com\/questions\/\d)/;

const PAPER = /^arxiv\.org\/(abs|html)\//;

/** Goes by what pages declare about themselves, and by address for a few large sites. */
export function shapeOf(url: string): PageShape | undefined {
  const { hostname, pathname } = new URL(url);
  const address = hostname.replace(/^www\./, "") + pathname;
  if (DISCUSSION.test(address)) return "discussion";
  if (PAPER.test(address)) return "paper";
  if (isHeadStale(url)) return;
  if (document.querySelector('meta[name="citation_title"], meta[name="citation_doi"]'))
    return "paper";
  const declared = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => script.textContent)
    .join();
  if (/"@type"\s*:\s*\[?\s*"(DiscussionForumPosting|QAPage)"/.test(declared)) return "discussion";
  // An article can mention products, so its own declaration goes first.
  if (/"@type"\s*:\s*\[?\s*"(\w*Article|\w*Posting)"/.test(declared)) return;
  if (
    /"@type"\s*:\s*\[?\s*"Product(Group)?"/.test(declared) ||
    document.querySelector('meta[property="og:type"][content*="product"]')
  )
    return "product";
}

function isHeadStale(url: string): boolean {
  const here = new URL(url);
  const declared = [
    document.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    document.querySelector('meta[property="og:url"]')?.getAttribute("content"),
  ];
  return declared.some((value) => {
    if (!value || !URL.canParse(value, url)) return false;
    const other = new URL(value, url);
    return other.hostname !== here.hostname || other.pathname !== here.pathname;
  });
}

function toMarkdown(html: string): string {
  const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });
  turndown.remove(["script", "style", "noscript", "iframe"]);
  // Links and pictures cost tokens and tell the model nothing; keep their words.
  turndown.addRule("link", { filter: "a", replacement: (content) => content });
  turndown.addRule("image", {
    filter: "img",
    replacement: (_content, node) => {
      const alt = (node as HTMLImageElement).alt.trim();
      return alt ? `[Image: ${alt}]` : "";
    },
  });
  return turndown
    .turndown(html)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function visibleText(): string {
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll(NOISE).forEach((el) => el.remove());
  return (body.textContent ?? "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

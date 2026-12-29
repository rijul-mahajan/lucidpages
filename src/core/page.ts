import { HEADINGS_MESSAGE, READ_MESSAGE, type ReadReply } from "./actions";
import { AppError } from "./errors";
import { countWords, siteOf, truncate } from "./text";

export type PageType = "article" | "youtube" | "pdf";
/** Kinds of page that are better summarized in their own way. */
export type PageShape = "paper" | "discussion" | "product";

/** Readable content of a web page, video or document. */
export interface Page {
  type: PageType;
  url: string;
  title: string;
  site: string;
  content: string;
  words: number;
  truncated: boolean;
  author?: string;
  language?: string;
  /** Video length such as "12:30". */
  duration?: string;
  shape?: PageShape;
  /** When each part of a transcript is said: where it starts in `content`, and the second. */
  times?: [at: number, seconds: number][];
  /** The video had no transcript, so `content` is only its description. */
  descriptionOnly?: boolean;
  /** Read in an Incognito window, so nothing about it is kept. */
  incognito?: boolean;
}

/** ~200K tokens, which fits every hosted model we offer. */
const MAX_CONTENT = 800_000;
const MIN_WORDS = 50;

export function isReadable(url: string | undefined): boolean {
  if (!url || !/^(https?|file):/.test(url)) return false;
  return !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(url);
}

function finishPage(page: Omit<Page, "words" | "truncated">): Page {
  const words = countWords(page.content);
  if (words < MIN_WORDS) throw new AppError("no-text");
  const { text, truncated } = truncate(page.content, MAX_CONTENT);
  return { ...page, content: text, words, truncated };
}

/** Reads the page open in a tab. */
export async function readTab(tabId: number): Promise<Page> {
  const { url = "", incognito } = await chrome.tabs.get(tabId);
  if (!isReadable(url)) throw new AppError("restricted");
  if (url.startsWith("file:") && !(await chrome.extension.isAllowedFileSchemeAccess()))
    throw new AppError("file-access");

  const reply = await askContentScript(tabId).catch((error: unknown): ReadReply => {
    // The PDF viewer can refuse scripts; the address is then all we need.
    if (/\.pdf($|[?#])/i.test(url)) return { kind: "pdf", url };
    throw new AppError("unreachable-page", String(error));
  });
  if (reply.kind === "error") throw new AppError("unreachable-page", reply.message);
  if (reply.kind === "page")
    return finishPage({ ...reply.page, site: siteOf(reply.page.url), incognito });

  const { readPdf } = await import("./pdf");
  return finishPage({ ...(await readPdf(reply.url)), url, site: siteOf(url), incognito });
}

/** Headings of the page open in a tab, or none if it can't be asked. */
export async function readHeadings(tabId: number): Promise<string[]> {
  // Our script starts a little after the page has loaded, and later on slow computers.
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await chrome.tabs.sendMessage<string, string[]>(tabId, HEADINGS_MESSAGE);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return [];
}

async function askContentScript(tabId: number): Promise<ReadReply> {
  const ask = () => chrome.tabs.sendMessage<string, ReadReply>(tabId, READ_MESSAGE);
  try {
    return await ask();
  } catch {
    // Tabs opened before the extension was installed or updated have no content script yet.
    const files = chrome.runtime.getManifest().content_scripts?.flatMap((s) => s.js ?? []) ?? [];
    await chrome.scripting.executeScript({ target: { tabId }, files });
    for (let attempt = 0; ; attempt++) {
      try {
        return await ask();
      } catch (error) {
        if (attempt === 10) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }
}

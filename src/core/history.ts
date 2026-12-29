import type { Page, PageType } from "./page";
import { closest, rankPassages, termsOf, type Terms } from "./passages";
import type { Proof } from "./proofs";
import {
  countWords,
  dayKey,
  durationToMinutes,
  pageKey,
  readingMinutes,
  stripMarkdown,
} from "./text";

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** An answer that stopped before its end. */
  partial?: boolean;
  proofs?: Proof[];
  /** A question that is only about these words, with the text around them. */
  passage?: { text: string; context: string };
  /** Other pages the question is also about. */
  pages?: OtherPage[];
}

/** A page put beside the one being read: a kept one, or one that's open in a tab. */
export interface OtherPage {
  url: string;
  title: string;
  id?: string;
  tab?: number;
}

/** One saved reading session: a page or selection, its summary and any questions asked. */
export interface Entry {
  id: string;
  kind: "page" | "selection";
  url: string;
  title: string;
  site: string;
  type: PageType;
  words: number;
  updatedAt: number;
  model: string;
  /** Summary settings in force, so a saved summary is only reused when they still match. */
  style: string;
  summary: string;
  /** Written along with the summary. Older entries have none. */
  questions?: string[];
  /** Older entries have none. */
  proofs?: Proof[];
  /** The summary stopped before its end. */
  partial?: boolean;
  messages: Message[];
  language?: string;
  /** What the page is about. Only there while its text is kept. */
  terms?: Terms;
}

export interface DayStats {
  summaries: number;
  minutesSaved: number;
  minutesOriginal: number;
  best: number;
  article: number;
  youtube: number;
  pdf: number;
}
export type Stats = Record<string, DayStats>;

/** Items kept without their page's text. Those with it stay until they are deleted. */
const LIMIT = 100;

async function load<T>(key: string, fallback: T): Promise<T> {
  return ((await chrome.storage.local.get(key))[key] as T | undefined) ?? fallback;
}

const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let opened: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  if (opened) return opened;
  const request = indexedDB.open("lucidpages", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("entries", { keyPath: "id" });
    request.result.createObjectStore("texts", { keyPath: "id" });
  };
  opened = result(request);
  opened.then(
    // Chrome can close it, for example when site data is cleared. The next use opens it again.
    (db) => (db.onclose = () => (opened = undefined)),
    () => (opened = undefined),
  );
  return opened;
}

/** All of it happens, or none of it. */
async function transact<T>(
  mode: IDBTransactionMode,
  work: (entries: IDBObjectStore, texts: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const transaction = (await database()).transaction(["entries", "texts"], mode);
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
  try {
    const value = await work(transaction.objectStore("entries"), transaction.objectStore("texts"));
    await done;
    if (mode === "readwrite") announce();
    return value;
  } catch (error) {
    done.catch(() => {});
    try {
      transaction.abort();
    } catch {
      // It had already ended.
    }
    throw error;
  }
}

const CHANNEL = "lucidpages:history";
function announce() {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
}

/** Calls back after any change, made here or in another of our pages. Returns a way to stop. */
export function onHistoryChange(callback: () => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = callback;
  return () => channel.close();
}

/**
 * Moves the single list kept by earlier versions, and by the 1.x migration, into the database.
 * The list is only removed once every item has been read back unchanged.
 */
function importList(): Promise<void> {
  return navigator.locks.request("lucidpages:history", async () => {
    const list = await load<Entry[]>("history", []);
    if (!list.length) return;
    const added = await transact("readwrite", async (entries) => {
      const known = new Set(await result(entries.getAllKeys()));
      const fresh = list.filter((entry) => !known.has(entry.id));
      for (const entry of fresh) entries.put(entry);
      return fresh;
    });
    const stored = new Map((await readAll()).map((entry) => [entry.id, JSON.stringify(entry)]));
    if (added.some((entry) => stored.get(entry.id) !== JSON.stringify(entry)))
      throw new Error("History wasn't copied completely, so the original was kept");
    await chrome.storage.local.remove("history");
  });
}

const readAll = () => transact("readonly", (entries) => result<Entry[]>(entries.getAll()));
const newestFirst = (all: Entry[]) => all.sort((a, b) => b.updatedAt - a.updatedAt);

export async function getHistory(): Promise<Entry[]> {
  let left: Entry[] = [];
  try {
    if ((await load<Entry[]>("history", [])).length) await importList();
  } catch (error) {
    console.warn("[LucidPages]", error);
    left = await load<Entry[]>("history", []);
  }
  const all = await readAll();
  const known = new Set(all.map((entry) => entry.id));
  return newestFirst([...all, ...left.filter((entry) => !known.has(entry.id))]);
}

export const getStats = () => load<Stats>("stats", {});

/** The text of a page as it was read, kept only while memory is on. */
export type SavedText = Pick<Page, "content" | "times">;
/** Everything kept about one item. */
export interface Saved {
  entry: Entry;
  text?: SavedText & { id: string };
}

export function saveEntry(entry: Entry, text?: SavedText): Promise<void> {
  const terms = text && termsOf(text.content);
  return transact("readwrite", async (entries, texts) => {
    const before = await result<Entry | undefined>(entries.get(entry.id));
    entries.put({ ...entry, terms: terms ?? before?.terms });
    if (text) texts.put({ id: entry.id, ...text });
    await trim(entries);
  });
}

async function trim(entries: IDBObjectStore) {
  for (const { id } of surplus(await result<Entry[]>(entries.getAll()))) entries.delete(id);
}

/** What goes to make room: all but the latest items that have no text. */
export const surplus = (all: Entry[]): Entry[] =>
  newestFirst(all.filter((entry) => !entry.terms)).slice(LIMIT);

/** Deletes an item and returns it, so that this can be undone. */
export const deleteEntry = (id: string) =>
  transact("readwrite", async (entries, texts): Promise<Saved | undefined> => {
    const entry = await result<Entry | undefined>(entries.get(id));
    const text = await result<Saved["text"]>(texts.get(id));
    entries.delete(id);
    texts.delete(id);
    return entry && { entry, text };
  });

export const restoreEntry = ({ entry, text }: Saved) =>
  transact("readwrite", async (entries, texts) => {
    entries.put(entry);
    if (text) texts.put(text);
  });

export async function clearHistory() {
  // Still there if it couldn't be moved.
  await chrome.storage.local.remove("history");
  await transact("readwrite", async (entries, texts) => {
    entries.clear();
    texts.clear();
  });
}

export const getText = (id: string) =>
  transact("readonly", (_, texts) => result<Saved["text"]>(texts.get(id)));

export const countTexts = () => transact("readonly", (_, texts) => result(texts.count()));

/** Deletes the text of every page. Summaries stay, as many as are kept without it. */
export const forgetTexts = () =>
  transact("readwrite", async (entries, texts) => {
    texts.clear();
    for (const entry of await result<Entry[]>(entries.getAll()))
      if (entry.terms) entries.put({ ...entry, terms: undefined });
    await trim(entries);
  });

/** Everything kept, for a file of the reader's own. */
export const exportHistory = () =>
  transact("readonly", async (entries, texts) => {
    const all = newestFirst(await result<Entry[]>(entries.getAll()));
    const contents = await result<NonNullable<Saved["text"]>[]>(texts.getAll());
    const byId = new Map(contents.map(({ id, content }) => [id, content]));
    return all.map((entry) => ({ ...entry, terms: undefined, text: byId.get(entry.id) }));
  });

/** Whether a text has every word looked for. */
export function hasWords(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}

/** Pages whose saved text has every word looked for, each with the words around the first. */
export const searchTexts = (query: string) =>
  transact(
    "readonly",
    (_, texts) =>
      new Promise<Map<string, string>>((resolve, reject) => {
        const found = new Map<string, string>();
        // One at a time, so that a large library never has to fit in memory.
        const request = texts.openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve(found);
          const { id, content } = cursor.value as NonNullable<Saved["text"]>;
          if (hasWords(content, query)) found.set(id, excerpt(content, query));
          cursor.continue();
        };
      }),
  );

/** The words around a match: the whole query if it appears, or else its longest word. */
export function excerpt(content: string, query: string): string {
  const lower = content.toLowerCase();
  const whole = query.trim().toLowerCase();
  const word = whole.split(/\s+/).sort((a, b) => b.length - a.length)[0];
  const at = Math.max(0, lower.includes(whole) ? lower.indexOf(whole) : lower.indexOf(word));
  const start = at < 60 ? 0 : content.indexOf(" ", at - 60) + 1 || at;
  const text = stripMarkdown(content.slice(Math.min(start, at), at + 160)).replace(/\s+/g, " ");
  return `${start ? "…" : ""}${text}…`;
}

/** Kept pages on the same subject, closest first, with the passage the first has in common. */
export async function findRelated(id: string) {
  const all = await getHistory();
  const entry = all.find((other) => other.id === id);
  if (!entry?.terms) return;
  const language = (of: Entry) => of.language?.toLowerCase().split(/[-_]/)[0] ?? "";
  // The same page can have been kept more than once. The newest is enough.
  const pages = new Map<string, Entry & { terms: Terms }>();
  for (const other of all) {
    const key = pageKey(other.url);
    if (!other.terms || key === pageKey(entry.url) || language(other) !== language(entry)) continue;
    if (!pages.has(key)) pages.set(key, { ...other, terms: other.terms });
  }
  const matches = closest({ terms: entry.terms }, [...pages.values()]).slice(0, 3);
  const [match] = matches;
  const text = match && (await getText(match.other.id));
  if (!text) return;
  const [span] = rankPassages(text.content, match.shared.slice(0, 12).join(" "));
  const others = matches.map(({ other: { id, url, title } }): OtherPage => ({ id, url, title }));
  return {
    entry: match.other,
    others,
    text,
    passage: text.content.slice(...(span ?? [0, 300])).trim(),
  };
}

export function findSummary(all: Entry[], url: string): Entry | undefined {
  const key = pageKey(url);
  return all.find((e) => e.kind === "page" && e.summary && pageKey(e.url) === key);
}

/** Minutes the original takes to read or watch. */
export function originalMinutes(page: Pick<Page, "words" | "duration">): number {
  return durationToMinutes(page.duration) || readingMinutes(page.words);
}

export function recordSummary(page: Page, summary: string): Promise<void> {
  const original = originalMinutes(page);
  const saved = Math.max(0, original - readingMinutes(countWords(summary)));
  // The lock is shared by every page of ours.
  return navigator.locks.request("lucidpages:stats", async () => {
    const stats = addToStats(await getStats(), dayKey(), page.type, original, saved);
    await chrome.storage.local.set({ stats });
  });
}

export function addToStats(
  stats: Stats,
  day: string,
  type: PageType,
  original: number,
  saved: number,
): Stats {
  const today = stats[day] ?? {
    summaries: 0,
    minutesSaved: 0,
    minutesOriginal: 0,
    best: 0,
    article: 0,
    youtube: 0,
    pdf: 0,
  };
  return {
    ...stats,
    [day]: {
      ...today,
      summaries: today.summaries + 1,
      minutesSaved: today.minutesSaved + saved,
      minutesOriginal: today.minutesOriginal + original,
      best: Math.max(today.best, saved),
      [type]: today[type] + 1,
    },
  };
}

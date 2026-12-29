import { create } from "zustand";
import { ACTION_TTL, type PanelAction } from "../core/actions";
import { contentLimit, generate } from "../core/engine";
import { AppError, describeError, isAbort, type ErrorInfo } from "../core/errors";
import {
  findSummary,
  getHistory,
  getText,
  recordSummary,
  saveEntry,
  type Entry,
  type Message,
  type OtherPage,
} from "../core/history";
import { readTab, type Page } from "../core/page";
import { pickPassages, shareRoom, termsOf } from "../core/passages";
import { checkAcross, checkProofs, splitProofs, type Proof } from "../core/proofs";
import {
  WHATS_NEW,
  acrossPrompt,
  chatPrompt,
  explainPrompt,
  pageBlock,
  selectionBlock,
  selectionPrompt,
  summaryPrompt,
  summaryRequest,
} from "../core/prompts";
import { MARKER, splitReply } from "../core/questions";
import { useSettings, type Settings } from "../core/settings";
import { countWords, pageKey, siteOf, truncate } from "../core/text";
import { toast } from "../ui/toast";

export type Phase = "idle" | "reading" | "downloading" | "summarizing" | "answering" | "error";

export interface Session {
  phase: Phase;
  page: Page | null;
  kind: Entry["kind"];
  summary: string;
  /** Written along with the summary, and specific to the page. */
  questions: string[];
  proofs: Proof[];
  /** The summary stopped before its end. */
  partial: boolean;
  messages: Message[];
  /** Pages put beside this one, which questions are about too until they are taken away. */
  others: OtherPage[];
  error: ErrorInfo | null;
  /** Something the reader should know about how this result was made. */
  notice: string;
  model: string;
  entryId: string | null;
  style: string;
  /** When a summary was opened from history rather than just written. */
  savedAt: number | null;
  /** On-device model download, 0 to 1. */
  download: number;
}

export interface Tab {
  id: number;
  url: string;
  title: string;
}

const EMPTY_SESSION: Session = {
  phase: "idle",
  page: null,
  kind: "page",
  summary: "",
  questions: [],
  proofs: [],
  partial: false,
  messages: [],
  others: [],
  error: null,
  notice: "",
  model: "",
  entryId: null,
  style: "",
  savedAt: null,
  download: 0,
};

interface PanelState {
  tab: Tab | null;
  sessions: Record<number, Session>;
}

/** One reading session per browser tab, so work carries on while you switch tabs. */
export const usePanel = create<PanelState>(() => ({ tab: null, sessions: {} }));

export function useSession(): Session {
  return usePanel((state) => (state.tab && state.sessions[state.tab.id]) || EMPTY_SESSION);
}

export const isBusy = (phase: Phase) => phase !== "idle" && phase !== "error";

const sessionOf = (tabId: number) => usePanel.getState().sessions[tabId] ?? EMPTY_SESSION;

function patch(tabId: number, change: Partial<Session>) {
  usePanel.setState(({ sessions }) => ({
    sessions: { ...sessions, [tabId]: { ...(sessions[tabId] ?? EMPTY_SESSION), ...change } },
  }));
}

const controllers = new Map<number, AbortController>();

export function stop(tabId: number) {
  controllers.get(tabId)?.abort();
}

export function reset(tabId: number) {
  stop(tabId);
  controllers.delete(tabId);
  patch(tabId, EMPTY_SESSION);
}

/** Applies a change and returns true, unless the task has been replaced by another. */
type Patch = (change: Partial<Session>) => boolean;

/**
 * Runs one task in a tab, cancelling whatever was running there before.
 * Updates from a cancelled task are dropped, so it can never overwrite its successor.
 */
async function run(tabId: number, task: (update: Patch, signal: AbortSignal) => Promise<void>) {
  stop(tabId);
  const controller = new AbortController();
  controllers.set(tabId, controller);
  const update: Patch = (change) => {
    if (controllers.get(tabId) !== controller) return false;
    patch(tabId, change);
    return true;
  };
  update({ error: null, notice: "", download: 0 });
  try {
    await task(update, controller.signal);
    update({ phase: "idle" });
  } catch (error) {
    if (isAbort(error) || controller.signal.aborted) update({ phase: "idle" });
    else {
      console.warn("[LucidPages]", error);
      update({ phase: "error", error: describeError(error) });
    }
  }
}

/** Limits how often streamed text re-renders, without ever losing the last piece. */
function throttled(show: (text: string) => void, wait = 60) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = "";
  return {
    push(text: string) {
      latest = text;
      timer ??= setTimeout(() => {
        timer = undefined;
        show(latest);
      }, wait);
    },
    /** Stops the timer and returns everything received so far. */
    finish() {
      clearTimeout(timer);
      return latest;
    },
  };
}

function styleOf(s: Settings): string {
  const custom = usesCustomPrompt(s) ? s.customPrompt.trim() : "";
  return custom || [s.length, s.format, s.tone, s.language].join("/");
}

function usesCustomPrompt(settings: Settings): boolean {
  return settings.engine === "key" && settings.customPrompt.trim() !== "";
}

function save(session: Session) {
  if (!session.page || !session.entryId || session.page.incognito) return;
  const { url, title, site, type, words, language, content, times } = session.page;
  const {
    kind,
    model,
    style,
    summary,
    questions,
    proofs,
    partial,
    messages,
    entryId: id,
  } = session;
  if (!summary && !messages.length) return;
  const remember = useSettings.getState().settings.memory && kind === "page" && content;
  const entry = {
    id,
    kind,
    url,
    title,
    site,
    type,
    words,
    model,
    style,
    summary,
    questions,
    proofs,
    partial,
    messages,
    language,
    updatedAt: Date.now(),
  };
  saveEntry(entry, remember ? { content, times } : undefined).catch((error: unknown) => {
    console.warn("[LucidPages]", error);
    toast("Couldn't save this to History.");
  });
}

/** Keeps the page being read, for someone who has just turned memory on. */
export const saveNow = (tabId: number) => save(sessionOf(tabId));

/** About 30,000 tokens. Few pages are longer, and each question sends it again. */
const QUESTION_LIMIT = 120_000;

/** Makes a page fit the model, with the parts that matter to a question if there is one. */
function fit(page: Page, settings: Settings, question = ""): { page: Page; notice: string } {
  const limit = question
    ? Math.min(contentLimit(settings), QUESTION_LIMIT)
    : contentLimit(settings);
  const content = pickPassages(page.content, limit, question);
  const notice =
    content !== page.content
      ? question
        ? "Long page: only the parts closest to your question were read."
        : "Long page: only parts of it were read, from beginning to end."
      : page.truncated
        ? "Long page: only the first part was read."
        : page.descriptionOnly
          ? "No transcript, so only the description was read."
          : "";
  return { page: { ...page, content }, notice };
}

export function summarize(tabId: number, { fresh = false } = {}) {
  return run(tabId, async (update, signal) => {
    const { settings } = useSettings.getState();
    const style = styleOf(settings);
    const { url = "" } = await chrome.tabs.get(tabId);
    // Summaries have to work even when what was saved can't be read.
    const history = await getHistory().catch((error: unknown) => {
      console.warn("[LucidPages]", error);
      return [];
    });
    const saved = findSummary(history, url);
    if (saved && saved.style === style && !saved.partial && !fresh) {
      update(sessionFromEntry(saved));
      return;
    }

    update({ ...EMPTY_SESSION, others: sessionOf(tabId).others, phase: "reading" });
    try {
      const page = await readTab(tabId);
      signal.throwIfAborted();
      const input = fit(page, settings);
      const entryId = saved?.id ?? crypto.randomUUID();
      const messages = saved?.messages ?? [];
      update({ phase: "summarizing", page, style, entryId, messages, notice: input.notice });
      const own = usesCustomPrompt(settings);
      await writeSummary(tabId, update, signal, {
        system: own ? settings.customPrompt : summaryPrompt(settings, input.page),
        source: page,
        content: own ? pageBlock(input.page) : summaryRequest(settings, input.page),
        keepPartial: !saved,
      });
      if (!saved && !page.incognito) await recordSummary(page, sessionOf(tabId).summary);
    } catch (error) {
      // A rewrite that didn't finish must not cost the reader the summary they had.
      if (saved) update(sessionFromEntry(saved));
      else if (signal.aborted && !sessionOf(tabId).summary) update(EMPTY_SESSION);
      throw error;
    }
  });
}

export function summarizeSelection(tabId: number, selection: string) {
  return run(tabId, async (update, signal) => {
    const { settings } = useSettings.getState();
    const { url = "", title = "", incognito } = await chrome.tabs.get(tabId);
    const full: Page = {
      incognito,
      type: "article",
      url,
      title: title || url,
      site: siteOf(url),
      content: selection,
      words: countWords(selection),
      truncated: false,
    };
    const { page, notice } = fit(full, settings);
    update({
      ...EMPTY_SESSION,
      phase: "summarizing",
      kind: "selection",
      page,
      notice,
      entryId: crypto.randomUUID(),
    });
    await writeSummary(tabId, update, signal, {
      system: selectionPrompt(settings, selection),
      source: full,
      content: selectionBlock(page),
      keepPartial: true,
    });
  });
}

async function writeSummary(
  tabId: number,
  update: Patch,
  signal: AbortSignal,
  {
    system,
    source,
    content,
    keepPartial,
  }: {
    system: string;
    /** The whole page, where quotes are looked up. */
    source: Page;
    content: string;
    /** Save what arrived before a stop or a dropped connection. */
    keepPartial: boolean;
  },
) {
  const stream = throttled((text) =>
    update({ phase: "summarizing", summary: splitReply(text).summary }),
  );
  try {
    const reply = await generate(
      { system, turns: [{ role: "user", content }] },
      {
        signal,
        onText: stream.push,
        onDownload: (download) => update({ phase: "downloading", download }),
      },
    );
    if (!splitReply(reply.text).summary) throw new AppError("empty");
    // Once the questions have begun, the summary itself is whole.
    const cutOff = reply.cutOff && !reply.text.includes(MARKER);
    keepPartial ||= !cutOff;
    update({ model: reply.model });
    if (cutOff) throw new AppError("cut-off");
  } catch (error) {
    if (!isAbort(error) && !signal.aborted) update({ partial: true });
    throw error;
  } finally {
    const { summary, questions, quotes } = splitReply(stream.finish());
    const proofs = checkProofs(source, quotes);
    if (summary && keepPartial && update({ summary, questions, proofs })) save(sessionOf(tabId));
  }
}

export function ask(tabId: number, question: string) {
  const { messages, others } = sessionOf(tabId);
  const pages = others.length ? others : undefined;
  const message: Message = { id: crypto.randomUUID(), role: "user", content: question, pages };
  patch(tabId, { messages: [...messages, message] });
  return answer(tabId);
}

export const setOthers = (tabId: number, others: OtherPage[]) => patch(tabId, { others });

/** Compares the page being read with others that were read before. */
export function whatsNew(tabId: number, others: OtherPage[]) {
  setOthers(tabId, others);
  return ask(tabId, WHATS_NEW);
}

const finished = (tabId: number) =>
  new Promise<void>((resolve) => {
    const unsubscribe = usePanel.subscribe(() => {
      if (isBusy(sessionOf(tabId).phase)) return;
      unsubscribe();
      resolve();
    });
  });

/** Explains a word or passage in the running conversation, so a summary being read stays. */
export async function explain(tabId: number, text: string, context: string) {
  const { url = "", title = "", incognito } = await chrome.tabs.get(tabId);
  const elsewhere = () => pageKey(sessionOf(tabId).page?.url ?? "") !== pageKey(url);
  if (!elsewhere() && isBusy(sessionOf(tabId).phase)) {
    toast("Explaining this as soon as the text above is finished.");
    await finished(tabId);
  }
  if (elsewhere()) {
    reset(tabId);
    // The words are all it takes, so this also works on pages with too little text to read.
    const about = { type: "article", url, title: title || url, site: siteOf(url) } as const;
    patch(tabId, { page: { ...about, content: "", words: 0, truncated: false, incognito } });
  }
  const { messages } = sessionOf(tabId);
  const short = text.length > 160 ? `${text.slice(0, 160).trimEnd()}…` : text;
  const passage = { text, context: context || text };
  const message: Message = {
    id: crypto.randomUUID(),
    role: "user",
    content: `Explain “${short}”`,
    passage,
  };
  patch(tabId, { messages: [...messages, message] });
  return answer(tabId);
}

/** Answers the last question in the session, again if its answer was cut short. */
export function answer(tabId: number) {
  return run(tabId, async (update, signal) => {
    const { settings } = useSettings.getState();
    let { messages } = sessionOf(tabId);
    if (messages.at(-1)?.partial) messages = messages.slice(0, -1);
    const question = messages.at(-1);
    if (question?.role !== "user") return;
    const { passage } = question;

    update({ phase: "reading", messages });
    const {
      page: source,
      notice: sourceNotice,
      standIn,
    } = passage
      ? { page: sessionOf(tabId).page!, notice: "", standIn: false }
      : await sourceFor(tabId);
    signal.throwIfAborted();
    // A follow-up such as "why?" only makes sense together with the question before it.
    const about = messages
      .filter((message) => message.role === "user")
      .slice(-2)
      .map((message) => message.content);
    const { page, notice } = fit(source, settings, about.join("\n"));
    const beside = question.pages && (await readOthers(question.pages));
    signal.throwIfAborted();
    const sources = [source, ...(beside?.pages ?? [])];
    update({
      phase: "answering",
      ...(!standIn && { page: source }),
      entryId: sessionOf(tabId).entryId ?? crypto.randomUUID(),
      notice: beside?.notice || sourceNotice || (beside ? "" : notice),
    });

    // A long conversation would crowd the page out of a small model.
    const recent = contentLimit(settings) === Infinity ? messages : messages.slice(-7);
    const id = crypto.randomUUID();
    let partial = false;
    const show = (reply: string, finished = false) => {
      const { text: content, quotes } = splitProofs(reply);
      const proofs = finished ? checkAcross(sources, quotes) : [];
      const extra = { ...(partial && { partial }), ...(proofs.length && { proofs }) };
      return update({
        phase: "answering",
        messages: [...messages, { id, role: "assistant", content, ...extra }],
      });
    };
    const stream = throttled((text) => show(text));
    const words = passage && truncate(passage.text, contentLimit(settings)).text;
    try {
      const reply = await generate(
        passage
          ? {
              system: explainPrompt(settings, page.title, passage.context),
              turns: [{ role: "user", content: `<selection>\n${words}\n</selection>` }],
            }
          : {
              system: beside
                ? acrossPrompt(
                    settings,
                    fitTogether(sources, settings, question.content, about.join("\n")),
                    question.content,
                  )
                : chatPrompt(settings, page, page.content),
              turns: recent.map(({ role, content }) => ({ role, content })),
            },
        {
          signal,
          onText: stream.push,
          onDownload: (download) => update({ phase: "downloading", download }),
        },
      );
      update({ model: reply.model });
      if (reply.cutOff) throw new AppError("cut-off");
    } catch (error) {
      partial = !isAbort(error) && !signal.aborted;
      throw error;
    } finally {
      const text = stream.finish();
      if (text && show(text, true)) save(sessionOf(tabId));
    }
  });
}

/** Makes several pages fit the model together. */
function fitTogether(pages: Page[], settings: Settings, question: string, about: string): Page[] {
  const lengths = pages.map((page) => page.content.length);
  const room = shareRoom(lengths, Math.min(contentLimit(settings), QUESTION_LIMIT));
  // Nothing in "What's new here?" says what to look for, but the page being read does.
  const subject = () =>
    termsOf(pages[0].content)
      .slice(0, 30)
      .map(([word]) => word)
      .join(" ");
  return pages.map((page, index) => {
    const query = question !== WHATS_NEW ? about : index ? subject() : "";
    return { ...page, content: pickPassages(page.content, room[index], query) };
  });
}

/** Reads the pages put beside a question, and says which couldn't be. */
async function readOthers(others: OtherPage[]): Promise<{ pages: Page[]; notice: string }> {
  const read = async ({ id, tab, url, title }: OtherPage): Promise<Page> => {
    if (tab !== undefined) {
      const { url: current = "" } = await chrome.tabs.get(tab);
      if (pageKey(current) !== pageKey(url)) throw new Error("The tab has moved on");
      return readTab(tab);
    }
    const text = id && (await getText(id));
    if (!text) throw new Error("Its text is no longer kept");
    const entry = (await getHistory()).find((other) => other.id === id)!;
    const { site, type, words } = entry;
    return { url, title, site, type, words, truncated: false, ...text };
  };
  const results = await Promise.allSettled(others.map(read));
  const pages = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  if (!pages.length) throw new AppError("other-pages");
  const missing = others.filter((_, index) => results[index].status === "rejected");
  const names = missing.map(({ title }) => `“${title}”`).join(" and ");
  return { pages, notice: names && `Couldn't read ${names}, so the answer leaves it out.` };
}

/** Finds the text an answer should rely on. Sessions opened from history don't carry it. */
async function sourceFor(
  tabId: number,
): Promise<{ page: Page; notice: string; /** Not the page's own text. */ standIn?: boolean }> {
  const { page, summary, entryId } = sessionOf(tabId);
  if (!page) return { page: await readTab(tabId), notice: "" };
  if (page.content) return { page, notice: "" };
  const { url = "" } = await chrome.tabs.get(tabId);
  if (pageKey(url) === pageKey(page.url)) return { page: await readTab(tabId), notice: "" };
  const text = entryId && (await getText(entryId));
  if (text) {
    const { content, times } = text;
    return {
      page: { ...page, content, times },
      notice: "This page isn't open, so answers use the text you kept.",
    };
  }
  return {
    page: { ...page, content: summary },
    notice: "This page isn't open, so answers use the saved summary.",
    standIn: true,
  };
}

function sessionFromEntry(entry: Entry): Session {
  const { url, title, site, type, words, language } = entry;
  return {
    ...EMPTY_SESSION,
    page: { url, title, site, type, words, language, content: "", truncated: false },
    kind: entry.kind,
    summary: entry.summary,
    questions: entry.questions ?? [],
    proofs: entry.proofs ?? [],
    partial: entry.partial ?? false,
    messages: entry.messages,
    model: entry.model,
    entryId: entry.id,
    style: entry.style,
    savedAt: entry.updatedAt,
  };
}

export function openEntry(tabId: number, entry: Entry) {
  reset(tabId);
  patch(tabId, sessionFromEntry(entry));
}

/** Follows the active tab of this window and carries out requests from menus and buttons. */
export async function connectPanel() {
  const { id: windowId } = await chrome.windows.getCurrent();
  const follow = async () => {
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    if (tab?.id)
      usePanel.setState({ tab: { id: tab.id, url: tab.url ?? "", title: tab.title ?? "" } });
  };
  // While the panel starts, one request can arrive both as an event and from storage.
  let performed = 0;
  const perform = async (action: PanelAction | undefined) => {
    if (!action || action.windowId !== windowId || action.at === performed) return;
    performed = action.at;
    await chrome.storage.session.remove("action");
    if (Date.now() - action.at > ACTION_TTL) return;
    await follow();
    const { tabId, selection, explain: details } = action;
    if (selection && details) void explain(tabId, selection, details.context);
    else void (selection ? summarizeSelection(tabId, selection) : summarize(tabId));
  };

  chrome.tabs.onActivated.addListener((info) => {
    if (info.windowId === windowId) void follow();
  });
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (tabId === usePanel.getState().tab?.id && (info.url || info.title || info.status))
      void follow();
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    stop(tabId);
    controllers.delete(tabId);
    const sessions = { ...usePanel.getState().sessions };
    delete sessions[tabId];
    usePanel.setState({ sessions });
  });
  chrome.storage.session.onChanged.addListener((changes) => {
    void perform(changes.action?.newValue as PanelAction | undefined);
  });

  await follow();
  const { action } = await chrome.storage.session.get<{ action?: PanelAction }>("action");
  await perform(action);
}

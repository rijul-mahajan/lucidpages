import { Check, Copy, Download, Highlighter, Pause, Play, RefreshCw, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { originalMinutes } from "../core/history";
import type { Page } from "../core/page";
import {
  countWords,
  fileName,
  formatAgo,
  formatMinutes,
  pageKey,
  readingMinutes,
} from "../core/text";
import { fillQuestions } from "../core/questions";
import { updateSettings, useSettings } from "../core/settings";
import { ContinueWithGoogle } from "../ui/account";
import { ConsentTerms } from "../ui/consent";
import { IconButton } from "../ui/controls";
import { Markdown } from "../ui/markdown";
import { toast } from "../ui/toast";
import { openSettings } from "./Panel";
import {
  answer,
  ask,
  isBusy,
  reset,
  summarize,
  summarizeSelection,
  type Session,
  type Tab,
} from "./session";
import { useMarks } from "./marks";
import { MemoryOffer, Related } from "./memory";
import { useSpeech } from "./speech";

export function Reading({ tab, session }: { tab: Tab; session: Session }) {
  const { page, phase, summary, messages, error, notice } = session;
  const busy = isBusy(phase);
  const scroller = useStickToEnd(messages);
  const moved = page && !busy && page.url && pageKey(page.url) !== pageKey(tab.url);
  const unanswered = messages.at(-1)?.role === "user";
  const cutAnswer = messages.at(-1)?.partial;

  const { show, canMark, marks } = useMarks(tab, session, !busy);

  const retry = () => {
    if (unanswered || cutAnswer) return void answer(tab.id);
    if (session.kind === "selection" && page) return void summarizeSelection(tab.id, page.content);
    void summarize(tab.id, { fresh: true });
  };

  // Someone who picked another model instead has nothing left to agree to.
  const free = useSettings((state) => state.settings.engine === "free");
  const asking = free && error?.code === "consent";
  const signingIn = free && error?.code === "sign-in";
  const agree = () => {
    void updateSettings({ freeConsent: true });
    retry();
  };

  return (
    <main className="reading" ref={scroller} aria-busy={busy}>
      {moved && (
        <div className="moved">
          <span>You've moved to another page.</span>
          <button type="button" className="button small" onClick={() => reset(tab.id)}>
            Start with this one
          </button>
        </div>
      )}
      {page && <Source page={page} session={session} />}

      {phase === "downloading" && <Downloading fraction={session.download} />}
      {(phase === "reading" || (phase === "summarizing" && !summary)) && !unanswered && (
        <Distilling label={phase === "reading" ? "Reading the page" : "Finding what matters"} />
      )}

      {summary && (
        <article className="summary">
          <Markdown proofs={session.proofs} onShow={show}>
            {summary}
          </Markdown>
          {phase !== "summarizing" && (
            <Tools tab={tab} session={session} marks={canMark ? marks : undefined} />
          )}
        </article>
      )}
      {notice && <p className="notice">{notice}</p>}
      {session.partial && !busy && !error && (
        <p className="notice">This summary was cut short. Write it again to get the rest.</p>
      )}

      {summary && !busy && !error && messages.length === 0 && (
        <div className="starters">
          {fillQuestions(session.questions).map((question) => (
            <button key={question} type="button" onClick={() => void ask(tab.id, question)}>
              {question}
            </button>
          ))}
        </div>
      )}

      {/* Stays while a question is answered, or its return would push the answer out of view. */}
      {summary && !error && session.entryId && (!busy || messages.length > 0) && (
        <Related key={session.entryId} id={session.entryId} tabId={tab.id} />
      )}

      {messages.length > 0 && (
        <ol className="thread" aria-label="Questions and answers">
          {messages.map((message) => (
            <li key={message.id} data-role={message.role}>
              <span className="sr-only">{message.role === "user" ? "You" : "LucidPages"}:</span>
              {message.role === "user" ? (
                <>
                  {message.content}
                  {message.pages && (
                    <span className="with">
                      With {message.pages.map((other) => other.title).join(", ")}
                    </span>
                  )}
                </>
              ) : (
                <Markdown proofs={message.proofs} onShow={show}>
                  {message.content}
                </Markdown>
              )}
            </li>
          ))}
          {unanswered && busy && (
            <li className="thinking">
              <span className="spinner" /> {phase === "reading" ? "Reading the page" : "Thinking"}
            </li>
          )}
          {(unanswered || cutAnswer) && !busy && !error && (
            <li>
              <button type="button" className="button secondary small" onClick={retry}>
                {cutAnswer ? "Cut short. Answer again" : "Answer this"}
              </button>
            </li>
          )}
        </ol>
      )}

      {error && (
        <div className={asking ? "error consent" : "error"} role="alert">
          <h2>{error.title}</h2>
          <p>{error.body}</p>
          {asking && <ConsentTerms />}
          <div className="error-actions">
            {signingIn ? (
              <ContinueWithGoogle onDone={retry} />
            ) : (
              <button type="button" className="button small" onClick={asking ? agree : retry}>
                {asking ? "Agree and continue" : "Try again"}
              </button>
            )}
            {error.fix && (
              <button
                type="button"
                className="button secondary small"
                onClick={() => openSettings(error.fix)}
              >
                Change model
              </button>
            )}
          </div>
        </div>
      )}
      {summary && !busy && !error && session.kind === "page" && <MemoryOffer tabId={tab.id} />}
      <p className="sr-only" role="status">
        {busy ? "Working" : summary && !error ? "Summary ready" : ""}
      </p>
    </main>
  );
}

function Source({ page, session }: { page: Page; session: Session }) {
  const original = originalMinutes(page);
  const reduced = readingMinutes(countWords(session.summary));
  const showTimes = session.summary && session.phase !== "summarizing" && original >= 1;
  return (
    <div className="source">
      <p className="kicker">
        {session.kind === "selection" ? `Selection, ${page.site}` : page.site}
      </p>
      <h1 className="page-title">
        <a href={page.url} target="_blank" rel="noopener noreferrer">
          {page.title}
        </a>
      </h1>
      {showTimes && (
        <p className="times">
          <s>{formatMinutes(original)}</s> {reduced < 1 ? "under 1 min" : formatMinutes(reduced)}
        </p>
      )}
    </div>
  );
}

function Tools({
  tab,
  session,
  marks,
}: {
  tab: Tab;
  session: Session;
  /** Whether the page is marked. Absent where there's nothing to mark. */
  marks?: boolean;
}) {
  const { summary, messages, page, model, savedAt, kind } = session;
  const speech = useSpeech(summary, page?.language);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast("Couldn't copy. Click the panel and try again.");
    }
  };

  const download = () => {
    const thread = messages.map(
      ({ role, content }) => `${role === "user" ? "**You:**" : "**LucidPages:**"} ${content}`,
    );
    const text = [`# ${page?.title}`, `<${page?.url}>`, summary, ...thread].join("\n\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    link.download = fileName(page?.title ?? "");
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast("Saved to your downloads");
  };

  return (
    <footer className="tools">
      <IconButton label={copied ? "Copied" : "Copy"} align="start" onClick={() => void copy()}>
        {copied ? <Check className="pop" /> : <Copy />}
      </IconButton>
      {speech.supported && (
        <IconButton
          label={
            speech.state === "playing" ? "Pause" : speech.state === "paused" ? "Resume" : "Listen"
          }
          onClick={speech.toggle}
        >
          {speech.state === "playing" ? <Pause /> : <Play />}
        </IconButton>
      )}
      {speech.state !== "idle" && (
        <IconButton label="Stop listening" onClick={speech.stop}>
          <Square />
        </IconButton>
      )}
      {marks !== undefined && (
        <IconButton
          label={marks ? "Hide marks on page" : "Mark the page"}
          aria-pressed={marks}
          onClick={() => void updateSettings({ marks: !marks })}
        >
          <Highlighter />
        </IconButton>
      )}
      <IconButton label="Save as Markdown" onClick={download}>
        <Download />
      </IconButton>
      {kind === "page" && page && pageKey(page.url) === pageKey(tab.url) && (
        <IconButton label="Write again" onClick={() => void summarize(tab.id, { fresh: true })}>
          <RefreshCw />
        </IconButton>
      )}
      <span className="byline">{savedAt ? `Saved ${formatAgo(savedAt)}` : model}</span>
    </footer>
  );
}

/** A page of text condensing to a few lines: the product's one flourish. */
function Distilling({ label }: { label: string }) {
  return (
    <div className="distilling">
      <div aria-hidden="true">
        {[96, 88, 93, 74, 90, 82, 58].map((width, index) => (
          <i key={index} style={{ width: `${width}%`, animationDelay: `${index * 0.12}s` }} />
        ))}
      </div>
      <p key={label}>{label}</p>
    </div>
  );
}

function Downloading({ fraction }: { fraction: number }) {
  return (
    <div className="downloading">
      <p>Downloading Chrome's on-device model, just this once.</p>
      <progress value={fraction} aria-label="Download progress" />
      <p className="muted">{Math.round(fraction * 100)}%</p>
    </div>
  );
}

/** Follows new answers, but leaves the reader alone once they scroll up. */
function useStickToEnd(messages: Session["messages"]) {
  const ref = useRef<HTMLElement>(null);
  const pinned = useRef(true);
  const count = messages.length;
  const last = messages.at(-1)?.content;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onScroll = () => {
      pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, []);

  const previous = useRef(count);
  useLayoutEffect(() => {
    // Asking a question always brings the thread into view.
    if (count > previous.current && messages.at(-1)?.role === "user") pinned.current = true;
    previous.current = count;
    if (count && pinned.current) ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [count, last, messages]);
  return ref;
}

import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { modelLabel } from "../core/engine";
import { getHistory, hasWords, type OtherPage } from "../core/history";
import { isReadable } from "../core/page";
import { useSettings, type Settings } from "../core/settings";
import { pageKey, siteOf } from "../core/text";
import { IconButton } from "../ui/controls";
import { isBusy, setOthers, type Session, type Tab } from "./session";

/** More would leave too little room for each, and make answers hard to follow. */
const MOST = 4;

/** Where text goes, said before pages are sent that the reader isn't looking at. */
export function destination(settings: Settings): string {
  if (settings.engine === "device") return "Nothing leaves this computer.";
  if (settings.engine === "key" && settings.provider === "ollama")
    return "Their text goes to your Ollama server.";
  return `Their text goes to ${modelLabel(settings)}.`;
}

const same = (a: OtherPage, b: OtherPage) => pageKey(a.url) === pageKey(b.url);

/** The pages that questions are also about, each with a way to take it out. */
export function OtherPages({ tabId, others }: { tabId: number; others: OtherPage[] }) {
  if (!others.length) return null;
  return (
    <ul className="others" aria-label="Pages beside this one">
      {others.map((other) => (
        <li key={other.url}>
          <span title={other.title}>{other.title}</span>
          <button
            type="button"
            aria-label={`Remove ${other.title}`}
            onClick={() =>
              setOthers(
                tabId,
                others.filter((one) => one !== other),
              )
            }
          >
            <X aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function AddPages({ tab, session }: { tab: Tab; session: Session }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        label="Ask across pages"
        align="start"
        disabled={isBusy(session.phase)}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <Plus />
      </IconButton>
      {/* Outside the form, where Enter would send the question. */}
      {createPortal(
        <dialog
          ref={dialog}
          className="dialog pages"
          aria-labelledby="pages"
          onClose={() => setOpen(false)}
          onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
        >
          <h2 id="pages">Ask across pages</h2>
          {open && <Choices tab={tab} session={session} />}
          <div className="dialog-actions">
            <button type="button" className="button" onClick={() => dialog.current?.close()}>
              Done
            </button>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}

function Choices({ tab, session }: { tab: Tab; session: Session }) {
  const goesTo = useSettings((state) => destination(state.settings));
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ tabs: OtherPage[]; kept: OtherPage[] }>();
  const here = session.page?.url ?? tab.url;
  useEffect(() => {
    let current = true;
    void Promise.all([chrome.tabs.query({ currentWindow: true }), getHistory()]).then(
      ([open, entries]) => {
        if (!current) return;
        const seen = new Set([pageKey(here)]);
        const fresh = (page: OtherPage) =>
          !seen.has(pageKey(page.url)) && seen.add(pageKey(page.url));
        const tabs = open
          .filter(({ url = "" }) => isReadable(url))
          .map(({ id, url = "", title }): OtherPage => ({ tab: id, url, title: title || url }))
          .filter(fresh);
        const kept = entries
          .filter((entry) => entry.terms)
          .map(({ id, url, title }): OtherPage => ({ id, url, title }))
          .filter(fresh);
        setFound({ tabs, kept });
      },
    );
    return () => {
      current = false;
    };
  }, [here]);
  if (!found) return null;

  const { others } = session;
  const wanted = query.trim();
  const list = (name: string, pages: OtherPage[]) => {
    const shown = pages
      .filter((page) => !wanted || hasWords(`${page.title} ${page.url}`, wanted))
      .slice(0, 30);
    if (!shown.length) return null;
    return (
      <fieldset>
        <legend>{name}</legend>
        {shown.map((page) => {
          const chosen = others.some((other) => same(other, page));
          return (
            <label key={page.url}>
              <input
                type="checkbox"
                checked={chosen}
                disabled={!chosen && others.length >= MOST}
                onChange={() =>
                  setOthers(
                    tab.id,
                    chosen ? others.filter((other) => !same(other, page)) : [...others, page],
                  )
                }
              />
              <span>
                {page.title}
                <span className="muted">{siteOf(page.url)}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
    );
  };
  const tabs = list("Open tabs", found.tabs);
  const kept = list("Pages you kept", found.kept);
  const any = found.tabs.length + found.kept.length > 0;
  return (
    <>
      <p>
        {any
          ? `Choose up to ${MOST} to put beside this page. Nothing is sent until you ask. ${goesTo}`
          : "Open another page in this window, or turn on Memory in Settings to choose pages you've read."}
      </p>
      {any && (
        <input
          type="search"
          className="input"
          placeholder="Find a page"
          aria-label="Find a page"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      <div className="page-list">
        {tabs}
        {kept}
        {any && !tabs && !kept && <p className="muted">No matches.</p>}
      </div>
    </>
  );
}

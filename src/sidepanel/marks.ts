import { useCallback, useEffect, useMemo, useRef } from "react";
import { MARKS_PORT, type MarksRequest } from "../core/actions";
import { addressOf, type Proof } from "../core/proofs";
import { useSettings } from "../core/settings";
import { pageKey } from "../core/text";
import { toast } from "../ui/toast";
import type { Session, Tab } from "./session";

/** Marks the page while its session is on screen, and returns a way to show one passage. */
export function useMarks(tab: Tab, { page, kind, proofs, messages }: Session, ready: boolean) {
  const marks = useSettings((state) => state.settings.marks);
  const url = page?.url;
  const here = !!url && pageKey(url) === pageKey(tab.url);
  const markable = here && kind === "page" && page.type === "article";
  const quotes = useMemo(
    () =>
      [...proofs, ...messages.flatMap((message) => message.proofs ?? [])]
        .filter((proof) => proof.found && !proof.from)
        .map((proof) => proof.quote),
    [proofs, messages],
  );
  const port = useRef<chrome.runtime.Port>(null);
  /** Someone asked to see a passage and is waiting for it. */
  const wanted = useRef(false);
  const shown = marks && markable && ready ? quotes : null;

  const connect = useCallback(() => {
    if (port.current) return port.current;
    const opened = chrome.tabs.connect(tab.id, { name: MARKS_PORT });
    opened.onMessage.addListener((found: boolean) => {
      if (!found && wanted.current) toast("That passage isn't on the page any more.");
      wanted.current = false;
    });
    opened.onDisconnect.addListener(() => {
      // Reading this keeps Chrome from reporting a page we can't reach as an error of ours.
      const lost = chrome.runtime.lastError;
      if (port.current === opened) port.current = null;
      if (lost && wanted.current) toast("Reload the page to see this passage on it.");
      wanted.current = false;
    });
    return (port.current = opened);
  }, [tab.id]);

  useEffect(() => {
    if (shown?.length) connect().postMessage({ quotes: shown } satisfies MarksRequest);
  }, [shown, connect]);
  // Leaving the page, the tab or this view takes the marks away.
  const active = here && ready;
  useEffect(() => {
    if (!active) return;
    return () => {
      port.current?.disconnect();
      port.current = null;
    };
  }, [active, tab.id, url, marks]);

  const show = useCallback(
    (proof: Proof) => {
      if (proof.from) return void chrome.tabs.create({ url: addressOf(proof.from.url, proof) });
      if (!url) return;
      if (!here) return void chrome.tabs.create({ url: addressOf(url, proof) });
      if (proof.page) return void chrome.tabs.update(tab.id, { url: addressOf(url, proof) });
      wanted.current = true;
      connect().postMessage({
        quotes: shown ?? [],
        show: proof.quote,
        seconds: proof.seconds,
      } satisfies MarksRequest);
    },
    [url, here, tab.id, shown, connect],
  );
  return { show, canMark: markable && quotes.length > 0, marks };
}

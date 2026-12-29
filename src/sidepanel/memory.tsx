import { useEffect, useState } from "react";
import { WHATS_NEW } from "../core/prompts";
import { findRelated, getStats, onHistoryChange } from "../core/history";
import { addressOf, checkProofs } from "../core/proofs";
import { updateSettings, useSettings } from "../core/settings";
import { formatAgo, stripMarkdown } from "../core/text";
import { toast } from "../ui/toast";
import { destination } from "./Pages";
import { isBusy, saveNow, useSession, whatsNew } from "./session";

/** A page read before on the same subject, found among those kept on this computer. */
export function Related({ id, tabId }: { id: string; tabId: number }) {
  const goesTo = useSettings((state) => destination(state.settings));
  const { messages, phase } = useSession();
  const [found, setFound] = useState<Awaited<ReturnType<typeof findRelated>>>();
  useEffect(() => {
    let current = true;
    const look = () =>
      void findRelated(id).then((related) => {
        if (current) setFound(related);
      });
    look();
    // The page being read is itself still being saved at first.
    const stop = onHistoryChange(look);
    return () => {
      current = false;
      stop();
    };
  }, [id]);
  if (!found) return null;

  const { entry, others, text, passage } = found;
  const compared = messages.some((message) => message.content === WHATS_NEW);
  const count = others.length === 1 ? "the page above" : `${others.length} pages you've read`;
  // One line of it, because a link can't point to words on both sides of a line break.
  const quote = passage
    .split("\n")
    .map((line) => stripMarkdown(line))
    .reduce((longest, line) => (line.length > longest.length ? line : longest), "")
    .split(" ")
    .slice(0, 12)
    .join(" ");
  const [proof] = checkProofs({ type: entry.type, ...text }, [{ line: 1, quote }]);
  return (
    <aside className="related" aria-label="Related page you've read">
      <p className="kicker">Related, read {formatAgo(entry.updatedAt)}</p>
      <a href={addressOf(entry.url, proof)} target="_blank" rel="noopener noreferrer">
        {entry.title}
      </a>
      <p>{stripMarkdown(passage).replace(/\s+/g, " ")}</p>
      {!compared && (
        <div className="compare">
          <button
            type="button"
            className="button secondary small"
            disabled={isBusy(phase)}
            onClick={() => void whatsNew(tabId, others)}
          >
            {WHATS_NEW}
          </button>
          <span>
            Compares with {count}. {goesTo}
          </span>
        </div>
      )}
    </aside>
  );
}

/** Offered once, after the third summary, when there is something worth remembering. */
export function MemoryOffer({ tabId }: { tabId: number }) {
  const { memory, memoryAsked } = useSettings((state) => state.settings);
  const [ready, setReady] = useState(false);
  const asked = memory || memoryAsked;
  useEffect(() => {
    if (asked) return;
    void getStats().then((stats) =>
      setReady(Object.values(stats).reduce((sum, day) => sum + day.summaries, 0) >= 3),
    );
  }, [asked]);
  if (asked || !ready) return null;

  const turnOn = async () => {
    await updateSettings({ memory: true, memoryAsked: true });
    saveNow(tabId);
    toast("Memory is on");
  };
  return (
    <section className="offer" aria-labelledby="offer">
      <h2 id="offer">Remember what you read?</h2>
      <p>
        LucidPages can keep the text of pages you summarize or ask about, only on this computer. You
        can search it, ask about it later and see related pages you've read. It isn't encrypted.
      </p>
      <div className="error-actions">
        <button type="button" className="button small" onClick={() => void turnOn()}>
          Turn on
        </button>
        <button
          type="button"
          className="button secondary small"
          onClick={() => void updateSettings({ memoryAsked: true })}
        >
          No thanks
        </button>
      </div>
    </section>
  );
}

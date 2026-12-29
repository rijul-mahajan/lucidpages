import { useEffect, useState } from "react";
import { countTexts, exportHistory, forgetTexts, onHistoryChange } from "../core/history";
import { updateSettings, useSettings } from "../core/settings";
import { dayKey } from "../core/text";
import { Confirm } from "../ui/controls";
import { toast } from "../ui/toast";

export function MemorySettings() {
  const { settings } = useSettings();
  const [count, setCount] = useState(0);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    const load = () => void countTexts().then(setCount);
    load();
    return onHistoryChange(load);
  }, []);
  const pages = `${count.toLocaleString()} ${count === 1 ? "page" : "pages"}`;

  const download = async () => {
    // shortcut: builds the whole file in memory, fine to a few hundred MB; stream it beyond that.
    const file = new Blob([JSON.stringify(await exportHistory(), null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `lucidpages-${dayKey()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    toast("Saved to your downloads");
  };

  return (
    <>
      <section>
        <div className="rows">
          <label>
            <span>
              Remember pages I read
              <span className="hint">
                Keeps the text of pages you summarize or ask about, so you can search it, ask about
                it later and see related pages. Turning this off keeps what's already saved.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={settings.memory}
              onChange={(event) =>
                void updateSettings({ memory: event.target.checked, memoryAsked: true })
              }
            />
          </label>
        </div>
        <p className="hint">
          Saved only on this computer, and not encrypted. Pages in Incognito windows are never
          saved. A page's text is sent to your chosen model only when you ask about that page or
          compare it with another.
        </p>
      </section>
      <section>
        <h2>Your data</h2>
        <div className="rows">
          <div>
            <span>
              Export everything
              <span className="hint">
                Summaries, questions and the full text of {pages}, as one JSON file.
              </span>
            </span>
            <button
              type="button"
              className="button secondary small"
              onClick={() => void download()}
            >
              Export
            </button>
          </div>
          <div>
            <span>
              Delete saved page text
              <span className="hint">Your latest 100 summaries stay in History.</span>
            </span>
            <button
              type="button"
              className="button danger small"
              disabled={!count}
              onClick={() => setConfirming(true)}
            >
              Delete
            </button>
          </div>
        </div>
      </section>
      <Confirm
        open={confirming}
        title="Delete saved page text?"
        body={`This deletes the text of ${pages} from this computer, and any summaries older than your latest 100. It can't be undone.`}
        action="Delete"
        onConfirm={() => void forgetTexts().then(() => toast("Deleted"))}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}

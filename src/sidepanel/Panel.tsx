import { Clock3, PenLine, Settings2 } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { modelLabel } from "../core/engine";
import { useSettings } from "../core/settings";
import { IconButton } from "../ui/controls";
import { Logo } from "../ui/logo";
import { Toaster } from "../ui/toast";
import { Composer } from "./Composer";
import { History } from "./History";
import { Home } from "./Home";
import { Reading } from "./Reading";
import { isBusy, openEntry, reset, usePanel, useSession } from "./session";

export function Panel() {
  const tab = usePanel((state) => state.tab);
  const session = useSession();
  const engine = useSettings((state) => modelLabel(state.settings));
  const [showHistory, setShowHistory] = useState(false);
  const started = isBusy(session.phase) || session.page || session.messages.length || session.error;

  /** Cross-fades between views using the browser's own view transitions. */
  const go = (change: () => void) => document.startViewTransition(() => flushSync(change));

  return (
    <div className="panel">
      <header className="panel-header">
        <Logo size={24} />
        <button
          type="button"
          className="engine"
          title="Change model"
          onClick={() => openSettings("engine")}
        >
          {engine}
        </button>
        {tab && (started || showHistory) && (
          <IconButton
            label="Start over"
            onClick={() =>
              go(() => {
                reset(tab.id);
                setShowHistory(false);
              })
            }
          >
            <PenLine />
          </IconButton>
        )}
        <IconButton
          label="History"
          aria-pressed={showHistory}
          onClick={() => go(() => setShowHistory(!showHistory))}
        >
          <Clock3 />
        </IconButton>
        <IconButton label="Settings" align="end" onClick={() => openSettings()}>
          <Settings2 />
        </IconButton>
      </header>

      {showHistory ? (
        <History
          onOpen={(entry) =>
            go(() => {
              if (tab) openEntry(tab.id, entry);
              setShowHistory(false);
            })
          }
        />
      ) : started && tab ? (
        <Reading key={`reading-${tab.id}`} tab={tab} session={session} />
      ) : (
        <Home tab={tab} />
      )}
      {!showHistory && <Composer key={`composer-${tab?.id}`} tab={tab} session={session} />}
      <Toaster />
    </div>
  );
}

export function openSettings(section?: string) {
  if (!section) return void chrome.runtime.openOptionsPage();
  void chrome.tabs.create({
    url: chrome.runtime.getURL(`src/options/index.html?tab=${section}`),
  });
}

import { useEffect, useState } from "react";
import { AppError, describeError } from "../core/errors";
import { updateSettings, useSettings } from "../core/settings";
import { EnginePicker, OwnKey } from "../options/EngineSettings";
import { ConsentTerms } from "../ui/consent";
import { Logo } from "../ui/logo";

/** The same words the panel uses for anyone who hasn't agreed here. */
const NOTICE = describeError(new AppError("consent"));
const EXAMPLE = "https://en.wikipedia.org/wiki/Speed_reading";

export function Welcome() {
  const engine = useSettings((state) => state.settings.engine);
  const asking = useSettings(({ settings }) => settings.engine === "free" && !settings.freeConsent);
  const [windowId, setWindowId] = useState<number>();
  useEffect(() => void chrome.windows.getCurrent().then(({ id }) => setWindowId(id)), []);

  const tryIt = () => {
    if (windowId === undefined) return;
    // Chrome opens the panel only while it can still see the click, so this comes first.
    void chrome.sidePanel.open({ windowId });
    if (asking) void updateSettings({ freeConsent: true });
    void chrome.tabs.create({ url: EXAMPLE });
  };

  return (
    <main className="welcome">
      <Logo size={44} />
      <h1>
        Read what <mark>matters</mark>.
      </h1>
      <p className="lead">Summaries and answers, right beside any article, video or PDF.</p>

      <section>
        <h2>Choose where summaries are written</h2>
        <p className="hint">This decides who sees page text. Change it anytime.</p>
        <EnginePicker />
      </section>
      {engine === "key" && <OwnKey />}

      <section>
        <h2>Open it whenever you're reading</h2>
        <ul className="ways">
          <li>Click the toolbar icon. Pin it from the puzzle-piece menu.</li>
          <li>Press the tab at the edge of any page.</li>
          <li>Select a word or passage to have it explained.</li>
        </ul>
        <p className="hint">Reload pages that were already open to see the tab.</p>
      </section>

      {asking && (
        <section className="notice">
          <h2>{NOTICE.title}</h2>
          <p>{NOTICE.body}</p>
          <ConsentTerms />
        </section>
      )}
      <button type="button" className="button" onClick={tryIt}>
        {asking ? "Agree and try it on an article" : "Try it on an article"}
      </button>
    </main>
  );
}

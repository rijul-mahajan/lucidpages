import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { findSummary, getHistory, type Entry } from "../core/history";
import { isReadable, readHeadings } from "../core/page";
import { fillQuestions, questionsFrom } from "../core/questions";
import { FORMATS, LENGTHS, updateSettings, useSettings } from "../core/settings";
import { formatAgo, siteOf } from "../core/text";
import { Segmented } from "../ui/controls";
import { ask, openEntry, summarize, type Tab } from "./session";

export function Home({ tab }: { tab: Tab | null }) {
  const { settings } = useSettings();
  const saved = useSavedSummary(tab?.url);
  const questions = usePageQuestions(tab);
  const custom = settings.engine === "key" && settings.customPrompt.trim() !== "";
  if (!tab) return <main className="home" />;

  if (!isReadable(tab.url))
    return (
      <main className="home">
        <p className="kicker">Nothing to read here</p>
        <h1 className="page-title">Open an article, a video or a PDF.</h1>
        <p className="muted">Chrome blocks extensions on its own pages and the Web Store.</p>
      </main>
    );

  const title = tab.title || tab.url;
  return (
    <main className="home">
      <p className="kicker">{siteOf(tab.url)}</p>
      <h1 className="page-title" data-long={title.length > 70 || undefined}>
        {title}
      </h1>

      {custom ? (
        <p className="muted">Using your custom prompt.</p>
      ) : (
        <div className="quick-options">
          <Segmented
            label="Summary length"
            options={LENGTHS}
            value={settings.length}
            onChange={(length) => void updateSettings({ length })}
          />
          <Segmented
            label="Summary format"
            options={FORMATS}
            names={{ "Key points": "Points" }}
            value={settings.format}
            onChange={(format) => void updateSettings({ format })}
          />
        </div>
      )}

      <button type="button" className="button summarize" onClick={() => void summarize(tab.id)}>
        Summarize
      </button>
      {saved && (
        <button type="button" className="button quiet" onClick={() => openEntry(tab.id, saved)}>
          Open summary from {formatAgo(saved.updatedAt)}
        </button>
      )}

      <section className="questions" aria-labelledby="questions">
        <h2 id="questions">Or go straight to a question</h2>
        {questions.map((question) => (
          <button key={question} type="button" onClick={() => void ask(tab.id, question)}>
            {question}
            <ArrowRight aria-hidden="true" />
          </button>
        ))}
      </section>
    </main>
  );
}

/** Questions the page's author already asks in its headings. Nothing is sent anywhere. */
function usePageQuestions(tab: Tab | null): string[] {
  const [found, setFound] = useState<{ url: string; questions: string[] }>();
  // The tab is a new object whenever it loads further, which is when to look again.
  useEffect(() => {
    let current = true;
    if (tab && isReadable(tab.url))
      void readHeadings(tab.id).then((headings) => {
        if (current) setFound({ url: tab.url, questions: questionsFrom(headings) });
      });
    return () => {
      current = false;
    };
  }, [tab]);
  return fillQuestions(found && found.url === tab?.url ? found.questions : []);
}

function useSavedSummary(url: string | undefined): Entry | undefined {
  const [found, setFound] = useState<{ url: string; entry?: Entry }>();
  useEffect(() => {
    let current = true;
    if (url)
      void getHistory().then((all) => {
        if (current) setFound({ url, entry: findSummary(all, url) });
      });
    return () => {
      current = false;
    };
  }, [url]);
  return found?.url === url ? found?.entry : undefined;
}

import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  clearHistory,
  deleteEntry,
  getHistory,
  hasWords,
  onHistoryChange,
  restoreEntry,
  searchTexts,
  type Entry,
} from "../core/history";
import { formatAgo, stripMarkdown } from "../core/text";
import { Confirm, IconButton, Segmented } from "../ui/controls";
import { toast } from "../ui/toast";

const FILTERS = ["All", "Summaries", "Questions"] as const;
type Filter = (typeof FILTERS)[number];
/** Enough to browse. Search looks through everything. */
const PAGE = 100;

export function History({ onOpen }: { onOpen: (entry: Entry) => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const inText = useTextSearch(query);

  useEffect(() => {
    const load = () => void getHistory().then(setEntries);
    load();
    return onHistoryChange(load);
  }, []);

  if (!entries) return <main className="history" />;
  if (!entries.length)
    return (
      <main className="history empty">
        <h1 className="page-title">Nothing saved yet</h1>
        <p className="muted">Your summaries and questions are kept here, on this device.</p>
      </main>
    );

  const shown = entries.filter((entry) => matches(entry, filter, query, inText));
  return (
    <main className="history">
      <h1 className="sr-only">History</h1>
      <div className="history-filters">
        <input
          type="search"
          className="input"
          placeholder="Search history"
          aria-label="Search history"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Segmented label="Show" options={FILTERS} value={filter} onChange={setFilter} />
      </div>
      {shown.length === 0 && <p className="muted none">No matches.</p>}
      <ul>
        {shown.slice(0, limit).map((entry) => (
          <li key={entry.id}>
            <button type="button" className="entry" onClick={() => onOpen(entry)}>
              <span className="entry-title">{entry.title}</span>
              <span className="entry-preview">{inText.get(entry.id) ?? preview(entry)}</span>
              <span className="entry-meta">
                {entry.site && <span>{entry.site}</span>}
                <span>{formatAgo(entry.updatedAt)}</span>
              </span>
            </button>
            <IconButton
              label="Delete"
              align="end"
              onClick={() => {
                void deleteEntry(entry.id).then((deleted) =>
                  toast("Deleted", () => void (deleted && restoreEntry(deleted))),
                );
              }}
            >
              <Trash2 />
            </IconButton>
          </li>
        ))}
      </ul>
      <div className="history-actions">
        {shown.length > limit && (
          <button
            type="button"
            className="button secondary small"
            onClick={() => setLimit(limit + PAGE)}
          >
            Show older
          </button>
        )}
        <button type="button" className="button danger small" onClick={() => setConfirming(true)}>
          Clear history
        </button>
      </div>
      <Confirm
        open={confirming}
        title="Clear all history?"
        body={`This deletes ${entries.length === 1 ? "your saved item" : `all ${entries.length} saved items`} from this device${entries.some((entry) => entry.terms) ? ", with the page text you kept" : ""}. Time saved is kept.`}
        action="Clear history"
        onConfirm={() => void clearHistory()}
        onClose={() => setConfirming(false)}
      />
    </main>
  );
}

/** Looks through the text of kept pages, once the typing pauses. */
function useTextSearch(query: string): Map<string, string> {
  const [found, setFound] = useState({ query: "", texts: new Map<string, string>() });
  const wanted = query.trim();
  useEffect(() => {
    if (wanted.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      void searchTexts(wanted).then((texts) => {
        if (current) setFound({ query: wanted, texts });
      });
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted]);
  return found.query === wanted ? found.texts : new Map();
}

function matches(
  entry: Entry,
  filter: Filter,
  query: string,
  inText: Map<string, string>,
): boolean {
  if (filter === "Summaries" && !entry.summary) return false;
  if (filter === "Questions" && !entry.messages.length) return false;
  const text = [entry.title, entry.site, entry.summary, ...entry.messages.map((m) => m.content)];
  return inText.has(entry.id) || hasWords(text.join("\n"), query.trim());
}

function preview(entry: Entry): string {
  return stripMarkdown(entry.summary || entry.messages[0]?.content || "").slice(0, 160);
}

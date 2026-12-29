import { ArrowUp, Square } from "lucide-react";
import { useRef, useState } from "react";
import { isReadable } from "../core/page";
import { IconButton } from "../ui/controls";
import { AddPages, OtherPages } from "./Pages";
import { ask, isBusy, stop, type Session, type Tab } from "./session";

export function Composer({ tab, session }: { tab: Tab | null; session: Session }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = isBusy(session.phase);
  const usable = tab !== null && (session.page !== null || isReadable(tab.url));

  const send = () => {
    const question = text.trim();
    if (!question || busy || !usable) return;
    setText("");
    void ask(tab.id, question);
    input.current?.focus();
  };

  return (
    <div className="ask">
      {tab && <OtherPages tabId={tab.id} others={session.others} />}
      <form
        className="composer"
        aria-label="Ask a question"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {tab && usable && <AddPages tab={tab} session={session} />}
        <textarea
          ref={input}
          rows={1}
          value={text}
          disabled={!usable}
          placeholder={
            session.others.length
              ? "Ask about these pages"
              : session.messages.length
                ? "Ask a follow-up"
                : "Ask about this page"
          }
          aria-label={session.others.length ? "Ask about these pages" : "Ask about this page"}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // isComposing: Enter confirms a character in Chinese, Japanese and Korean input.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
        />
        {busy && tab ? (
          <IconButton
            label="Stop"
            align="end"
            className="icon-button stop"
            onClick={() => stop(tab.id)}
          >
            <Square fill="currentColor" />
          </IconButton>
        ) : (
          <button
            type="submit"
            className="send"
            aria-label="Send question"
            disabled={!usable || !text.trim()}
          >
            <ArrowUp size={17} />
          </button>
        )}
      </form>
    </div>
  );
}

import {
  HEADINGS_MESSAGE,
  MARKS_PORT,
  READ_MESSAGE,
  type MarksRequest,
  type ReadReply,
} from "../core/actions";
import { mountControls } from "./controls";
import { readHeadings } from "./headings";

chrome.runtime.onMessage.addListener(
  (message, _sender, respond: (reply: ReadReply | string[]) => void) => {
    if (message === HEADINGS_MESSAGE) return respond(readHeadings());
    if (message !== READ_MESSAGE) return;
    // Loaded on demand so that ordinary browsing never pays for the parsers.
    import("./read")
      .then(({ readDocument }) => readDocument())
      .then(respond, (error: unknown) => respond({ kind: "error", message: String(error) }));
    return true;
  },
);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== MARKS_PORT) return;
  const marks = import("./marks");
  let open = true;
  port.onMessage.addListener(async (request: MarksRequest) => {
    const { mark } = await marks;
    if (open) port.postMessage(mark(request));
  });
  port.onDisconnect.addListener(async () => {
    open = false;
    (await marks).clearMarks();
  });
});

if (document.body && document.contentType === "text/html") void mountControls();

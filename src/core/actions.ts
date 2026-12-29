import type { Page } from "./page";

/** A request made outside the side panel (menu, page button) for the panel to carry out. */
export interface PanelAction {
  windowId: number;
  tabId: number;
  at: number;
  /** Text to work on. Absent means summarize the whole page. */
  selection?: string;
  /** Explain the selection instead of summarizing it, given the text around it. */
  explain?: { context: string };
}

/** Sent by the content script. */
export interface PageRequest {
  type: "lucidpages:open";
  selection?: string;
  explain?: PanelAction["explain"];
}

/** Actions the panel didn't pick up in this time are stale and must not fire later. */
export const ACTION_TTL = 15_000;

/** Name of the connection that marks a page. The marks go when it closes. */
export const MARKS_PORT = "lucidpages:marks";
export interface MarksRequest {
  /** Passages to highlight. */
  quotes: string[];
  /** The one to scroll to. */
  show?: string;
  /** Where to move a video. */
  seconds?: number;
}

/** What the content script sends back when asked to read. */
export type ReadReply =
  | { kind: "page"; page: Omit<Page, "words" | "truncated"> }
  | { kind: "pdf"; url: string }
  | { kind: "error"; message: string };

export const READ_MESSAGE = "lucidpages:read";
/** Asks only for the page's headings, which stay in the browser. */
export const HEADINGS_MESSAGE = "lucidpages:headings";

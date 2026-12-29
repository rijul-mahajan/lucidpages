import type { PageRequest } from "../core/actions";
import { DEFAULT_CONTROLS, type PageControls } from "../core/controls";
import { countWords } from "../core/text";
import styles from "./controls.css?inline";

const MIN_SELECTION_WORDS = 20;
/** How long the pill waits to be used. */
const PILL_MS = 4000;
/** How far the selection may scroll before the pill lets go of it. */
const PILL_SCROLL_PX = 80;
/** The logo without its tile, which the ink-coloured page button stands in for. */
const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M11 8v16" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><path d="M11 24h12" stroke="#ffe04a" stroke-width="6" stroke-linecap="round"/></svg>`;

/** How much of the text around a selection goes along to say what it means there. */
const CONTEXT_CHARS = 1200;

/** Adds the page button and the pill that follows a text selection. */
export async function mountControls() {
  const stored = await chrome.storage.sync.get<{ controls?: PageControls }>("controls");
  let controls: PageControls = { ...DEFAULT_CONTROLS, ...stored.controls };

  // An extension update leaves the previous version's dead controls on the page.
  document.getElementById("lucidpages-root")?.remove();
  const root = document.createElement("div");
  root.id = "lucidpages-root";
  const shadow = root.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = styles;

  const button = createButton("page-button", LOGO);
  button.ariaLabel = button.title = "Summarize this page with LucidPages";
  const pill = document.createElement("div");
  pill.className = "pill";
  const explain = createButton("", "Explain");
  explain.ariaLabel = "Explain selected text with LucidPages";
  const summarize = createButton("", "Summarize");
  summarize.ariaLabel = "Summarize selected text with LucidPages";
  pill.append(explain, summarize);
  shadow.append(style, button, pill);
  document.body.append(root);

  const send = (selection?: string, explain?: PageRequest["explain"]) => {
    const request: PageRequest = { type: "lucidpages:open", selection, explain };
    // Throws once the extension has been updated or removed; the page then has nothing to talk to.
    try {
      void chrome.runtime.sendMessage(request);
    } catch {
      root.remove();
    }
  };

  const render = () => {
    button.hidden = !controls.button;
    button.dataset.side = controls.side;
    button.style.top = `${controls.top * 100}%`;
    if (!controls.selection) hidePill();
  };

  makeDraggable(
    button,
    () => send(),
    (side, top) => {
      controls = { ...controls, side, top };
      render();
      void chrome.storage.sync.set({ controls });
    },
  );

  let selected = "";
  let context = "";
  let font: Promise<void> | undefined;
  // Set by a new selection, so that a click or key press can't bring back a dismissed pill.
  let changed = false;
  let shownAt = 0;
  let timer: ReturnType<typeof setTimeout>;
  const hidePill = () => pill.classList.remove("shown");
  const hidePillLater = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!pill.matches(":hover, :focus-within")) hidePill();
    }, PILL_MS);
  };
  const placePill = () => {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return hidePill();
    const box = selection.getRangeAt(0).getBoundingClientRect();
    if (!pill.classList.contains("shown")) shownAt = box.top;
    else if (Math.abs(box.top - shownAt) > PILL_SCROLL_PX) return hidePill();
    const above = box.top > 56;
    const edge = above ? box.top - 44 : box.bottom + 8;
    const margin = pill.offsetWidth / 2 + 8;
    pill.style.left = `${Math.min(Math.max(box.left + box.width / 2, margin), innerWidth - margin)}px`;
    pill.style.top = `${Math.min(Math.max(edge, 8), innerHeight - 44)}px`;
  };
  const onSelectionEnd = (event: Event) => {
    if (!controls.selection || event.composedPath().includes(root)) return;
    // The selection is only final after the event has been handled.
    setTimeout(async () => {
      if (!changed) return;
      changed = false;
      selected = getSelection()?.toString().trim() ?? "";
      // Text being written isn't text being read.
      const writing =
        getSelection()?.anchorNode?.parentElement?.isContentEditable ||
        document.activeElement?.matches("input, textarea");
      if (!/\p{L}{2}/u.test(selected) || writing) return hidePill();
      context = contextOf(selected);
      summarize.hidden = countWords(selected) < MIN_SELECTION_WORDS;
      // Loaded on demand so that pages where nobody selects text never pay for it.
      font ??= import("./font").then(({ loadFont }) => loadFont());
      await font.catch(() => {}); // The system font will do.
      if (getSelection()?.isCollapsed) return;
      hidePill();
      placePill();
      pill.classList.add("shown");
      hidePillLater();
    });
  };
  document.addEventListener("mouseup", onSelectionEnd);
  document.addEventListener("keyup", (event) => {
    if (event.key === "Shift") onSelectionEnd(event);
  });
  document.addEventListener("selectionchange", () => {
    changed = true;
    if (getSelection()?.isCollapsed) hidePill();
  });
  document.addEventListener("copy", hidePill);
  addEventListener(
    "scroll",
    () => {
      if (pill.classList.contains("shown")) placePill();
    },
    { capture: true, passive: true },
  );
  pill.addEventListener("pointerleave", hidePillLater);
  pill.addEventListener("focusout", hidePillLater);
  // Reaching for the pill just as it fades brings it back.
  pill.addEventListener("pointerenter", (event) => {
    if (!event.buttons && !getSelection()?.isCollapsed) pill.classList.add("shown");
  });
  // Keep the page's selection when the pill is pressed.
  pill.addEventListener("mousedown", (event) => event.preventDefault());
  explain.addEventListener("click", () => send(selected, { context }));
  summarize.addEventListener("click", () => send(selected));
  pill.addEventListener("click", (event) => {
    // A miss, on the divider between the two, does nothing.
    if (event.target !== pill) hidePill();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.controls) return;
    controls = { ...DEFAULT_CONTROLS, ...(changes.controls.newValue as Partial<PageControls>) };
    render();
  });
  render();
}

/** The paragraph the selection is in, or the part of it around the selection. */
function contextOf(selected: string): string {
  const node = getSelection()?.getRangeAt(0).commonAncestorContainer;
  const element = node instanceof Element ? node : node?.parentElement;
  const block = element?.closest(
    "p, li, td, blockquote, dd, pre, figcaption, section, div, article",
  );
  const text = (block?.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= CONTEXT_CHARS) return text;
  const at = Math.max(0, text.indexOf(selected.replace(/\s+/g, " ").slice(0, 80)));
  return text.slice(Math.max(0, at - CONTEXT_CHARS / 2), at + CONTEXT_CHARS / 2);
}

function createButton(className: string, html: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.innerHTML = html;
  return button;
}

function makeDraggable(
  button: HTMLButtonElement,
  onPress: () => void,
  onDrop: (side: PageControls["side"], top: number) => void,
) {
  let start: { x: number; y: number; top: number } | null = null;
  let dragged = false;
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY, top: button.getBoundingClientRect().top };
    dragged = false;
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener("pointermove", (event) => {
    if (!start) return;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (!dragged && Math.hypot(x, y) < 5) return;
    dragged = true;
    button.classList.add("dragging");
    button.style.translate = `${x}px ${y}px`;
  });
  const end = (event: PointerEvent) => {
    if (start && dragged && event.type === "pointerup") {
      const top = (start.top + event.clientY - start.y) / innerHeight;
      onDrop(event.clientX < innerWidth / 2 ? "left" : "right", Math.min(Math.max(top, 0.05), 0.9));
    }
    start = null;
    button.classList.remove("dragging");
    button.style.translate = "";
  };
  button.addEventListener("pointerup", end);
  button.addEventListener("pointercancel", end);
  // Fires after pointerup, and on its own for keyboard activation.
  button.addEventListener("click", () => {
    if (!dragged) onPress();
    dragged = false;
  });
}

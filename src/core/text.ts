const WORDS_PER_MINUTE = 238;

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function readingMinutes(words: number): number {
  return words / WORDS_PER_MINUTE;
}

/** Parses "1:02:03", "10:30" or "45" into minutes. Returns 0 for anything else. */
export function durationToMinutes(duration: string | undefined): number {
  if (!duration || !/^\d+(:\d+){0,2}$/.test(duration)) return 0;
  return duration.split(":").reduce((total, part) => total * 60 + Number(part), 0) / 60;
}

export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const rest = rounded % 60;
  return `${Math.floor(rounded / 60)} h${rest ? ` ${rest} min` : ""}`;
}

/** Seconds as "12:30" or "1:02:03". */
export function formatTime(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatAgo(timestamp: number, now = Date.now()): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const date = new Date(timestamp);
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year });
}

export function siteOf(url: string): string {
  try {
    const { hostname, protocol } = new URL(url);
    return protocol === "file:" ? "Local file" : hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Identifies a page: ignores in-page anchors but keeps hash-based app routes. */
export function pageKey(url: string): string {
  const [base, hash = ""] = url.split("#", 2);
  return /^[!/]/.test(hash) ? `${base}#${hash}` : base;
}

/** Cuts text to a limit, preferring a paragraph or sentence boundary near the end. */
export function truncate(text: string, limit: number): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false };
  const head = text.slice(0, limit);
  const boundary = Math.max(head.lastIndexOf("\n\n"), head.lastIndexOf(". ") + 1);
  return { text: head.slice(0, boundary > limit * 0.8 ? boundary : limit), truncated: true };
}

/** Reduces Markdown to plain prose for previews and speech. */
export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function fileName(title: string): string {
  const safe = title
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, "");
  return `${safe || "summary"}.md`;
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day a free request counts towards. Google starts a new one at midnight Pacific time. */
export function quotaDay(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

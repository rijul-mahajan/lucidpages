export type ErrorCode =
  | "restricted"
  | "file-access"
  | "unreachable-page"
  | "no-text"
  | "other-pages"
  | "no-key"
  | "bad-key"
  | "no-model"
  | "consent"
  | "daily-limit"
  | "sign-in"
  | "region"
  | "rate-limit"
  | "no-credit"
  | "too-long"
  | "blocked"
  | "unavailable"
  | "offline"
  | "ollama"
  | "device-unavailable"
  | "empty"
  | "cut-off"
  | "unknown";

/** Which settings section, if any, would fix the problem. */
type Fix = "engine" | undefined;

const COPY: Record<ErrorCode, { title: string; body: string; fix?: Fix }> = {
  restricted: {
    title: "This page is off limits",
    body: "Chrome blocks extensions on its own pages and the Web Store.",
  },
  "file-access": {
    title: "Chrome is blocking local files",
    body: "In chrome://extensions, open LucidPages and turn on “Allow access to file URLs”.",
  },
  "unreachable-page": {
    title: "Couldn't read this page",
    body: "Reload the page and try again.",
  },
  "no-text": {
    title: "Not enough text here",
    body: "There is too little readable text to summarize. Scanned PDFs often have none.",
  },
  "other-pages": {
    title: "Couldn't read the other pages",
    body: "Open and reload them, or choose others, then ask again.",
  },
  "no-key": {
    title: "Finish setting up your model",
    body: "Your provider still needs an API key or model name.",
    fix: "engine",
  },
  "bad-key": {
    title: "Your API key was refused",
    body: "Check that it is current and can use this model.",
    fix: "engine",
  },
  "no-model": {
    title: "Model not found",
    body: "Check the model name in settings.",
    fix: "engine",
  },
  consent: {
    title: "Before you use the free models",
    body: "They send page text and your questions to Google. Google may use them, and the replies, to improve its products, and people there may read them. Don't use them on private pages.",
    fix: "engine",
  },
  "daily-limit": {
    title: "Today's free requests are used up",
    body: "They reset daily. To continue now, use your own key or the on-device model.",
    fix: "engine",
  },
  "sign-in": {
    title: "No free requests left today",
    body: "They're shared across your network. Sign in with Google to get more.",
    fix: "engine",
  },
  region: {
    title: "Free models aren't available here",
    body: "Google doesn't allow them in the EEA, Switzerland or the UK. Use your own key or the on-device model.",
    fix: "engine",
  },
  "rate-limit": {
    title: "Too many requests",
    body: "Wait a minute, then try again.",
  },
  "no-credit": {
    title: "Your provider account is out of credit",
    body: "Add credit or check billing with your provider, or choose another model.",
    fix: "engine",
  },
  "too-long": {
    title: "Too long for this model",
    body: "Summarize a selection, or choose a model that takes longer pages.",
    fix: "engine",
  },
  blocked: {
    title: "The provider declined",
    body: "Its safety filter blocked this. Another provider may accept it.",
    fix: "engine",
  },
  unavailable: {
    title: "The model service isn't responding",
    body: "This is usually brief. Try again soon, or switch models.",
    fix: "engine",
  },
  offline: {
    title: "No connection",
    body: "Check your connection, then try again.",
  },
  ollama: {
    title: "Couldn't reach Ollama",
    body: "Check that it is running and was started with OLLAMA_ORIGINS=chrome-extension://*",
    fix: "engine",
  },
  "device-unavailable": {
    title: "No on-device model here",
    body: "This browser or computer doesn't support it. Choose another option.",
    fix: "engine",
  },
  empty: {
    title: "The model returned nothing",
    body: "Try again, or choose another model.",
    fix: "engine",
  },
  "cut-off": {
    title: "This was cut short",
    body: "The model stopped before it finished. Try again, or choose another model.",
    fix: "engine",
  },
  unknown: { title: "Something went wrong", body: "Try again.", fix: "engine" },
};

export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, detail = "") {
    super(detail || code);
    this.name = "AppError";
    this.code = code;
  }
}

export interface ErrorInfo {
  code: ErrorCode;
  title: string;
  body: string;
  fix?: Fix;
}

export function describeError(error: unknown): ErrorInfo {
  const code = error instanceof AppError ? error.code : "unknown";
  return { code, ...COPY[code] };
}

/** Turns an HTTP failure from any provider into one of our error codes. */
export function errorFromResponse(status: number, body: string): AppError {
  const detail = `${status} ${body.slice(0, 4000)}`;
  const text = body.toLowerCase();
  const code = ((): ErrorCode => {
    if (/context.?length|too (long|large)|maximum context|token count/.test(text))
      return "too-long";
    // OpenAI and Anthropic. Google words an ordinary limit almost the same way.
    if (/insufficient_quota|credit balance is too low/.test(text)) return "no-credit";
    if (status === 401 || status === 403 || /api key not valid|invalid.?api.?key/.test(text))
      return "bad-key";
    if (status === 451) return "region";
    if (status === 404) return "no-model";
    if (status === 413) return "too-long";
    if (status === 429) return "rate-limit";
    if (status >= 500) return "unavailable";
    return "unknown";
  })();
  return new AppError(code, detail);
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

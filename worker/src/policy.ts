interface Limits {
  /**
   * One signed-in person, or everyone on one network who isn't signed in. Nothing a caller can reset
   * or invent decides which. Keep in step with `src/core/models.ts` in the extension.
   */
  each: number;
  /**
   * Everyone who isn't signed in. Changing networks costs little, so this keeps the rest for people
   * who are.
   */
  anonymous: number;
  total: number;
}

/** Daily limits per model. */
export const LIMITS: Record<string, Limits> = {
  // Totals are a little under Google's 500, because its count includes our retries.
  "gemini-3.5-flash-lite": { each: 10, anonymous: 240, total: 480 },
  "gemini-3.1-flash-lite": { each: 10, anonymous: 240, total: 480 },
};

/** The day a request counts towards. Google starts a new one at midnight Pacific time. */
export function quotaDay(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

/** One person's or network's requests in a day. */
export interface Count {
  day: string;
  used: number;
  refunded?: number;
}

/** Whether a request failed for reasons of Google's own, so shouldn't cost anyone theirs. */
export function isGooglesFault(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Gives a request back, or null if it can't be. No more than a day's worth, or someone could set off
 * Google's limits on purpose and use up the shared totals, which failures still count towards.
 */
export function refund(count: Count | undefined, day: string, limit: number): Count | null {
  const refunded = count?.refunded ?? 0;
  if (count?.day !== day || count.used < 1 || refunded >= limit) return null;
  return { day, used: count.used - 1, refunded: refunded + 1 };
}

const OUTSIDE_EU = ["IS", "LI", "NO", "CH", "GB"];

/** Google's free tier may not be offered to people in the EEA, Switzerland or the UK. */
export function isServed(cf?: { country?: string; isEUCountry?: string }): boolean {
  return cf?.isEUCountry !== "1" && !OUTSIDE_EU.includes(cf?.country ?? "");
}

/**
 * The network an address belongs to. An IPv6 connection comes with at least a /64, so counting single
 * addresses there would let one person have as many as they like.
 */
export function networkOf(address: string): string {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1];
  if (!address.includes(":")) return address;
  const [head, tail] = address.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : 8 - start.length - end.length;
  const groups = [...start, ...Array<string>(Math.max(0, zeros)).fill("0"), ...end];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":")}::/64`;
}

/** 800K characters of page text, with room for multi-byte scripts and the conversation. */
export const MAX_BODY_BYTES = 4_000_000;
const MAX_OUTPUT_TOKENS = 8192;

const ROUTE = /^\/v1beta\/models\/([\w.-]+):(streamGenerateContent|generateContent)$/;

/**
 * Reads the model from the path that will be called, never from a header: trusting a
 * header would let a caller be counted against one model while using another.
 */
export function parseRoute(pathname: string): { model: string; method: string } | null {
  const [, model, method] = pathname.match(ROUTE) ?? [];
  return model && Object.hasOwn(LIMITS, model) ? { model, method } : null;
}

/** Keeps websites from using the relay through their visitors. A browser won't let them fake this. */
export function isExtension(headers: Headers): boolean {
  const origin = headers.get("origin");
  return !origin || origin.startsWith("chrome-extension://");
}

/** Passes on only text generation fields, so the shared key can't be used for paid tools. */
export function sanitizeBody(raw: string): string | null {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  const { contents, systemInstruction, generationConfig } = (body ?? {}) as {
    contents?: unknown;
    systemInstruction?: unknown;
    generationConfig?: {
      maxOutputTokens?: unknown;
      temperature?: unknown;
    };
  };
  if (!Array.isArray(contents) || contents.length === 0) return null;
  const requested = Number(generationConfig?.maxOutputTokens) || MAX_OUTPUT_TOKENS;
  const temperature = Number(generationConfig?.temperature ?? 0.4);
  return JSON.stringify({
    contents,
    systemInstruction,
    generationConfig: {
      maxOutputTokens: Math.min(requested, MAX_OUTPUT_TOKENS),
      temperature,
    },
  });
}

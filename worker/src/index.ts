import { DurableObject } from "cloudflare:workers";
import { issuePass, readPass, verifyIdToken } from "./account";
import {
  LIMITS,
  MAX_BODY_BYTES,
  isExtension,
  isGooglesFault,
  isServed,
  networkOf,
  parseRoute,
  quotaDay,
  refund,
  sanitizeBody,
  type Count,
} from "./policy";
import { withRetries } from "./retry";

interface Env {
  GOOGLE_AI_API_KEY: string;
  COUNTERS: DurableObjectNamespace<DailyCounter>;
  /** Signing in is offered once both of these are set. */
  GOOGLE_CLIENT_ID?: string;
  SIGNING_SECRET?: string;
  /** Override Google's addresses in local tests. */
  UPSTREAM?: string;
  GOOGLE_KEYS_URL?: string;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, x-goog-api-client, x-goog-api-key",
};

/** Counts requests for one person, network or model, starting again when Google's own daily limits do. */
export class DailyCounter extends DurableObject<Env> {
  private async today(): Promise<Count> {
    const day = quotaDay();
    const stored = await this.ctx.storage.get<Count>("count");
    return stored?.day === day ? stored : { day, used: 0 };
  }

  /** Looks without counting. */
  async hasRoom(limit: number): Promise<boolean> {
    return (await this.today()).used < limit;
  }

  /** How many are left after this one, or null if there was none to take. */
  async take(limit: number): Promise<number | null> {
    const count = await this.today();
    const used = count.used + 1;
    if (used > limit) return null;
    await this.ctx.storage.put("count", { ...count, used });
    // Forget anyone who hasn't been back in two days.
    await this.ctx.storage.setAlarm(Date.now() + 2 * 86_400_000);
    return limit - used;
  }

  /** Gives one back, and says how many are left. */
  async giveBack(limit: number): Promise<number> {
    const count = await this.today();
    const next = refund(count, count.day, limit);
    if (next) await this.ctx.storage.put("count", next);
    return limit - (next ?? count).used;
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

function fail(status: number, message: string): Response {
  return Response.json({ error: { code: status, message } }, { status, headers: CORS });
}

/** Swaps proof of a Google account for a pass. Nothing is stored. */
async function signIn(request: Request, env: Env): Promise<Response> {
  const { GOOGLE_CLIENT_ID: clientId, SIGNING_SECRET: secret } = env;
  if (!clientId || !secret) return fail(503, "Signing in isn't set up");
  if (request.method === "GET") return Response.json({ clientId }, { headers: CORS });
  if (request.method !== "POST") return fail(405, "Use GET or POST");
  if (Number(request.headers.get("content-length")) > 10_000) return fail(413, "Too large");

  const { idToken, nonce } = await request
    .json<{ idToken?: unknown; nonce?: unknown }>()
    .then((body) => body ?? {})
    .catch(() => ({ idToken: undefined, nonce: undefined }));
  if (typeof idToken !== "string" || typeof nonce !== "string") return fail(400, "Invalid request");
  const keys = await fetch(env.GOOGLE_KEYS_URL ?? "https://www.googleapis.com/oauth2/v3/certs", {
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  if (!keys.ok) return fail(503, "Couldn't check with Google");
  const account = await verifyIdToken(idToken, nonce, clientId, await keys.json());
  if (!account) return fail(401, "Google sign-in couldn't be verified");
  return Response.json({ pass: await issuePass(account, secret) }, { headers: CORS });
}

export default {
  async fetch(request, env): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    const { pathname } = new URL(request.url);
    const signingIn = pathname === "/session";
    const route = parseRoute(pathname);
    if (!route && !signingIn) return fail(404, "Unknown model or method");
    if (!isServed(request.cf)) return fail(451, "Not available in this region");
    if (!isExtension(request.headers)) return fail(403, "Only for the LucidPages extension");
    if (!route)
      return signIn(request, env).catch((error: unknown) => {
        console.error("Sign-in failed", error);
        return fail(503, "Signing in is temporarily unavailable");
      });
    if (request.method !== "POST") return fail(405, "Use POST");

    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES)
      return fail(413, "Request too large");
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, "Request too large");
    const body = sanitizeBody(raw);
    if (!body) return fail(400, "Invalid request");

    const { model, method } = route;
    const { each, anonymous, total } = LIMITS[model];
    const counter = (name: string) => env.COUNTERS.getByName(name);
    const everyone = counter(`total:${model}`);

    try {
      const user = env.SIGNING_SECRET && (await readPass(request.headers, env.SIGNING_SECRET));
      const address = networkOf(request.headers.get("cf-connecting-ip") ?? "unknown");
      // From narrow to wide, so nobody who is refused uses up what they share with others.
      const own = counter(user ? `account:${model}:${user}` : `network:${model}:${address}`);
      let left = await own.take(each);
      const reached =
        left === null
          ? user
            ? "account"
            : "network"
          : !user && (await counter(`anonymous:${model}`).take(anonymous)) === null
            ? "anonymous"
            : (await everyone.take(total)) === null
              ? "total"
              : undefined;
      if (reached) {
        // Which limit, but never whose.
        console.log(JSON.stringify({ event: "limit", model, reached }));
        const helps =
          (reached === "network" || reached === "anonymous") &&
          env.SIGNING_SECRET &&
          env.GOOGLE_CLIENT_ID &&
          (await everyone.hasRoom(total));
        // The extension looks for these words.
        return fail(429, `Daily free limit reached${helps ? ". Sign in to continue" : ""}`);
      }

      const upstream = env.UPSTREAM ?? "https://generativelanguage.googleapis.com";
      const query = method === "streamGenerateContent" ? "?alt=sse" : "";
      const send = () =>
        fetch(`${upstream}/v1beta/models/${model}:${method}${query}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env.GOOGLE_AI_API_KEY },
          body,
          signal: request.signal,
        });
      const response = await withRetries(send, request.signal, (details) => {
        // Never log the body, the key, or whose request it is.
        const line = JSON.stringify({ event: "google", model, method, ...details });
        if (details.status < 400) console.log(line);
        else console.warn(line);
      }).catch(async (error: unknown) => {
        // Pressing Stop isn't Google's fault.
        if (!request.signal.aborted) await own.giveBack(each);
        throw error;
      });
      if (isGooglesFault(response.status)) left = await own.giveBack(each);
      const headers = new Headers(CORS);
      headers.set("content-type", response.headers.get("content-type") ?? "application/json");
      headers.set("x-free-left", String(left));
      const retryAfter = response.headers.get("retry-after");
      if (retryAfter) headers.set("retry-after", retryAfter);
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      console.error("Relay failed", error);
      return fail(503, "The free service is temporarily unavailable");
    }
  },
} satisfies ExportedHandler<Env>;

/** Lets people have their own daily limit without us keeping accounts: a signed pass, and no record. */

const encoder = new TextEncoder();
const PASS_DAYS = 90;
const PASS = /^([\w-]{43})\.(\d{10})\.([\w-]{43})$/;

type GoogleKeys = { keys: (JsonWebKey & { kid?: string })[] };

const seconds = (now: number) => Math.floor(now / 1000);

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function toBase64Url(bytes: ArrayBuffer): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

/** The account an ID token proves, or null if Google didn't just write it for us. */
export async function verifyIdToken(
  token: string,
  nonce: string,
  clientId: string,
  { keys }: GoogleKeys,
  now = Date.now(),
): Promise<string | null> {
  try {
    const [head, body, signature] = token.split(".");
    const parse = (part: string) =>
      JSON.parse(new TextDecoder().decode(fromBase64Url(part))) as Record<string, unknown>;
    const { alg, kid } = parse(head);
    const jwk = keys.find((key) => key.kid === kid);
    if (alg !== "RS256" || !jwk) return null;
    const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
    const signed = encoder.encode(`${head}.${body}`);
    if (!(await crypto.subtle.verify(algorithm, key, fromBase64Url(signature), signed)))
      return null;

    const { iss, aud, exp, sub, nonce: echoed } = parse(body);
    const ours =
      (iss === "https://accounts.google.com" || iss === "accounts.google.com") &&
      aud === clientId &&
      typeof exp === "number" &&
      exp > seconds(now) &&
      nonce !== "" &&
      echoed === nonce;
    return ours && typeof sub === "string" && sub ? sub : null;
  } catch {
    return null; // Malformed.
  }
}

/** Holds a scrambled account id, which can't be turned back into the account without the secret. */
export async function issuePass(
  account: string,
  secret: string,
  now = Date.now(),
): Promise<string> {
  const key = await hmacKey(secret);
  const sign = async (text: string) =>
    toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
  const user = await sign(`account:${account}`);
  const claim = `${user}.${seconds(now) + PASS_DAYS * 86_400}`;
  return `${claim}.${await sign(`pass:${claim}`)}`;
}

/** Whose pass came with a request, or null if there is none, it has expired, or it isn't ours. */
export async function readPass(
  headers: Headers,
  secret: string,
  now = Date.now(),
): Promise<string | null> {
  const pass = headers.get("x-goog-api-key")?.replace(/^free:/, "") ?? "";
  const [, user, expires, signature] = pass.match(PASS) ?? [];
  if (!user || Number(expires) <= seconds(now)) return null;
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    fromBase64Url(signature),
    encoder.encode(`pass:${user}.${expires}`),
  );
  return valid ? user : null;
}

import { beforeAll, expect, test } from "vitest";
import { issuePass, readPass, verifyIdToken } from "./account";

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const NOW = Date.UTC(2027, 0, 1);
const claims = {
  iss: "https://accounts.google.com",
  aud: "us",
  sub: "1234567890",
  exp: NOW / 1000 + 3600,
  nonce: "once",
};
const base64Url = (data: string | ArrayBuffer) => Buffer.from(data as string).toString("base64url");
let google: CryptoKeyPair;
let stranger: CryptoKeyPair;
let keys: { keys: (JsonWebKey & { kid: string })[] };

beforeAll(async () => {
  const make = () =>
    crypto.subtle.generateKey(
      { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
      true,
      ["sign", "verify"],
    );
  [google, stranger] = await Promise.all([make(), make()]);
  const jwk = await crypto.subtle.exportKey("jwk", google.publicKey);
  keys = { keys: [{ ...jwk, kid: "k1" }] };
});

async function token(change: object = {}, { alg = "RS256", kid = "k1", by = google } = {}) {
  const signed = [
    { alg, kid },
    { ...claims, ...change },
  ]
    .map((part) => base64Url(JSON.stringify(part)))
    .join(".");
  const signature = await crypto.subtle.sign(RSA, by.privateKey, Buffer.from(signed));
  return `${signed}.${base64Url(signature)}`;
}
const check = (idToken: string, nonce = "once") => verifyIdToken(idToken, nonce, "us", keys, NOW);

test("only a fresh token that Google wrote for us proves an account", async () => {
  expect(await check(await token())).toBe(claims.sub);

  expect(await check(await token({}, { by: stranger })), "signed by someone else").toBeNull();
  expect(await check(await token({}, { kid: "k2" })), "unknown key").toBeNull();
  expect(await check(await token({}, { alg: "none" })), "no algorithm").toBeNull();
  expect(await check(await token({ aud: "another-app" })), "another app").toBeNull();
  expect(await check(await token({ iss: "https://evil.example" })), "issuer").toBeNull();
  expect(await check(await token({ exp: NOW / 1000 })), "expired").toBeNull();
  expect(await check(await token(), "other"), "another sign-in").toBeNull();
  expect(await check(await token({ nonce: "" }), ""), "no nonce").toBeNull();
  const [head, , signature] = (await token()).split(".");
  const forged = base64Url(JSON.stringify({ ...claims, sub: "victim" }));
  expect(await check(`${head}.${forged}.${signature}`), "altered").toBeNull();
  for (const junk of ["", "a.b.c", "{}"]) expect(await check(junk), junk).toBeNull();
});

test("a pass always leads to the same person, and can't be invented, altered or kept forever", async () => {
  const read = (pass: string, now = NOW, secret = "s") =>
    readPass(new Headers({ "x-goog-api-key": `free:${pass}` }), secret, now);
  const day = 86_400_000;
  const pass = await issuePass("1234567890", "s", NOW);
  const user = await read(pass);
  expect(user).toHaveLength(43);
  expect(pass).not.toContain("1234567890");
  expect(await read(await issuePass("1234567890", "s", NOW + day), NOW + day)).toBe(user);
  expect(await read(await issuePass("1234567891", "s", NOW))).not.toBe(user);

  expect(await read(pass, NOW + 89 * day)).toBe(user);
  expect(await read(pass, NOW + 90 * day)).toBeNull();
  expect(await read(pass, NOW, "another secret")).toBeNull();
  const [, expires, signature] = pass.split(".");
  expect(await read(`${"A".repeat(43)}.${expires}.${signature}`)).toBeNull();
  expect(await read(`${user}.9999999999.${signature}`)).toBeNull();
  for (const none of ["", "0b9c1f0e-1111-4222-8333-444455556666"])
    expect(await read(none)).toBeNull();
  expect(await readPass(new Headers(), "s")).toBeNull();
});

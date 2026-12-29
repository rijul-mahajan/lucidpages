import { expect, test } from "vitest";
import { FREE_MODELS } from "../../src/core/models";
import { quotaDay as extensionDay } from "../../src/core/text";
import {
  isExtension,
  isGooglesFault,
  isServed,
  LIMITS,
  networkOf,
  parseRoute,
  quotaDay,
  refund,
  sanitizeBody,
} from "./policy";

test("the relay and the extension agree on models and limits", () => {
  expect(FREE_MODELS.map(({ id, perDay }) => [id, perDay])).toEqual(
    Object.entries(LIMITS).map(([id, { each }]) => [id, each]),
  );
});

test("the day turns at midnight Pacific, in summer and winter", () => {
  for (const [time, day] of [
    ["2026-12-28T07:59:00Z", "2026-12-27"],
    ["2026-12-28T08:00:00Z", "2026-12-28"],
    ["2026-07-01T06:59:00Z", "2026-06-30"],
    ["2026-07-01T07:00:00Z", "2026-07-01"],
  ])
    expect([quotaDay(new Date(time)), extensionDay(new Date(time))]).toEqual([day, day]);
});

test("the EEA, Switzerland and the UK are turned away", () => {
  for (const cf of [{ country: "DE", isEUCountry: "1" }, { country: "NO" }, { country: "GB" }])
    expect(isServed(cf), cf.country).toBe(false);
  for (const cf of [{ country: "IN" }, { country: "US" }, {}, undefined])
    expect(isServed(cf), cf?.country).toBe(true);
});

test("only text generation on listed models gets through", () => {
  const path = (model: string, method: string) => `/v1beta/models/${model}:${method}`;
  expect(parseRoute(path("gemini-3.1-flash-lite", "streamGenerateContent"))).toEqual({
    model: "gemini-3.1-flash-lite",
    method: "streamGenerateContent",
  });
  for (const bad of [
    path("gemini-3-pro", "generateContent"),
    path("constructor", "generateContent"),
    path("gemini-3.1-flash-lite", "countTokens"),
    "/v1beta/files",
    `/v1beta/models/../${path("gemini-3.1-flash-lite", "generateContent")}`,
  ])
    expect(parseRoute(bad), bad).toBeNull();
});

test("websites can't use the relay through their visitors", () => {
  const from = (origin?: string) => isExtension(new Headers(origin ? { origin } : {}));
  expect(from("chrome-extension://abcdefghijklmnop")).toBe(true);
  expect(from()).toBe(true);
  for (const origin of ["https://example.com", "null"]) expect(from(origin), origin).toBe(false);
});

test("paid tools and oversized outputs are stripped from the body", () => {
  const clean = JSON.parse(
    sanitizeBody(
      JSON.stringify({
        contents: [{ parts: [{ text: "Q" }] }],
        tools: [{ googleSearch: {} }],
        generationConfig: { maxOutputTokens: 1e6, responseModalities: ["IMAGE"] },
      }),
    )!,
  );
  expect(clean.tools).toBeUndefined();
  expect(clean.generationConfig).toEqual({ maxOutputTokens: 8192, temperature: 0.4 });
  for (const bad of ["", "null", "{}", '{"contents":[]}']) expect(sanitizeBody(bad)).toBeNull();
});

test("people who sign in always have a share of their own", () => {
  for (const { each, anonymous, total } of Object.values(LIMITS)) {
    expect(anonymous).toBeLessThanOrEqual(total / 2);
    expect(each).toBeLessThan(anonymous);
  }
});

test("Google's failures are given back, up to a day's worth", () => {
  expect([200, 400, 403, 429, 500, 503].filter(isGooglesFault)).toEqual([429, 500, 503]);

  let count = { day: "a", used: 1 };
  for (let failures = 0; failures < 10; failures++) {
    const next = refund(count, "a", 10)!;
    expect(next.used).toBe(0);
    count = { ...next, used: 1 };
  }
  expect(refund(count, "a", 10)).toBeNull();
  // Yesterday's, or nothing to give back.
  expect(refund({ day: "a", used: 1 }, "b", 10)).toBeNull();
  expect(refund({ day: "a", used: 0 }, "a", 10)).toBeNull();
  expect(refund(undefined, "a", 10)).toBeNull();
});

test("addresses of one IPv6 connection count as one network", () => {
  const home = "2001:db8:1:2::/64";
  for (const address of ["2001:db8:1:2::1", "2001:0DB8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2::"])
    expect(networkOf(address)).toBe(home);
  expect(networkOf("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
  expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
  expect(networkOf("::1")).toBe("0:0:0:0::/64");
  expect(networkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
  expect(networkOf("203.0.113.9")).toBe("203.0.113.9");
});

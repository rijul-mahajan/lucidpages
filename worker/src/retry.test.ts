import { expect, test, vi } from "vitest";
import { withRetries } from "./retry";

/** Replays the given responses, recording how long each retry waited. */
async function run(responses: Response[], signal = new AbortController().signal) {
  const send = vi.fn(async () => responses[Math.min(send.mock.calls.length, responses.length) - 1]);
  const waits: number[] = [];
  const log = vi.fn();
  const response = await withRetries(send, signal, log, async (ms) => void waits.push(ms));
  return { response, calls: send.mock.calls.length, waits, log };
}
const status = (code: number, headers = {}) =>
  new Response(`body ${code}`, { status: code, headers });

test("an overloaded model gets one quick second try", async () => {
  const { response, calls, waits, log } = await run([status(503), status(200)]);
  expect(response.status).toBe(200);
  expect(calls).toBe(2);
  expect(waits[0]).toBeGreaterThanOrEqual(500);
  expect(waits[0]).toBeLessThanOrEqual(1000);
  expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ status: 200, attempt: 2 }));
});

test("a second failure goes back intact, for another model to take over", async () => {
  const { response, calls } = await run([1, 2, 3].map(() => status(503)));
  expect(calls).toBe(2);
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("body 503");
});

test.each([200, 400, 403, 404, 429, 500, 504])("%i is never retried", async (code) => {
  expect((await run([status(code)])).calls).toBe(1);
});

test("Retry-After is honoured when short, and reported when long", async () => {
  const short = await run([status(503, { "retry-after": "2" }), status(200)]);
  expect(short.waits).toEqual([2000]);
  const date = new Date(Date.now() + 60_000).toUTCString();
  for (const long of ["5", date])
    expect((await run([status(503, { "retry-after": long }), status(200)])).calls).toBe(1);
});

test("nothing more is sent once the caller has gone", async () => {
  const send = vi.fn(async () => status(503));
  const caller = new AbortController();
  const leave = async () => caller.abort();
  await expect(withRetries(send, caller.signal, () => {}, leave)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(1);
});

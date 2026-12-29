import { expect, test } from "vitest";
import { chooseVoice, speechChunks } from "./speech";

test("speech is split at sentences and loses nothing", () => {
  const text = "One sentence here. Another one! 三つ目です。Last without a stop";
  const chunks = speechChunks(text, 30);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.join("")).toBe(text);
  expect(speechChunks("  ")).toEqual([]);
});

test("the chosen English voice comes first, then its runners-up, then the browser's own", () => {
  const voice = (name: string, lang: string, localService: boolean) => ({
    ...{ name, lang, localService },
  });
  const david = voice("Microsoft David", "en-US", true);
  const female = voice("Google UK English Female", "en-GB", false);
  const male = voice("Google UK English Male", "en-GB", false);
  const french = voice("Google français", "fr-FR", false);
  const all = [david, french, male, female];
  expect(chooseVoice(all, "en-US", false)).toBe(female);
  expect(chooseVoice([david, male], "en", false)).toBe(male);
  expect(chooseVoice([david], "en", false)).toBe(david);
  expect(chooseVoice(all, "fr", false)).toBe(french);
  // People who keep text on their computer never get an online voice.
  expect(chooseVoice(all, "en", true)).toBe(david);
  expect(chooseVoice(all, "fr", true)).toBeUndefined();
});

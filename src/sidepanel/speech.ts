import { useCallback, useEffect, useRef, useState } from "react";
import { SAME_LANGUAGE, useSettings } from "../core/settings";
import { stripMarkdown } from "../core/text";
import { toast } from "../ui/toast";

type State = "idle" | "playing" | "paused";

const VOICE_LANGUAGES: Record<string, string> = {
  English: "en",
  Arabic: "ar",
  Bengali: "bn",
  "Chinese (Simplified)": "zh-CN",
  "Chinese (Traditional)": "zh-TW",
  Dutch: "nl",
  French: "fr",
  German: "de",
  Gujarati: "gu",
  Hindi: "hi",
  Indonesian: "id",
  Italian: "it",
  Japanese: "ja",
  Korean: "ko",
  Marathi: "mr",
  Polish: "pl",
  Portuguese: "pt",
  Russian: "ru",
  Spanish: "es",
  Tamil: "ta",
  Telugu: "te",
  Turkish: "tr",
  Ukrainian: "uk",
  Urdu: "ur",
  Vietnamese: "vi",
};

/** Chrome cuts off long utterances, so text is spoken a sentence or two at a time. */
export function speechChunks(markdown: string, limit = 200): string[] {
  const sentences = stripMarkdown(markdown).match(/[^.!?。！？\n]+[.!?。！？]*\s*/g) ?? [];
  return sentences.reduce<string[]>((chunks, sentence) => {
    const last = chunks.at(-1);
    if (last !== undefined && last.length + sentence.length <= limit)
      chunks[chunks.length - 1] = last + sentence;
    else if (sentence.trim()) chunks.push(sentence);
    return chunks;
  }, []);
}

/** Chosen by listening. Chrome brings these itself, and they work online. */
const ENGLISH_VOICES = ["Google UK English Female", "Google UK English Male", "Google US English"];
/** An online voice that hasn't started by now isn't going to. */
const START_MS = 6000;

type Voice = Pick<SpeechSynthesisVoice, "name" | "lang" | "localService">;

export function chooseVoice<V extends Voice>(voices: V[], language: string, onDevice: boolean) {
  const code = language.slice(0, 2).toLowerCase();
  const usable = voices.filter(
    (voice) => voice.lang.startsWith(code) && (voice.localService || !onDevice),
  );
  const preferred = ENGLISH_VOICES.map((name) => usable.find((voice) => voice.name === name));
  return preferred.find(Boolean) ?? usable[0];
}

/** Browsers can load voices late, and announce it when they have. */
async function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!speechSynthesis.getVoices().length)
    await new Promise((resolve) => {
      speechSynthesis.addEventListener("voiceschanged", resolve, { once: true });
      setTimeout(resolve, 1000);
    });
  return speechSynthesis.getVoices();
}

export function useSpeech(markdown: string, pageLanguage = "en") {
  const outputLanguage = useSettings((state) => state.settings.language);
  // Whoever keeps the text away from online models doesn't want an online voice to have it.
  const onDevice = useSettings(
    ({ settings: { engine, provider } }) =>
      engine === "device" || (engine === "key" && provider === "ollama"),
  );
  const language =
    outputLanguage === SAME_LANGUAGE ? pageLanguage : (VOICE_LANGUAGES[outputLanguage] ?? "en");
  const [state, setState] = useState<State>("idle");
  /** Identifies the current playback, so events from a stopped one are ignored. */
  const playback = useRef(0);

  const stop = useCallback(() => {
    playback.current++;
    speechSynthesis.cancel();
    // Cancelling leaves it paused, which would silence whatever is read next.
    speechSynthesis.resume();
    setState("idle");
  }, []);

  useEffect(() => stop, [markdown, stop]);

  const play = async () => {
    stop();
    const id = playback.current;
    setState("playing");
    const voices = await loadVoices();
    if (playback.current !== id) return;

    const queue = speechChunks(markdown);
    let voice = chooseVoice(voices, language, onDevice);
    const giveUp = (reason: string) => {
      stop();
      toast(reason);
    };
    // Left to itself, the browser might pick an online one.
    if (!voice && onDevice) return giveUp("This device has no voice for this language.");

    const next = () => {
      const text = queue[0];
      if (!text) return setState("idle");
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = language;
      if (voice) utterance.voice = voice;
      let over = false;
      /** Runs once per utterance, and not at all after a stop. */
      const settle = (then: () => void) => () => {
        clearTimeout(timer);
        if (over || playback.current !== id) return;
        over = true;
        then();
      };
      const failed = settle(() => {
        const backup = voice?.localService ? undefined : chooseVoice(voices, language, true);
        if (!backup) return giveUp("Couldn't read this aloud. Try again.");
        voice = backup;
        speechSynthesis.cancel();
        next();
      });
      const timer = setTimeout(() => {
        if (!voice?.localService && !speechSynthesis.paused) failed();
      }, START_MS);
      utterance.onstart = () => clearTimeout(timer);
      utterance.onend = settle(() => {
        queue.shift();
        next();
      });
      utterance.onerror = failed;
      speechSynthesis.speak(utterance);
    };
    next();
  };

  const toggle = () => {
    if (state === "idle") return void play();
    if (state === "playing") {
      speechSynthesis.pause();
      return setState("paused");
    }
    speechSynthesis.resume();
    setState("playing");
  };

  return { supported: "speechSynthesis" in window, state, toggle, stop };
}

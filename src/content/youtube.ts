import { fetchTranscript } from "youtube-transcript";
import type { Page } from "../core/page";

type RawPage = Omit<Page, "words" | "truncated">;

export async function readVideo(url: string, videoId: string): Promise<RawPage> {
  const text = (selector: string) =>
    document.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  const duration = text(".ytp-time-duration");
  const base = {
    type: "youtube" as const,
    url,
    site: "",
    title: text("h1.ytd-watch-metadata") || document.title.replace(/ - YouTube$/, ""),
    author: text("#owner ytd-channel-name a") || undefined,
    // The player shows 0:00 until the video has loaded.
    duration: /[1-9]/.test(duration) ? duration : undefined,
    language: document.documentElement.lang || undefined,
  };

  const segments = await fetchTranscript(videoId, { lang: "en" })
    .catch(() => fetchTranscript(videoId))
    .catch(() => []);
  if (segments.length) {
    // The library passes on whichever unit YouTube used. No caption stays up for 100 seconds.
    const unit = segments.some(({ duration }) => duration > 100) ? 1000 : 1;
    const times: [number, number][] = [];
    let content = "";
    for (const { text, offset } of segments) {
      times.push([content.length, Math.floor(offset / unit)]);
      content += `${text.replace(/\s+/g, " ").trim()} `;
    }
    return { ...base, content, times };
  }

  return {
    ...base,
    descriptionOnly: true,
    content:
      text("#description-inline-expander") ||
      document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ||
      "",
  };
}

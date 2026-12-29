import type { ReadReply } from "../core/actions";
import { countWords } from "../core/text";
import { readArticle } from "./article";

export async function readDocument(): Promise<ReadReply> {
  const url = location.href;
  if (document.contentType === "application/pdf") return { kind: "pdf", url };

  const videoId = videoIdFrom(url);
  if (videoId) {
    const { readVideo } = await import("./youtube");
    return { kind: "page", page: await readVideo(url, videoId) };
  }

  const page = readArticle(url);
  if (countWords(page.content) < 50) {
    const pdf = document.querySelector<HTMLEmbedElement | HTMLIFrameElement>(
      'embed[type="application/pdf"], iframe[src*=".pdf"]',
    );
    if (pdf?.src.startsWith("http")) return { kind: "pdf", url: pdf.src };
  }
  return { kind: "page", page };
}

function videoIdFrom(url: string): string | null {
  const { hostname, pathname, searchParams } = new URL(url);
  if (!/(^|\.)youtube\.com$/.test(hostname)) return null;
  if (pathname === "/watch") return searchParams.get("v");
  return pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1] ?? null;
}

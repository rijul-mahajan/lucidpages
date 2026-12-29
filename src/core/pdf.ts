// The regular build needs Chrome 145.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { AppError } from "./errors";
import type { Page } from "./page";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PAGES = 500;

export async function readPdf(
  url: string,
): Promise<Pick<Page, "type" | "title" | "content" | "author" | "language">> {
  const response = await fetch(url, { credentials: "include" }).catch((error: unknown) => {
    throw new AppError("unreachable-page", String(error));
  });
  if (!response.ok) throw new AppError("unreachable-page", `PDF ${response.status}`);

  const task = pdfjs.getDocument({
    data: new Uint8Array(await response.arrayBuffer()),
    cMapUrl: chrome.runtime.getURL("cmaps/"),
  });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      const text = items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
        .join("")
        .trim();
      if (text) pages.push(`[Page ${n}]\n${text}`);
    }
    const info = (await doc.getMetadata().catch(() => null))?.info as
      { Title?: string; Author?: string; Language?: string } | undefined;
    return {
      type: "pdf",
      title: info?.Title?.trim() || nameFromUrl(url),
      author: info?.Author || undefined,
      language: info?.Language || undefined,
      content: pages.join("\n\n"),
    };
  } catch (error) {
    // Damaged and password-protected files both end here.
    throw new AppError("unreachable-page", String(error));
  } finally {
    await task.destroy();
  }
}

function nameFromUrl(url: string): string {
  const last = new URL(url).pathname.split("/").pop() ?? "";
  try {
    return decodeURIComponent(last).replace(/\.pdf$/i, "") || "PDF document";
  } catch {
    return last || "PDF document";
  }
}

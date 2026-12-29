import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const SUMMARY = "Lenses beat mirrors because **they waste less light**.\n\n- One\n- Two";

/** The first quote is on every page, the second on none. */
const PROVEN = SUMMARY.replace(
  "light**.",
  "light**.\n\n@@ a lighthouse keeper trims the lamp",
).replace("- One", "- One\n  @@ The keeper sold the lamp to a museum");
export const LAST_WORDS = "The last lamp went dark in nineteen ninety-eight.";

export const QUESTIONS = ["Why rings of glass?", "How was the lamp lit?", "Who disputed the cost?"];

const paragraph = "A lighthouse keeper trims the lamp and watches the water until morning. ".repeat(
  8,
);
const ASKS = `<h2>Why did keepers live alone?</h2><h2>Was this page helpful to you?</h2><h3><a href="/x">What is another article about?</a></h3><aside><h3>Which offer suits you best?</h3></aside>`;
const article = (title: string) =>
  `<!doctype html><html lang="en"><title>${title}</title><body style="height:3000px"><nav>Home Shop</nav><div${title === "Cookies" ? ' aria-hidden="true"' : ""}><article><h1>${title}</h1>${`<p>${paragraph}</p>`.repeat(6)}${title === "Asks" ? ASKS : ""}${title === "Proof" ? `<p style="margin-top:1500px">${LAST_WORDS}</p>` : ""}</article></div></body></html>`;

/** Pages with a subject of their own, and one longer than small models can read. */
const TEXTS: Record<string, string> = {
  coffee:
    "Coffee beans need a slow roast. A dark roast tastes bitter, and the grinder matters too. ",
  espresso:
    "Coffee beans for espresso need a dark roast. The grinder decides how bitter it tastes. ",
  football: "The striker runs at goal. The goalkeeper saves the shot and starts another attack. ",
};
const sea = "<p>The sea was calm and the harbour slept through another quiet night.</p>".repeat(
  900,
);
const TEXT_PAGES: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(TEXTS).map(([name, text]) => [name, `<p>${text.repeat(4)}</p>`.repeat(4)]),
  ),
  long: `${sea}<p>The zebra was painted green.</p>${sea}<p>The very last words.</p>`,
};

const page = (name: string) =>
  TEXT_PAGES[name]
    ? `<!doctype html><html lang="en"><title>${name}</title><article><h1>${name}</h1>${TEXT_PAGES[name]}</article></html>`
    : article(name);

/** The smallest PDF with a real text layer. */
function pdf(japanese = false): string {
  const lines = Array.from(
    { length: 46 },
    (_, line) =>
      `(${line ? "Fresnel lenses bend light toward the sea." : "A lighthouse keeper trims the lamp."}) Tj T*`,
  );
  // "灯台のレンズは光を集める " in Shift JIS, which can't be read without a character map.
  const words = "<939491e4 82cc 838c 8393 8359 82cd 8cf5 82f0 8f57 82df 82e9 20>";
  const text = japanese
    ? `BT /F1 12 Tf 14 TL 72 720 Td ${`${words} Tj T* `.repeat(60)} ET`
    : `BT /F1 12 Tf 14 TL 72 720 Td ${lines.join(" ")} ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${text.length}>>stream\n${text}\nendstream`,
    japanese
      ? "<</Type/Font/Subtype/Type0/BaseFont/X/Encoding/90ms-RKSJ-H/DescendantFonts[6 0 R]>>"
      : "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    "<</Type/Font/Subtype/CIDFontType0/BaseFont/X/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/DW 1000/FontDescriptor 7 0 R>>",
    "<</Type/FontDescriptor/FontName/X/Flags 4/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const at = out.length;
    out += `${index + 1} 0 obj${object}endobj\n`;
    return at;
  });
  const start = out.length;
  const rows = offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  return `${out}xref\n0 8\n0000000000 65535 f \n${rows}trailer<</Size 8/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
}

export interface ChatRequest {
  model: string;
  messages: { role: string; content: string }[];
}

/** Serves pages to read, and stands in for Ollama. The model name picks its behaviour. */
export async function startServer() {
  const requests: ChatRequest[] = [];

  async function chat(request: IncomingMessage, response: ServerResponse) {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw) as ChatRequest;
    requests.push(body);
    if (body.model === "missing") return response.writeHead(404).end("model not found");
    const last = body.messages.at(-1)!.content;
    const summary = last.includes("<page>") || last.includes("<selection>");
    const wanted = body.messages[0].content.includes("%%%");
    const proof = body.messages[0].content.includes("@@");
    const text = !summary
      ? `Re: ${last}${body.messages[0].content.includes(LAST_WORDS) ? `\n@@ ${LAST_WORDS}` : ""}`
      : proof
        ? PROVEN
        : SUMMARY;
    const questions = summary && wanted ? `\n\n%%%\n${QUESTIONS.join("\n")}` : "";
    const long = body.model === "long" ? `\n\n${paragraph}`.repeat(12) : "";
    const slow = body.model === "slow";
    // Closes the connection early, without the event that says the reply is whole.
    const cut = body.model === "cut";
    for (const word of (cut ? text.slice(0, 20) : text + long + questions).split(/(?<= )/)) {
      response.write(`${JSON.stringify({ message: { content: word } })}\n`);
      if (slow) await new Promise((resolve) => setTimeout(resolve, 400));
    }
    response.end(cut ? "" : `${JSON.stringify({ message: { content: "" }, done: true })}\n`);
  }

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, "http://localhost");
    if (pathname === "/api/chat") return void chat(request, response);
    if (pathname.endsWith(".pdf"))
      return void response
        .writeHead(200, { "content-type": "application/pdf" })
        .end(pdf(pathname === "/japanese.pdf"));
    const html =
      pathname === "/short" ? "<title>Short</title><p>Too little.</p>" : page(pathname.slice(1));
    // As strict as pages get, since the extension has to work on those too.
    const headers = {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    };
    response.writeHead(200, headers).end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests, close: () => server.close() };
}

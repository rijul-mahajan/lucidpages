<picture>
  <source srcset="site/public/panel-dark.webp" media="(prefers-color-scheme: dark)">
  <img src="site/public/panel-light.webp" alt="An article with the LucidPages side panel next to it, showing a highlighted summary">
</picture>

# LucidPages

A Chrome side panel that tells you what a page says, shows you where it says so, and answers your
questions about it.

- **Articles, YouTube videos and PDFs**, or just the passage you select.
- **Points you can check.** Each comes with a quote that LucidPages looks up on the page itself. The
  passages are highlighted there, and one click takes you to them, or to the moment in a video or
  the page of a PDF. A quote that isn't on the page is marked as such.
- **Explains what you're stuck on.** Select a word or a passage and press **Explain**.
- **Questions with answers from the page.** It is told to say so when the page doesn't cover something.
- **Your choice of model:** free cloud models, your own Google, OpenAI or Anthropic key, Ollama, or
  Chrome's built-in model with nothing leaving your computer.
- **Written your way:** length, format, tone, 25 languages, or a prompt of your own.
- **Listen, copy, or save as Markdown.** History is searchable and stays on your device.
- **Remember what you read, if you want.** Turn on Memory to keep the text of pages you summarize, on
  your computer only. Search it, ask about it later, and see related pages you've read.
- **Connect pages.** Ask one question about several open tabs or pages you kept, or see only what a
  page adds to what you've already read. Quotes say which page they came from.

## Install

Version 2 isn't in the Chrome Web Store yet. It needs Chrome 140 or later on a computer.

1. Download [`lucidpages.zip`](https://rijul-mahajan.github.io/lucidpages/lucidpages.zip) and unzip
   it, or [build it](#development) and use the `dist` folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick the folder.

## Use

| To                           | Do this                                                              |
| ---------------------------- | -------------------------------------------------------------------- |
| Open the panel               | Click the toolbar icon or press <kbd>Alt</kbd>+<kbd>L</kbd>          |
| Summarize the page           | Press the tab at the edge of the page, or **Summarize** in the panel |
| Summarize a passage          | Select 20 words or more and press **Summarize**, or right-click      |
| Explain a word or passage    | Select it and press **Explain**, or right-click                      |
| See where a point comes from | Press the button after it                                            |
| Hide the highlights          | Press the highlighter under the summary                              |
| Ask a question               | Type in the box at the bottom of the panel                           |
| Write the summary again      | Press the circular arrow under it                                    |
| Change model or style        | Click the model name, or the settings icon                           |

<picture>
  <source srcset="docs/panel-dark.webp" media="(prefers-color-scheme: dark)">
  <img src="docs/panel-light.webp" alt="The panel ready, working, answering a question, and showing history">
</picture>

The article and answers in these screenshots are samples written for this page.

### Choosing a model

| Choice            | Setup                                                                                                   | Page text goes to       |
| ----------------- | ------------------------------------------------------------------------------------------------------- | ----------------------- |
| Free cloud models | None. 10 requests a day for each Flash-Lite model, shared by your network until you sign in with Google | The relay, then Google  |
| Your own key      | Paste a key in Settings, then press **Test connection**                                                 | That provider, directly |
| Ollama            | Start it with `OLLAMA_ORIGINS=chrome-extension://*` and enter a model name                              | Your server             |
| On this device    | A supported desktop. Chrome downloads the model on first use                                            | Nowhere                 |

The free models use Google's free tier. Google may use and review what is sent to them, and they
aren't available in the EEA, Switzerland or the UK.

More in the [Privacy Policy](PRIVACY.md) and [Terms of Service](TERMS.md). The website's versions
are built from these files.

![Model settings](docs/settings.webp)

## Development

Needs Node 22 or later.

```bash
npm ci
npm run build
```

Load `dist` as described above. For live reloading, run `npm run dev` and load `dist` once.

| Command              | What it does                                                      |
| -------------------- | ----------------------------------------------------------------- |
| `npm run check`      | Types, lint, formatting and unit tests                            |
| `npm run test:e2e`   | Drives the built extension and site in Chromium. Build both first |
| `npm run zip`        | Builds and packs `lucidpages.zip`, for the website                |
| `npm run zip:store`  | Builds and packs `lucidpages-store.zip`, for the Chrome Web Store |
| `node eval/run.mjs`  | Summarizes real pages, for judging prompts by hand. See the file  |
| `npm run dev:site`   | Serves the landing page                                           |
| `npm run build:site` | Builds the landing page into `dist-site`                          |

The end-to-end tests need a browser once: `npx playwright install chromium`.

### Configuration

Optional, read at build time. Copy `.env.example` to `.env`. Neither is a secret, and both end up
in the built files. People enter their own API keys in the extension's settings.

| Variable          | Purpose                                                     |
| ----------------- | ----------------------------------------------------------- |
| `VITE_WORKER_URL` | Address of the relay for the free models                    |
| `VITE_SITE_URL`   | Public address of the landing page, for its canonical links |

The relay has two secrets, `GOOGLE_AI_API_KEY` and `SIGNING_SECRET`. See [worker/README.md](worker/README.md).

### How it fits together

```
src/
  content/     Page button, selection pill, highlights, and text extraction (loaded when asked)
  background/  Menus, opening the panel, converting older data
  sidepanel/   The panel. session.ts holds one reading session per tab
  options/     Settings and activity
  welcome/     First-run page
  core/        No UI: models, prompts, streaming, storage, errors
  ui/          Design tokens and shared components
site/          Landing page, sharing src/ui styles
worker/        Relay for the free models, a Cloudflare Worker
e2e/           Playwright tests that use the real side panel
eval/          Fifty public pages for comparing prompts, and the script that runs them
```

1. A menu item or page button leaves a request in session storage and opens the panel.
2. The panel asks the content script for the page's text. PDFs are parsed in the panel.
3. `core/engine.ts` streams a reply from the chosen model, and `session.ts` shows and saves it.

Decisions worth knowing before you change things:

- The model writes a quote under each point, and `core/proofs.ts` looks it up in the page text. A
  found quote shows that the page says those words, not that they prove the point, so the interface
  says “Show on page” and never “verified”.
- API keys sit in `storage.local`, which is closed to content scripts. Anything the page-side code
  needs goes in `storage.sync` instead.
- Page text is untrusted. It is fenced off in prompts, and replies never load images, so a
  hostile page can't use one to send data out.
- `src/core/models.ts` and `worker/src/policy.ts` list the same free models. A test compares them.

## License

[MIT](LICENSE)

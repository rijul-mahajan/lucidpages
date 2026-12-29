# LucidPages

**Page summaries you can check, right beside the page in Chrome.**

[![CI](https://github.com/rijul-mahajan/lucidpages/actions/workflows/ci.yml/badge.svg)](https://github.com/rijul-mahajan/lucidpages/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Website](https://rijul-mahajan.github.io/lucidpages/) · [Install](#install) · [Usage](#usage) ·
[Models and privacy](#models-and-privacy) · [Development](#development) · [Contributing](#contributing)

<picture>
  <source srcset="site/public/panel-dark.webp" media="(prefers-color-scheme: dark)">
  <img src="site/public/panel-light.webp" alt="An article with the LucidPages side panel next to it, showing a highlighted summary">
</picture>

LucidPages is a Chrome side panel that summarizes articles, YouTube videos and PDFs, shows you the
quotes behind the summary, and answers your questions.

Most summaries ask you to trust them. LucidPages asks the model for the words behind each point,
looks them up on the page, and highlights them there, so you can check a point in one click. It's
free, needs no account, and lets you choose which model sees the page.

## Features

**Read**

- Summarize a page, a YouTube video with captions, a PDF, or just a passage you select.
- Choose the length, format and tone, in 25 languages, or write a prompt of your own.
- Select a word or passage and press **Explain** to find out what it means on that page.

**Check**

- Go from a point to the words behind it on the page, the moment in a video, or the page of a PDF.
- When a quote can't be found on the page, LucidPages tells you instead of showing it.

**Ask**

- Ask your own questions or start from a suggested one. The model is told to say so when the page
  doesn't cover something.
- Ask one question across up to five pages. Quotes say which page they came from.

**Keep**

- Listen to a summary, copy it, or save it as Markdown.
- Search your history, which stays on your computer.
- Turn on **Memory**, if you want, to keep the text of pages you summarize, see related ones, and
  find what a new page adds. It's off by default and stays on your computer.

## Install

You need Chrome 140 or later on a computer. Version 2 is waiting for review by the Chrome Web Store.
Until it's there, load it yourself:

1. Download [`lucidpages.zip`](https://rijul-mahajan.github.io/lucidpages/lucidpages.zip) and unzip
   it, or [build it](#development) and use the `dist` folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and pick the folder.

Then open any article and press <kbd>Alt</kbd>+<kbd>L</kbd>.

## Usage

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

## Models and privacy

Nothing is sent until you ask for a summary, an explanation or an answer. Then the text goes only to
the model you chose. There are no ads or analytics.

| Choice            | Setup                                                                                                   | Page text goes to       |
| ----------------- | ------------------------------------------------------------------------------------------------------- | ----------------------- |
| Free cloud models | None. 10 requests a day for each Flash-Lite model, shared by your network until you sign in with Google | The relay, then Google  |
| Your own key      | Paste a key in Settings, then press **Test connection**                                                 | That provider, directly |
| Ollama            | Start it with `OLLAMA_ORIGINS=chrome-extension://*` and enter a model name                              | Your server             |
| On this device    | A supported desktop. Chrome downloads the model on first use                                            | Nowhere                 |

The free models use Google's free tier. Google may use and review what is sent to them, and they
aren't available in the EEA, Switzerland or the UK.

Signing in is optional and only gives you a daily limit of your own. LucidPages doesn't get your name
or email. The details are in the [Privacy Policy](PRIVACY.md) and [Terms of Service](TERMS.md).

![Model settings](docs/settings.webp)

### Limits to know about

- AI makes mistakes. A quote shows that the page says those words, not that they prove the point.
- A video needs captions, and a PDF needs selectable text. Only a PDF's first 500 pages are read.
- Chrome doesn't let extensions run on some pages, such as its own settings and the Chrome Web Store.

## Development

Built with TypeScript, React and Vite, with a Cloudflare Worker as the relay. Needs Node 22 or later.

```bash
git clone https://github.com/rijul-mahajan/lucidpages.git
cd lucidpages
npm ci
npm run build
```

Load `dist` as described in [Install](#install). For live reloading, run `npm run dev` and load
`dist` once. You don't need a key or a server: the build uses the hosted relay.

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

## How it works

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

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/rijul-mahajan/lucidpages/issues).
For a page that summarizes badly, include its address, the model, and what went wrong. Never include
an API key.

Before you open a pull request:

1. Run `npm run check`.
2. If you changed the extension or the site, build both and run `npm run test:e2e`.
3. If you changed the relay, run `npm ci` and `npm run typecheck` in `worker`.
4. If you changed what is stored or sent, update [PRIVACY.md](PRIVACY.md) as well.

## License

[MIT](LICENSE)

# Chrome Web Store listing

Everything to enter in the developer dashboard for version 2. Update it together with `PRIVACY.md`.

## Listing

**Name and summary** come from the package: "LucidPages" and "Summarize and question any article,
video or PDF, right beside the page."

**Category:** Tools. **Language:** English.

**Description**

```text
LucidPages opens beside whatever you're reading and tells you what it says.

READ
• Summarize articles, documentation, discussions, YouTube videos with captions, and PDFs.
• Choose the length and the shape: overview, points, headline or teaser.
• Select a word or passage to have it explained where you found it.
• Listen to a summary with your computer's own voices.

CHECK
• Points come with the words from the page behind them. Press one to see it marked in the page.
• A quote that isn't on the page is never shown.

ASK
• Ask about the page in your own words, or start from a suggested question.
• Ask one question across up to five pages.

REMEMBER, IF YOU WANT
• Turn on Memory to search the pages you've summarized, see related ones, and find what a new page adds.
• Memory is off until you turn it on, and stays on your computer.

CHOOSE WHERE IT RUNS
• Free cloud models: no key, and 10 requests a day for each of two models. Your network shares them until you sign in with Google, which is optional. The text you ask about goes to Google through our relay, and Google may use it to improve its products. You're asked before anything is sent.
• Your own Google, OpenAI or Anthropic key, or an Ollama server.
• Chrome's built-in model, on computers that support it. Nothing leaves your device.

No account needed. No ads or tracking. Free and open source.

AI makes mistakes. Check anything that matters against the page.
```

**Images,** in `docs/store/`: screenshots `1.png` to `5.png` (1280×800) and the small promo tile
`promo-440x280.png`. The icon comes from the package.

**Website and support:** <https://rijul-mahajan.github.io/lucidpages/> and
<https://github.com/rijul-mahajan/lucidpages/issues>

## Privacy practices

**Privacy policy:** <https://rijul-mahajan.github.io/lucidpages/privacy.html>

**Remote code:** No. Everything that runs is in the package.

Data that never leaves the computer
[has to be disclosed too](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).

**Single purpose:** Helps people understand, and find again, what they read: it summarizes the page
they are on, answers questions about it and, if they turn it on, remembers pages they summarized.

| Permission         | Justification                                                                  |
| ------------------ | ------------------------------------------------------------------------------ |
| `storage`          | Keeps settings, API keys and history on the computer                           |
| `unlimitedStorage` | Keeps the text of remembered pages, when the user turns Memory on              |
| `sidePanel`        | Shows summaries and answers beside the page                                    |
| `contextMenus`     | Adds menu items for the page and for selected text                             |
| `identity`         | Opens Google's sign-in window when the user presses “Continue with Google”     |
| `scripting`        | Reads a page that was already open when the extension was installed            |
| All websites       | People summarize pages on any site. Text is only read for one when they ask to |

**Data to declare**

| Data                    | Why                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Website content         | Sent to the chosen model on request, for the page being read and any others the user picks. Kept on the computer if Memory is on |
| Web browsing history    | Address, title and time of pages summarized or asked about, on the computer only                                                 |
| Authentication          | API keys the user enters, on the computer and sent only to their provider                                                        |
| Personally identifiable | If the user signs in: a scrambled Google account number, for daily limits only. No name or email                                 |
| Location                | The relay uses the IP address for limits and the country, for free models only                                                   |

**In the product:** Memory is off by default. The panel and Settings say what is kept, where, and
that it isn't encrypted, before the user turns it on.

**Certify** all three statements: data is not sold, not used for anything but the single purpose, and
not used for credit decisions.

## Notes for the reviewer

```text
No account is needed. Signing in with Google is optional, and only gives someone a daily limit of their own. On the welcome page choose "Free cloud models", open any article and press the LucidPages button at the right edge of the page, then Summarize.

Access to all sites is needed because people choose which page to summarize. The button is shown on each page, but a page's text is read only when the person asks about it.
```

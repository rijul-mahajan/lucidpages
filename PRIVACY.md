# Privacy Policy

Last updated: December 29, 2026

LucidPages needs no account and has no analytics, ads or tracking. Page text is only used to write the
summaries and answers you ask for, and we never sell it.

## When a page is read

The text is read and sent only when you ask for a summary, an explanation or an answer. An
explanation sends just the words you selected, the text right around them and the page's title. A
question can also be about other pages, if you choose them with “Ask across pages” or press “What's
new here?”. Their text is then read and sent with it. The panel names those pages and says where
their text goes before you ask. Before that, the extension adds its button to the page. While the
panel is open, it also looks through the page's headings for questions to suggest. That happens in
your browser, and the headings aren't stored or sent anywhere unless you click one.

After a summary, LucidPages highlights the passages it quotes. It finds them in your browser and
sends nothing. The page's own scripts can detect the highlights, as they can the button. Turn the
highlights off with the highlighter under the summary.

## Where the text goes

| Your choice       | Who receives the page text and your questions                              |
| ----------------- | -------------------------------------------------------------------------- |
| Free cloud models | The LucidPages relay, which passes them to the Google Gemini API           |
| Your own key      | Google, OpenAI or Anthropic, directly from your browser, under their terms |
| Ollama            | The server address you entered                                             |
| On this device    | Nobody. Chrome downloads the model, then runs it on your computer          |

Two features use other services:

- **YouTube:** LucidPages asks YouTube for the video's transcript.
- **Listen:** Your browser reads summaries aloud. In Chrome, English uses a Google voice that works
  online, so the text is sent to Google. Voices for other languages may be online too, and send the
  text to their provider. If you use Ollama or the on-device model, only voices on your computer are
  used.

## Free cloud models

These use the free tier of the Google Gemini API. Under [Google's
terms](https://ai.google.dev/gemini-api/terms) for it:

- Google may use the page text, your questions and the replies to improve its products and
  machine learning.
- Human reviewers at Google may read them. Google says it first separates them from our account
  and key.

**Don't use the free models on pages with sensitive, confidential or personal information.** For
those, use the on-device model or your own key.

LucidPages asks for your agreement before it first sends anything to a free model. To stop, choose
another model in Settings.

Google doesn't allow its free tier to be offered in the European Economic Area, Switzerland or the
United Kingdom, so the relay turns away requests from there. Every other choice still works.

## Signing in with Google

Without signing in, everyone on your network shares a daily limit on the free models. If you choose
“Continue with Google”, you get your own. Nothing else needs it.

Google then tells the relay your account's number, and that you signed in. We don't ask for your name,
email or picture. The relay scrambles the number with a secret and doesn't keep the original. The
extension stores the scrambled number in a signed pass, which it sends with each free request for 90
days. Sign out in Settings to delete the pass. You can also remove LucidPages from [your Google
Account](https://myaccount.google.com/connections).

## What the relay keeps

The relay runs on Cloudflare. It stores daily request counts, and deletes them two days after the last request. They are
kept by IP address (for IPv6, the first half of it), or by scrambled account number for people who
signed in. It
uses your IP address to tell which country a request comes from, and doesn't store the answer. Its
logs show the model, result and timing of requests to Google. It doesn't store or log page text,
questions or replies.

## What we do with your data

Our use of information received from Chrome, web pages and you complies with the [Chrome Web Store
User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq),
including the Limited Use requirements. We use it only to do what you ask LucidPages to do. We don't
sell it, use it for ads or to judge anyone's credit, or read it. We pass it only to the services
named above, for the features you use.

## What stays in your browser

- Settings, API keys, the pass from signing in, history (the latest 100 items, with the passages they quote or explain) and
  time-saved totals are in the extension's own storage.
- **Memory** is off until you turn it on. While it's on, the full text of pages you summarize or ask
  about is kept there too, with no limit on how many. It is used to search your history, to find
  related pages you've read and to answer questions about a page that is no longer open. Searching
  and finding related pages happen in your browser. A kept text is sent to your chosen model only
  when you ask about that page, or put it beside another as described above.
- Nothing is kept from pages in Incognito windows.
- Web pages and LucidPages' own content script can't read any of this. It isn't encrypted, so
  anyone with access to your browser profile could.
- The position and visibility of the on-page button sync with your Chrome profile.

Clear history, including kept page text, from the History view. Export or delete the text alone in
Settings, under Memory, and clear keys in Settings too. Turning memory off keeps what is already
saved. Removing the extension deletes everything it stored in the browser.

## Permissions

| Permission                  | Why                                                            |
| --------------------------- | -------------------------------------------------------------- |
| Access to all sites         | Show the page button, and read the page or PDF you ask about   |
| `scripting`                 | Read tabs that were already open when LucidPages was installed |
| `sidePanel`, `contextMenus` | Open the panel, and add the right-click items                  |
| `identity`                  | Open Google's sign-in window, if you choose to sign in         |
| `storage`                   | Keep the data listed above                                     |
| `unlimitedStorage`          | Keep Chrome from clearing it when the disk fills up            |

## This website

The LucidPages website sets no cookies and has no analytics. It is hosted on GitHub Pages, and
GitHub may log visitors' IP addresses.

## Changes and questions

If this policy changes, the new version appears here with a new date. Ask questions by [opening an
issue](https://github.com/rijul-mahajan/lucidpages/issues). Issues are public, so leave out anything
private.

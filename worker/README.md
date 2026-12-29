# LucidPages relay

A Cloudflare Worker that lets people use the free models without an API key. It holds the Google
AI key, checks each request against a fixed list of models, and enforces daily limits.

| Limit per model and day            | Where                | Default |
| ---------------------------------- | -------------------- | ------- |
| One signed-in person, or a network | `LIMITS[].each`      | 10      |
| Everyone who isn't signed in       | `LIMITS[].anonymous` | 240     |
| Everyone                           | `LIMITS[].total`     | 480     |

These live in [`src/policy.ts`](src/policy.ts). The totals should sit just under your Google AI
project's own quota, and days start at midnight Pacific time, as Google's do. A test fails if the
models or personal limits differ from the extension's.

Nothing in the extension decides who is counted, so reinstalling it or clearing its data doesn't start
a new limit. Without signing in, everyone on a network shares one. IPv6 addresses count by /64, the
block a single connection gets. Someone can still move to another network, so people who haven't
signed in can only use half of each model between them. `npx wrangler tail` shows which limit was
reached, without saying whose.

Counts are kept in a Durable Object, so there is no separate database.

## Signing in

Someone who signs in with Google gets a limit of their own. The extension sends Google's ID token to
`/session`, which checks it and answers with a pass: the account number, scrambled with
`SIGNING_SECRET`, and an expiry date 90 days on, both signed. The relay stores no accounts. A new
`SIGNING_SECRET` signs everyone out and starts their limits again.

Signing in is offered once the relay has a client id and a secret:

1. In [Google Cloud](https://console.cloud.google.com/auth/clients), create an OAuth client of type
   **Web application**. Under **Authorized redirect URIs**, add
   `https://<extension id>.chromiumapp.org/`, with one line for each extension id you use.
2. Publish the app under **Audience**, so that anyone can sign in. It only asks for `openid`.
3. Put the client id in [`wrangler.toml`](wrangler.toml) as `GOOGLE_CLIENT_ID`.
4. Create the secret, then deploy:

```bash
node -e "console.log(crypto.randomUUID() + crypto.randomUUID())" | npx wrangler secret put SIGNING_SECRET
```

## Where it works

Google's terms don't allow its free tier to be offered in the EEA, Switzerland or the UK, so requests
from there get a 451. If you use a paid Google project instead, remove `isServed` from
[`src/index.ts`](src/index.ts) and update `PRIVACY.md` and `TERMS.md`.

## When Google is overloaded

Google answers 503 when a model is short of capacity. The relay tries once more after up to a
second, or as long as `Retry-After` asks if that is 2 seconds or less. If it still fails, Google's
own error is passed on unchanged and the extension tries another model. The retry counts once
against the daily limits here, but twice against Google's.

A request that fails with a 429 or 5xx is given back to the person or network, up to 10 a day per
model. It still counts towards the shared totals, or someone could make requests fail on purpose to
use them up.

`npx wrangler tail` shows a line for every attempt, with its status and time. The `Ok` that tail
prints next to a request only means the Worker didn't crash, not that Google succeeded.

## Deploy

```bash
npm ci
npx wrangler login
npx wrangler secret put GOOGLE_AI_API_KEY
npm run deploy
```

If you deploy to a different address than the default, set `VITE_WORKER_URL` before building the
extension.

If you are replacing the earlier relay, its `UPSTASH_*` secrets are no longer used and can be deleted.

## Run locally

Copy `.dev.vars.example` to `.dev.vars` (ignored by git), fill it in, then run `npm run dev`.

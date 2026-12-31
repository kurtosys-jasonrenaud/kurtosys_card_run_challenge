# Card Run

A four-week office running challenge. Each weekday morning a playing card is drawn in the office and entered on the site, and the card sets the next run for everyone. People join by signing in with Strava, add each day's run from Strava (or type it in), and a public leaderboard (anyone with the link can see it, no sign-in needed) ranks everyone by targets completed.

- Site: https://kurtosys-jasonrenaud.github.io/kurtosys_card_run_challenge/
- API: https://card-run-api.kurtosys-roll-run.workers.dev

## How it fits together

| Folder | What it is |
| --- | --- |
| `shared/` | The rules: deck, targets, dates, draw checks and scoring. Used by both the site and the API. |
| `worker/` | A Cloudflare Worker: the API, sessions, Strava sign-in, and storage in Cloudflare KV. |
| `web/` | The site: Vite, React and TypeScript, published to GitHub Pages. |

Nothing is stored anywhere except the KV namespace `card-run`. There are no passwords or invite codes, Strava tokens are encrypted, and Strava activity lists are cached for 10 minutes at most.

## Run it locally

Needs Node 24 (`nvm use`).

```sh
npm install
cp worker/.env.example worker/.env   # fill in SESSION_SIGNING_KEY (32+ characters), ALLOWED_ORIGINS=http://localhost:5173
                                     # and SITE_URL; Strava sign-in needs the Strava values too
npx wrangler dev --cwd worker        # API on http://localhost:8787
npm run dev -w @card-run/web         # site on http://localhost:5173
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`. Tests use invented Strava data only; never paste real Strava responses into tests or tools.

## Deployment

`.github/workflows/deploy.yml` runs lint, type checks and tests on every pull request and push. A push to `main` then:

- builds the site and publishes it to GitHub Pages, and
- deploys the Worker, once the Cloudflare settings below exist (the job is skipped until then).

### One-off setup

GitHub (repository settings):

1. Pages: source is "GitHub Actions".
2. Variable `VITE_API_URL` = `https://card-run-api.kurtosys-roll-run.workers.dev`.
3. Variable `CLOUDFLARE_ACCOUNT_ID` = the Cloudflare account ID.
4. Secret `CLOUDFLARE_API_TOKEN` = a Cloudflare API token made from the "Edit Cloudflare Workers" template, limited to this account.

Worker secrets (run in `worker/`, each command asks for the value):

| Secret | What it is |
| --- | --- |
| `SESSION_SIGNING_KEY` | Random, 32+ characters. Already set. Changing it signs everyone out. |
| `TOKEN_ENC_KEY` | 32 random bytes, base64. Already set. Changing it disconnects everyone from Strava. |
| `ADMIN_IDS` | Comma-separated person IDs allowed to enter cards (see below). |
| `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET` | From the Strava API application. |
| `STRAVA_WEBHOOK_VERIFY_TOKEN` | Random. Set with the webhook command below. |

To generate a random value without seeing it: `openssl rand -base64 48 | tr -d '\n' | npx wrangler secret put NAME`.

### Make yourself an organiser

Sign in with Strava on the site, choose your name, open the **You** section and copy your ID, then:

```sh
npx wrangler secret put ADMIN_IDS    # paste the ID; separate several with commas
```

Reload the site and the **Enter the office card** section appears.

### Strava

1. In the Strava API application settings, set **Authorization Callback Domain** to `card-run-api.kurtosys-roll-run.workers.dev`.
2. Set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` as Worker secrets.
3. Check the application's athlete capacity on the same Strava settings page. Everyone joins through Strava, so it must cover everyone taking part; when it is full, new people see "Strava has reached the number of people this app can connect".
4. Download Strava's official "Connect with Strava" button (orange, SVG) from Strava's brand guidelines and save it as `web/public/strava/connect-with-strava.svg`. Until it exists, the site shows a plain orange text button instead.
5. Create the webhook subscription, so deauthorising on Strava and deleting an activity are handled. Strava does not sign webhook events, so the callback URL carries the verify token as a key:

```sh
cd worker
KEY=$(openssl rand -hex 24)
printf %s "$KEY" | npx wrangler secret put STRAVA_WEBHOOK_VERIFY_TOKEN
curl -X POST https://www.strava.com/api/v3/push_subscriptions \
  -F client_id=YOUR_CLIENT_ID -F client_secret=YOUR_CLIENT_SECRET \
  -F "callback_url=https://card-run-api.kurtosys-roll-run.workers.dev/api/strava/webhook?key=$KEY" \
  -F "verify_token=$KEY"
unset KEY
```

The site asks Strava for `activity:read` only, and shows Strava runs to the person who owns them. When someone adds a run, only its date and distance count on the leaderboard. Using Strava data on a shared leaderboard was reviewed against Strava's API Agreement and accepted by the organiser.

## Changing the dates

Edit `shared/src/config.ts` (`startDate` must be a Monday, `weeks`, `timeZone`) and push to `main`.

## After the challenge: delete the data

```sh
cd worker
npx wrangler kv namespace delete --binding KV    # every person, run and card
npx wrangler delete                              # the API itself
```

Also delete the Strava webhook subscription (`GET` then `DELETE https://www.strava.com/api/v3/push_subscriptions/<id>` with the client ID and secret).

To run it again instead, create a new namespace (`npx wrangler kv namespace create card-run`), put its ID in `worker/wrangler.toml`, change the dates, and push.

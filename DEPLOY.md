# Deployment

The app is a static Vite SPA. Testers bring their own AI provider key, so hosting the app needs no backend, no shared key and no usage limits. The optional cloud layer (Google sign-in, sync, share links) is a separate API; see [docs/CLOUD-ARCHITECTURE.md](docs/CLOUD-ARCHITECTURE.md). An access gate is optional.

## Branches

| Branch | Purpose | Deployed |
|---|---|---|
| `main` | Development. Every push and pull request runs CI (build + lint). | No |
| `release` | The stable version testers use. | Yes, Cloudflare Pages production |

Day-to-day work lands on `main` (through feature branches). Testers only see a change after it is promoted to `release`:

```bash
# On main, with build, lint, unit tests and E2E green:
git checkout release
git merge --ff-only main
git push origin release   # Cloudflare builds and deploys this commit
git checkout main
```

`--ff-only` keeps `release` an exact earlier state of `main`; never commit on `release` directly. To roll back, use **Deployments → Rollback** in the Cloudflare dashboard (instant), then fix forward on `main`.

## Cloudflare Pages (Git integration)

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, and pick this repository.
2. Build settings:
   - Production branch: `release`
   - Framework preset: `None`
   - Build command: `bun install --frozen-lockfile && bun run build` (the repo has only `bun.lock`; npm would resolve different versions)
   - Build output directory: `dist`
   - Environment variables (Production): `NODE_VERSION` = `22.20.0` (same as CI), and optionally `VITE_FEEDBACK_URL` = the feedback form link (for example a Google Form). Without it the **Send feedback** button is hidden.
3. **Settings → Builds & deployments → Branch control**: set preview deployments to **None**, so pushes to `main` and feature branches do not publish preview URLs.
4. Save and deploy. The site is served at `https://<project>.pages.dev`.

`VITE_*` variables are read at build time: after changing one, retry the latest deployment so the build picks it up.

### Storage (IndexedDB)

- Workspaces live in IndexedDB since release N. The previous `localStorage` copy is kept, never written, for one release.
- Opt-out: Pages > Settings > Environment variables > `VITE_STORAGE_IDB` = `0`, then retry the latest deployment. This builds the `localStorage` starter.
- Instant rollback: Pages dashboard, redeploy v0.20.0.
- After either, users see the stale copy. Edits made in release N are merged back when N is deployed again (deletions come back, rename-only changes are lost).
- After release N+1, roll back only to N or later: the copy is deleted.

### Routes (cloud on)

With the cloud layer on, the app has the paths `/` (landing), `/app` (Home) and `/d/<id>` (workspace), besides `/s/<token>`. Pages must answer all of them with `index.html`; it does so for any unknown path by default, so add no `_redirects` rule that breaks this.

### Cloud layer (sign-in, sync, share links)

Optional. The app shows no cloud UI until all four build variables below are set (`src/lib/cloud/config.ts`). Design and decisions: [docs/CLOUD-ARCHITECTURE.md](docs/CLOUD-ARCHITECTURE.md). Order: database, API, Firebase, then the Pages variables.

**1. Database (Postgres, planned on Neon).** Create a project and copy its connection string; it becomes `DATABASE_URL`. The API creates its tables itself: it runs the embedded migrations (`api/db/migrations`) every time it starts.

**2. API (Go, container, planned on Cloud Run).** The image is built from `api/Dockerfile` and listens on `PORT` (default 8080; Cloud Run sets it). Environment:

| Variable | Value |
|---|---|
| `DATABASE_URL` | required: the Postgres connection string |
| `AUTH_ISSUER` | required: `https://securetoken.google.com/<firebase-project-id>` |
| `AUTH_AUDIENCE` | required: `<firebase-project-id>` |
| `AUTH_JWKS_URL` | optional: defaults to the Firebase ID-token keys |
| `CORS_ORIGIN` | the app origin, e.g. `https://bpmn-ai-studio.pages.dev`; empty disables CORS, so the browser cannot call the API |
| `DEEPSEEK_API_KEY` | optional, a secret (Secret Manager): the app's own DeepSeek key for Studio AI. Without it `/v1/ai/*` answers `503 ai_unavailable` and users bring their own key |
| `AI_USER_DAILY_BUDGET_USD` | optional, default 0.50 (unmeasured proposal): per-account cost ceiling for the Asia/Jakarta day; at it the account gets `429 quota_exceeded`. The per-user in-flight cap (3) is kept per replica, so with `--max-instances 2` the effective cap is up to 6 |
| `AI_MONTHLY_BUDGET_USD` | optional, default 30: the global kill switch; at this month's cost Studio answers `503 budget_exhausted` |
| `AI_ENABLED` | optional, default on; `false` switches Studio off at once |
| `TRUSTED_PROXY_HOPS` | number of proxies in front of the API (Cloud Run: at least 1). With 0 every caller counts as the proxy's address and shares one rate limit on `/v1/shares/...`. Check on the deployed service which `X-Forwarded-For` entry is the real client before settling on a number |

Studio AI (the app's own key, 20 messages per account per day, Asia/Jakarta) is on when `DEEPSEEK_API_KEY` is set; see docs/CLOUD-ARCHITECTURE.md section 9. Prompts and diagram content pass through this API on their way to DeepSeek, so the privacy copy says so. Keep `DATABASE_URL` and `DEEPSEEK_API_KEY` in a secret store, never in the image or the repo. After deploy, `GET <api-url>/v1/healthz` must answer 200. An example, not yet run for this project: `gcloud run deploy <service> --source api --region <region> --allow-unauthenticated` (the API checks the token itself, so the service must accept unauthenticated calls) plus the variables above.

**3. Firebase Authentication.** In the Firebase project enable the **Google** sign-in provider, and add the Pages domain (and any custom domain) under **Authentication → Settings → Authorized domains**. Sign-in uses a popup, so `public/_headers` allows `https://apis.google.com` as a script source and the Firebase auth domain as a frame (`frame-src`). That domain is written there as `bpmn-ai-studio-7c269.firebaseapp.com`: if the project uses another auth domain, change `frame-src` to match, or sign-in is blocked by the CSP.

**4. Pages variables (Production, build time).**

| Variable | Value |
|---|---|
| `VITE_API_URL` | the API's public URL, without a trailing slash |
| `VITE_FIREBASE_API_KEY` | the Firebase web API key (public by design; it identifies the project, it is not a secret) |
| `VITE_FIREBASE_AUTH_DOMAIN` | `<project>.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `<firebase-project-id>` |

Retry the latest deployment after setting them. Smoke test on the live URL in a private window: the landing shows, **Sign in** (Google popup) signs in, an edit shows **Synced**, and a second browser signed in as the same user lists the diagram in Home. The `connect-src 'self' https:` rule already lets the browser reach the API.

Not decided or verified yet: the region, the free-tier limits of Cloud Run and Neon, and who owns the Google billing account that Cloud Run needs (docs/CLOUD-ARCHITECTURE.md, section 8).

### Link previews

`index.html` carries Open Graph and Twitter card tags, so a shared link shows a title, description and `public/og-image.jpg` (1200×630, under 300 KB for WhatsApp) in WhatsApp, Telegram, Slack and X. The tags use the absolute URL `https://bpmn-ai-studio.pages.dev/`; change `og:url`, `og:image` and `twitter:image` if the project gets another name or a custom domain. Messengers cache previews: to refresh one, use Telegram's @WebpageBot or append a query such as `?v=2` to the link.

### Manual deploy (CLI alternative)

```bash
bun install
bun run build
bunx wrangler login
bunx wrangler pages project create bpmn-ai-studio --production-branch release
bunx wrangler pages deploy dist --project-name bpmn-ai-studio --branch release
```

`wrangler.toml` sets `pages_build_output_dir = "dist"`. `public/_headers` adds CSP, no-referrer, nosniff and a restrictive permissions policy to the deployed site.

### CSP tradeoff

`connect-src 'self' https:` is deliberately broad. Custom Router may point at any OpenAI-compatible host, including a self-hosted proxy, and a static header cannot vary by the user's router URL. An allowlist of the four built-in providers would silently break that feature. The rest of the policy stays narrow (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`). Revisit if Custom Router is removed or the router URL becomes a fixed deployment setting.

### Optional: gate access

Without Access the URL is public: anyone with the link can open the app, but each visitor pays only for their own key. To restrict it to invited emails:


1. Open Cloudflare dashboard → **Zero Trust** → **Access** → **Applications**.
2. Add a **self-hosted** application for `<project>.pages.dev`.
3. Add an **Allow** policy with the email addresses of the beta testers.
4. Choose **One-time PIN** as the login method.
5. If preview deployments are enabled, protect the preview wildcard as well, or disable preview URLs for the beta.
6. Send the URL to the testers; they sign in with the allowed email.

Access is configured in the dashboard, not by `wrangler`. Do not claim the URL is private until the Access policy is active and tested in a private window.

## Testers bring their own key

On a build without the cloud layer there is no shared API key and no AI proxy. Each tester opens Settings and enters their own provider key. The key is stored in that browser's `localStorage`; prompts and diagram contents go directly to the selected AI provider. Use a limited-spend key for the beta.

DeepSeek is the live-tested path. The model list is fetched from the provider where possible; if fetching fails, the app falls back to built-in presets.

## Release check

```bash
bun run build
bun run test
bun run e2e   # full gate: production build, every viewport, 4 workers
```

During fix rounds use `bun run e2e:quick` (skips the non-1280 viewport matrix) and `bunx playwright test --last-failed`. CI checks only build and lint, so run this release check locally, or through the manual **Full tests** workflow in GitHub Actions, before promoting `release`.

Then smoke-test the deployed URL in a private window:

1. If Access is enabled, sign in with an allowed email.
2. Enter a key and generate a two-pool diagram.
3. Move a shape, reload, and confirm the position survives.
4. Ask a read-only question and confirm the graph is unchanged.
5. Apply one edit, then use **Undo AI change** and redo it.
6. Import a `.bpmn` file, export `.bpmn`, `.svg` and `.png`.
7. If `VITE_FEEDBACK_URL` is set, open **Send feedback** and confirm the form opens.
8. Open the browser console and confirm there are no CSP violations.
9. Settings > Diagnostics shows "Storage: IndexedDB, N keys ..." (not the localStorage fallback).
10. Reload with the tab left open 3 s after an edit: the edit survives.

Steps 2 to 6 and 8 are automated by `e2e/live/playwright.live.config.ts` (needs `LIVE_E2E_KEY`, a DeepSeek key, read from the environment only). `e2e/live/playwright.keyless.config.ts` needs no key and covers a throttled reload, the CSP console check and one video render. Run either against another site with `LIVE_URL`.

## Releasing a version

Each promotion of `release` is a version, recorded in [CHANGELOG.md](CHANGELOG.md), a git tag and a GitHub Release. The eager-chunk check (the default build must print `store eager: false`, a `VITE_STORAGE_IDB=0` build `true`) runs with the release check.

1. On `main`, move the changes since the last version into a new `## [x.y.z] — YYYY-MM-DD` section of `CHANGELOG.md`, written for testers (what they will notice), and add its compare link at the bottom.
2. Set the same version in `package.json`, then commit: `chore(release): vX.Y.Z`.
3. Run the release check above, push `main`, then promote and tag:

```bash
git checkout release && git merge --ff-only main && git push origin release && git checkout main
git tag -a vX.Y.Z -m "vX.Y.Z" release && git push origin vX.Y.Z
gh release create vX.Y.Z --title "vX.Y.Z" --notes-file <(awk '/^## \[X.Y.Z\]/{f=1;next} /^## \[|^\[[0-9]/{f=0} f' CHANGELOG.md)
```

The repository is private, so GitHub Releases are visible to the team only.

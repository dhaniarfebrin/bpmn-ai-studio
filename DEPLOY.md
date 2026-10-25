# Private beta deployment

The app is a static Vite SPA. A private beta needs two things: a static host and an access gate. Repository privacy is not deployment privacy.

## Cloudflare Pages + Access

Cloudflare Pages serves the build, and Cloudflare Access puts email one-time-PIN authentication in front of it. The free Zero Trust plan covers a small beta group.

### Deploy

```bash
bun install
bun run build
bunx wrangler login
bunx wrangler pages project create bpmn-ai-studio --production-branch main
bunx wrangler pages deploy dist --project-name bpmn-ai-studio
```

`wrangler.toml` sets `pages_build_output_dir = "dist"`. `public/_headers` adds CSP, no-referrer, nosniff and a restrictive permissions policy to the deployed site.

### CSP tradeoff

`connect-src 'self' https:` is deliberately broad. Custom Router may point at any OpenAI-compatible host, including a self-hosted proxy, and a static header cannot vary by the user's router URL. An allowlist of the four built-in providers would silently break that feature. The rest of the policy stays narrow (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`). Revisit if Custom Router is removed or the router URL becomes a fixed deployment setting.

### Gate access

1. Open Cloudflare dashboard → **Zero Trust** → **Access** → **Applications**.
2. Add a **self-hosted** application for `<project>.pages.dev`.
3. Add an **Allow** policy with the email addresses of the beta testers.
4. Choose **One-time PIN** as the login method.
5. If preview deployments are enabled, protect the preview wildcard as well, or disable preview URLs for the beta.
6. Send the URL to the testers; they sign in with the allowed email.

Access is configured in the dashboard, not by `wrangler`. Do not claim the URL is private until the Access policy is active and tested in a private window.

## Testers bring their own key

There is no shared API key and no backend proxy. Each tester opens Settings and enters their own provider key. The key is stored in that browser's `localStorage`; prompts and diagram contents go directly to the selected AI provider. Use a limited-spend key for the beta.

DeepSeek is the live-tested path. The model list is fetched from the provider where possible; if fetching fails, the app falls back to built-in presets.

## Release check

```bash
bun run build
bun run test
bun run e2e
```

Then smoke-test the deployed URL:

1. Sign in through Access in a private window.
2. Enter a key and generate a two-pool diagram.
3. Move a shape, reload, and confirm the position survives.
4. Ask a read-only question and confirm the graph is unchanged.
5. Apply one structural edit, then use **Restore previous diagram**.
6. Import a `.bpmn` file, export both `.bpmn` and `.svg`.
7. Open the browser console and confirm there are no CSP violations.

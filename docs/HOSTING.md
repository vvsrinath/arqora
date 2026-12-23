# Hosting ARQORA free — Cloudflare Pages or Netlify (static only, runs on the student's device)

ARQORA has **no server code**: no APIs, no database, no functions. The deployed site is static files (`dist/`); every feature (tracing, WASM kernels, PDF, print) executes in the visitor's browser, and projects live in IndexedDB/OPFS on that device. Either host below is free; **Cloudflare Pages is recommended** (unlimited requests/bandwidth on the free plan, and this repo's `_headers`/`wrangler.toml` target it). Netlify's free tier is generous but metered bandwidth — fine for a class, watch usage.

## Option A — Cloudflare Pages (recommended, unlimited free)
1. Push this repo to GitHub.
2. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect GitHub → select repo.
3. Build settings: framework preset **Vite**, build command `npm run build`, output directory `dist`.
   (Or locally: `npm run build && npx wrangler pages deploy dist` — `wrangler.toml` is preconfigured.)
4. Deploy. `_headers` (security/CSP/cache) and `_redirects` (SPA fallback) ship in `dist/` automatically.

## Option B — Netlify (free)
1. Push to GitHub → Netlify → Add new site → Import → select repo.
2. Build settings are read from `netlify.toml` in this repo (command `npm run build`, publish `dist`, SPA redirect, security/cache headers). Just deploy.
   (Or drag the built `dist/` folder onto Netlify Drops — headers/redirects in `dist/` also apply.)

## After deploying
- Open the site URL on a phone → tap **Install ARQORA** (see landing page). First load needs internet; afterwards the PWA works fully offline.
- Custom domain: add it in either dashboard (Pages → Custom domains / Netlify → Domain settings) — free SSL included.
- Updates: push to GitHub → both platforms rebuild automatically; installed PWAs get the “New version ready” prompt.

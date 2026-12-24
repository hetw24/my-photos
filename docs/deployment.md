# Deployment & Hosting

## Option A: Docker (recommended)

Use the prebuilt images and guide at https://github.com/Afilmory/docker for the fastest setup.

## Option B: Manual

1) Prepare configs  
- Copy `config.example.json` → `config.json`, fill site info.  
- Copy `builder.config.default.ts` → `builder.config.ts`, set storage provider/credentials.  
- Add environment variables in `.env` (storage + optional repo sync).

2) Build manifest and thumbnails  

```bash
pnpm run build:manifest             # incremental
pnpm run build:manifest -- --force # full rebuild
```

3) Run servers  

```bash
pnpm dev              # SPA + SSR
pnpm --filter web dev # SPA only
```

4) Production build  

```bash
pnpm build
```

### Storage Notes

- S3-compatible endpoints work out of the box; set `customDomain` if you serve assets via CDN.
- Local-only testing: set `storage.provider` to `local` with `basePath`/`baseUrl`.
- GitHub/B2/Eagle providers are available—see `builder.config.default.ts` for examples.

### Manifest Outputs

- `apps/web/public/thumbnails` (generated thumbnails)
- `apps/web/src/data/photos-manifest.json` (metadata used by SPA/SSR)

## Option C: Cloudflare Pages (static)

Fully static hosting — no Node server. The SPA is built once and served from Cloudflare's edge;
`apps/web/public/_redirects` (`/* /index.html 200`) keeps deep links like `/photos/:id` working,
and the build emits `sitemap.xml` automatically.

1) Prepare configs (locally)
- Copy `config.example.json` -> `config.json`, set `url` to your final origin
  (e.g. `https://<project>.pages.dev` or your custom domain) — sitemap/OG links derive from it.
  `config.json` only holds public branding info and **must be committed** — CI builds fail
  without it (`site.config.ts` imports it directly).
- Copy `builder.config.default.ts` -> `builder.config.ts`, set your storage provider
  (S3/B2/GitHub/local/Google Photos) and credentials in `.env`. Keep these two out of git.

2) Build manifest + thumbnails locally (CI cannot run interactive OAuth)

```bash
pnpm run build:manifest
```

3) Commit the generated artifacts so the CI build serves the full gallery:
- `apps/web/src/data/photos-manifest.json`
- `apps/web/public/thumbnails/`
- originals served to visitors (e.g. `apps/web/public/photos/` when using the
  `local` or `google-photos` provider)

At runtime ALL photo traffic (originals + thumbnails) is served by Cloudflare Pages itself —
visitor browsers never contact Google; Google is only hit by your own machine during
`google-photos:sync`.

### Option C-1: Cloudflare Pages Git integration

Connect the repo in the Cloudflare Pages dashboard:
- Build command: `pnpm install --frozen-lockfile && pnpm --filter web exec vite build`
- Build output directory: `apps/web/dist`
- Environment variables: `NODE_VERSION=22` (pnpm is picked up from `packageManager`)

### Option C-2: GitHub Actions one-click deploy

Use `.github/workflows/deploy-web.yml` (included): builds the SPA and deploys to the
`afilmory-web` Pages project on every push to `main`, or manually via the
"Run workflow" button (Actions → Deploy Web Gallery → Run workflow).

One-time setup — repo Settings → Secrets and variables → Actions, add:
- `CLOUDFLARE_API_TOKEN` — Cloudflare dashboard → My Profile → API Tokens → create a token
  with the "Cloudflare Pages — Edit" permission for your account.
- `CLOUDFLARE_ACCOUNT_ID` — Cloudflare dashboard right sidebar (or Workers & Pages overview).

Adjust `--project-name=afilmory-web` in the workflow if your Pages project is named differently.

### Cloudflare Pages environment variables

The static build needs none of your photo credentials. The `/gd/{fileId}` proxy Function (Google
Drive mode) reads `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET` /
`GOOGLE_DRIVE_REFRESH_TOKEN` from the Pages project environment — set them under
**Settings → Environment variables** (production). For GitHub Actions deploys the Function env
also comes from the Pages project settings, not from repo secrets.

### Other deploy alternatives
- Manual CLI deploy: `pnpm --filter web deploy:cloudflare` (uses `apps/web/wrangler.jsonc`).
- `apps/ssr` (Next.js host) is not needed for static hosting; skip `pnpm build`.

Limits to keep in mind: Cloudflare Pages allows 20,000 files per deployment and 25 MiB per file.
For large libraries, keep originals on S3/R2 (via the S3 provider's `customDomain`) and commit
only thumbnails + manifest.

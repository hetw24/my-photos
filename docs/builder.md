# Builder Pipeline

The builder ingests photos from storage, processes them, and outputs thumbnails plus `photos-manifest.json` for the SPA/SSR.

## Pipeline Steps

1. Sync photos from the configured provider (S3/B2/GitHub/local/Eagle/Google Photos/Google Drive).
2. Convert formats (HEIC/TIFF), extract EXIF, detect Live Photos, and compute Blurhash.
3. Generate thumbnails and store under `apps/web/public/thumbnails`.
4. Serialize manifest to `apps/web/src/data/photos-manifest.json`.
5. (Optional) Sync thumbnails + manifest to a Git repo via `githubRepoSyncPlugin`.

## Commands

```bash
pnpm run build:manifest             # incremental
pnpm run build:manifest -- --force # full rebuild
pnpm run build:manifest -- --force-thumbnails
pnpm run build:manifest -- --force-manifest
```

## Storage Providers

- **s3** (default): AWS S3 or compatible endpoints (MinIO, OSS). Supports concurrency and connection tuning.
- **b2**: Backblaze B2.
- **github**: Uses a repo as object storage.
- **local**: Reads from disk (handy for testing).
- **eagle**: Reads from Eagle app library.
- **google-photos**: Reads from a local cache filled via the Google Photos Picker API (see below).
- **google-drive**: Reads directly from a Google Drive folder at build time; visitors fetch images
  on demand through a Cloudflare Pages Function proxy — zero image bytes in the repo (see below).

Configure providers in `builder.config.ts` (see examples in `builder.config.default.ts`).

## Google Drive (zero-image repo)

Photos live in a Google Drive folder (subfolders become tags automatically — e.g.
`风景/北海道/xxx.jpg` yields tags `风景` and `北海道`; disable with `folderAsTag: false`).
The repo and site store **no image bytes**: `build:manifest` lists the folder, transiently
downloads each file to extract EXIF / compute blurhash, and discards the bytes. Visitors fetch
images on demand through the Cloudflare Pages Function `apps/web/functions/gd/[id].js`
(`/gd/{fileId}` = original, `/gd/{fileId}?w=600` = Drive-rendered thumbnail), which streams from
Drive using credentials configured as Cloudflare Pages environment variables.

Setup:

1. Enable the **Google Drive API** in the same Google Cloud project; reuse the desktop-type
   OAuth client.
2. Upload photos to a Drive folder (nested folders = tags) and copy the folder ID from its URL.
3. `pnpm --filter @afilmory/builder google-drive:auth` → put the printed refresh token into
   `GOOGLE_DRIVE_REFRESH_TOKEN` (with `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET`).
4. `builder.config.ts`: `{ provider: 'google-drive', folderId: '<ID>' }` (credentials can be
   config fields or env vars).
5. `pnpm build:manifest` → commit `apps/web/src/data/photos-manifest.json` only.
6. Set the same three `GOOGLE_DRIVE_*` variables on the Cloudflare Pages project (they power the
   `/gd/` Function at runtime). Drive files stay **private** — the Function authorizes every fetch.

Notes:

- Drive listing is the source of truth: adding/removing files in Drive and re-running
  `build:manifest` adds/removes them from the gallery automatically.
- Since no thumbnails are stored, the masonry and viewer both go through the proxy route; each
  image view costs one Drive API call (token is cached in the Worker isolate).
- Unlike the Photo Picker, Drive access does not expire — no re-picking, ever.

## Google Photos (Photo Picker)

Google shut down full-library reads via the Photos Library API on 2025-03-31; the only official
path for new apps is the **Photo Picker API**, where the account owner manually picks photos in a
browser. Each picker session is short-lived (~1 hour) and media `baseUrl`s expire after ~60 minutes,
so originals must be downloaded to disk during the session — you cannot hotlink Google URLs in a
static manifest.

The builder handles this in two commands plus an offline build:

1. **One-time setup** — in Google Cloud Console, create an OAuth client of type **Desktop app**
   and enable the **Photo Picker API**. Put `clientId` / `clientSecret` into `builder.config.ts`
   (or `GOOGLE_PHOTOS_CLIENT_ID` / `GOOGLE_PHOTOS_CLIENT_SECRET` env vars).
2. **Authorize** — `pnpm --filter @afilmory/builder google-photos:auth` starts a loopback OAuth
   flow and prints the long-lived `refreshToken`. Store it in the config (or
   `GOOGLE_PHOTOS_REFRESH_TOKEN`; it is a secret, keep it out of git).
3. **Pick & download** — `pnpm --filter @afilmory/builder google-photos:sync` creates a picker
   session, prints a URL to open in the browser, waits for you to confirm the selection, then
   downloads the picked originals into `photos-cache/` (keyed by media item ID; re-syncs skip
   files already downloaded).
4. **Build offline** — `pnpm build:manifest` reads the cache like any local folder, generates
   thumbnails, and writes the manifest. The provider copies cached originals to
   `apps/web/public/photos/` so the static site is fully self-contained.

Config fields (`provider: 'google-photos'`): `clientId`, `clientSecret`, `refreshToken`,
`cachePath` (default `photos-cache/`), `distPath` (default `apps/web/public/photos/`),
`baseUrl` (default `/photos/`), `excludeRegex`, `maxFileLimit`, `downloadConcurrency`.

Notes:

- Videos picked in the picker UI are skipped; only photos are imported.
- Removed/hidden photos in Google Photos are not detected automatically. To remove a photo
  from the gallery, delete its entry (or `{mediaItemId}/` folder) and re-run `build:manifest`.
- The download sets file mtime to Google's creation time as a dateTaken fallback when EXIF is missing.
- Each sync also merges a small JSON import index (`photos-index.json` at the repo root by
  default, ~200 bytes per photo) recording every imported item's metadata.

### No-originals mode (`publishOriginals: false`)

By default originals are copied into `apps/web/public/photos/` and shipped with the site. If you
don't want photo binaries in your repo/site at all, set `publishOriginals: false`:

- Originals exist only transiently in `photos-cache/` during sync + processing; delete the folder
  afterwards (the import index keeps the gallery intact — do NOT delete `photos-index.json`).
- The repo/site then contains only web-sized images (`public/thumbnails/`, width configurable via
  `system.processing.thumbnailWidth`, default 600 — set e.g. 1920 for sharper full-screen viewing)
  plus `photos-index.json` and the manifest.
- The viewer's full-size image falls back to the web-sized image.
- Removing a photo = delete its entry from `photos-index.json`, re-run `build:manifest`.
- A full rebuild (`--force`) needs the original files back: re-run a picker sync for those photos
  (or keep `photos-cache/` around).

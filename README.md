# LifeGrid

An offline-first life calendar that visualizes 90 years day by day and lets you journal only today.

## Current V1

- Vanilla HTML, CSS, and JavaScript with no runtime dependencies
- installable PWA with an offline app shell
- local journal entries and settings stored in IndexedDB
- timezone-aware current-day rules using the Intl API
- responsive 90-year canvas visualization
- B0 landscape poster preview and print stylesheet

Cloudflare sync and client-side encryption are the next implementation stage. Until then, journal data stays only in the current browser profile.

## Run locally

Service workers require an HTTP origin, so serve the repository instead of opening `index.html` directly:

```sh
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

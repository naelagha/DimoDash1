---
name: Bundled server bootstrap quirks
description: Runtime file lookups break once the API server is bundled with esbuild
---

Rule: don't rely on libraries that read sibling asset files at runtime (e.g. connect-pg-simple's `createTableIfMissing` reading `table.sql`) — after esbuild bundling they resolve paths against `dist/` and fail with ENOENT.

**Why:** the api-server dev workflow builds with esbuild to `dist/index.mjs`; module-relative asset paths no longer exist there. Hit this with the session store: login 500'd with `ENOENT dist/table.sql`.

**How to apply:** create required tables/assets explicitly at startup (see the session-table bootstrap in `artifacts/api-server/src/index.ts`) or inline the asset.

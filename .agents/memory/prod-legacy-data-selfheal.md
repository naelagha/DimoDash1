---
name: Production legacy-data self-heal
description: Why prod broke after the metric-model overhaul and how the server self-heals legacy rows
---
Rule: when a JSON settings/config column changes shape, or sample data changes format, the server must normalize/purge at startup — a schema migration alone leaves old JSON blobs and old sample rows behind in production.

**Why:** After the metric overhaul, prod kept an old `app_settings.targets` blob (no `npsBands`) → `/api/analytics/overview` 500; old sample surveys (null sentiment, no GRI snapshots, no restaurants) → empty charts/tabs.

**How to apply:** `getAppSettings` normalizes legacy targets (conditional UPDATE only where `targets->'npsBands' IS NULL` to avoid clobbering concurrent admin saves). `seedIfEmpty` purges sample rows when it sees null-sentiment sample surveys AND zero sample GRI snapshots, then reseeds. Fixes only reach production on republish.

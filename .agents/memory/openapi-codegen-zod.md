---
name: OpenAPI codegen zod pitfall
description: Why the API spec must use `type: number` instead of `type: integer`
---

Rule: in `lib/api-spec/openapi.yaml`, always declare numeric fields as `type: number`, never `type: integer`.

**Why:** Orval codegen emits `zod.int()` for integers, which only exists in zod v4; the workspace pins zod 3.25.x, so `pnpm --filter @workspace/api-spec run codegen` output fails to typecheck.

**How to apply:** any time the OpenAPI spec is edited or a new endpoint added, use `number` and re-run codegen.

---
name: Wouter nested wildcard gotcha
description: Catch-all `/:rest*` route did not match the root path "/"
---

Rule: don't use a `<Route path="/:rest*">` catch-all inside a `<Switch>` to wrap authenticated routes — it rendered nothing at "/" (blank page) while matching deeper paths fine.

**Why:** caused a blank dashboard at the root route in DimoDash; no console error, so it was hard to spot.

**How to apply:** branch explicitly with `useLocation()` (e.g. `location === '/login' ? <Login/> : <AuthedApp/>`) or use a plain `<Route>` without a pattern as the fallback.

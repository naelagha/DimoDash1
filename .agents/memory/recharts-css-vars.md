---
name: Recharts + Tailwind CSS variables
description: Chart colors passed as var(--x) render black/invisible because theme vars are raw HSL triples
---

The dimodash theme defines CSS variables as raw HSL component triples (e.g. `--primary: 221 83% 53%`), Tailwind-style. Passing `var(--primary)` (or `--card`, `--border`, `--muted`, `--foreground`) directly as an SVG/inline color to Recharts (`stroke`, `fill`, `contentStyle`, tooltip `cursor`) is an **invalid color** — lines/dots don't draw and the tooltip cursor renders as a black rectangle covering the plot.

**Why:** SVG needs a complete color value; raw triples only work inside Tailwind's `hsl(var(--x))` wrapper.

**How to apply:** In any chart/inline-style color, always write `hsl(var(--x))`, never `var(--x)`. Symptoms of a violation: blank line charts with visible axes, black plot areas, invisible pie segments.

**Final decision (July 2026):** after repeated blank renders in the user's browser, the Sentiment donut/Pareto panels and the Overview trend chart were rebuilt WITHOUT Recharts — plain styled divs for bars and a hand-rolled SVG polyline for trends. Keep that approach for these dashboards; don't reintroduce Recharts there. Pattern: proportional widths via inline `width: %`, `minWidth: 6px` visibility floor, SVG `preserveAspectRatio="xMidYMid meet"`.

Related Recharts sparse-data gotchas fixed at the same time:
- Trend APIs that pad date buckets with `value: null` draw no line — filter nulls before rendering.
- A Pie slice list containing zero-value entries plus `paddingAngle` can degenerate — filter zero slices, pad only when >1 slice.
- Single-category vertical BarChart: cap `maxBarSize`, or the bar band fills the whole plot height.
- Prefer explicit pixel heights on ResponsiveContainer over height="100%".

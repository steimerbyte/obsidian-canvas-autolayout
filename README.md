# Canvas Auto Layout

Deterministic, grid-based, edge-aware auto-layout for [Obsidian](https://obsidian.md) JSON Canvas boards with nested groups.

![Canvas Auto Layout demo](docs/preview.png)

*Synthetic "Example Homelab" demo board after running **Auto-layout canvas** (source: [`docs/demo.canvas`](docs/demo.canvas)).*

## Problem it solves

Obsidian Canvas stores only manual `x`/`y` coordinates for every card, group and edge anchor, and has no built-in auto-layout. After adding, removing or regrouping cards in a large documentation, architecture or homelab map, you have to drag everything by hand. Mind-map plugins can only arrange trees, diagram tools like D2 and Mermaid lay out their own formats (not JSON Canvas), and existing Canvas layout plugins are interactive or non-deterministic.

This plugin brings a reproducible layout algorithm directly into Obsidian Canvas:

- **Deterministic and idempotent** – the same input and settings always produce the same board; running it twice changes nothing.
- **Nested groups** – group hierarchy is derived from the existing geometry; subgroups are packed as blocks below direct cards.
- **Edge-aware** – top-level bands are ordered to maximise forward edge flow, and cards inside a group are sorted by their connected neighbours (barycentre).
- **Grid-snapped** – every coordinate and group size lands on a configurable grid; group boxes are computed from content plus padding.
- **Content-safe** – only geometry and edge sides are written; texts, labels, colours, IDs, endpoints and ordering stay untouched. The result is validated against the input before anything is written.
- **Local and offline** – no network access, no telemetry, no layout server.

## Installation

There is no official Community Plugins store entry; install manually:

1. Create `<vault>/.obsidian/plugins/canvas-autolayout/` in your vault.
2. Copy `main.js` and `manifest.json` from this repository into that folder (a prebuilt `main.js` is committed, so no build step is needed).
3. In Obsidian, open **Settings → Community plugins**, make sure community plugins are enabled, and turn on **Canvas Auto Layout** (or add `"canvas-autolayout"` to `.obsidian/community-plugins.json`).
4. Reload Obsidian if the plugin does not show up immediately.

Requires Obsidian 1.8.0 or newer.

## Usage

1. Open a `.canvas` file.
2. Open the command palette (`Ctrl/Cmd+P`) and run **Auto-layout canvas**.
3. The board is rearranged and saved; a notice reports e.g. `Auto-layout applied: 31 nodes, 8 groups, 28 edges`.
4. `Ctrl/Cmd+Z` restores the previous arrangement on Obsidian 1.15.1 (one undo step); `Shift+1` fits the board to the viewport.

If no Canvas view is active, the command shows `Open a canvas first` and changes nothing. If the board is invalid or fails validation, a notice starts with `Auto-layout failed:` and the file stays untouched.

## Settings

Settings live under **Settings → Canvas Auto Layout**. Spacing values are rounded up to the snap grid (for example, the default top padding `70` becomes `80` on a `20` grid).

| Setting | Default | Description |
| --- | --- | --- |
| Target aspect ratio | `5.0` | Preferred width-to-height ratio when choosing grid columns and subgroup rows. |
| Snap grid | `20` | All positions and group sizes are multiples of this value. |
| Gap | `40` | Gap between cards and subgroup blocks inside a group. |
| Layer gap | `120` | Vertical gap between top-level bands. |
| Padding | `40` | Group padding on the left, right and bottom. |
| Top padding | `70` | Space reserved for the group label above the content (rounded up to the snap grid). |
| Preserve band order | off | Keep the existing top-to-bottom order of top-level groups instead of optimising it from edge flow. |

## How it works

1. **Hierarchy from geometry:** the innermost group containing a node becomes its parent; top-level groups (plus loose cards) form bands.
2. **Band order from edge flow:** edges between top-level units form a weighted directed graph. Band order maximises forward edges (exact search up to 8 bands, greedy net-flow above), with ties keeping the existing reading order.
3. **Edge-aware grid inside each group:** direct cards are sorted by the mean x-centre of their neighbours (neighbours outside the group weigh more), then packed into the column count whose resulting group aspect best matches `targetAspect`.
4. **Recursive subgroups:** subgroup blocks are laid out first and packed as a compact mosaic below direct cards; group boxes grow from content plus padding and top padding, snapped to the grid.
5. **Stable stacking:** top-level bands are stacked with `layerGap`, centred on one shared axis and normalised to `0,0`; edge sides (`top`/`bottom`/`left`/`right`) are recomputed from the new geometry. Canvases without groups use a flat fallback: longest-path ranks, barycentre ordering inside each row and the same grid snapping.

## Limitations

- **Hierarchy comes from the existing geometry.** Cards must already sit inside their intended group; the layout never moves a card into or out of a group.
- **Edges only get sides, not waypoints.** JSON Canvas stores `fromSide`/`toSide`, so the layout recomputes those; curve/orthogonal routing is handled by Obsidian.
- **High `targetAspect` values produce wide, shallow rows.** That is intentional for a D2-style layout; lower `targetAspect` for a more compact board.
- **Undo relies on Obsidian's internal Canvas API.** Verified against Obsidian 1.15.1: the command records one history step so `Ctrl/Cmd+Z` restores the pre-layout board. Other versions may behave differently.
- **Only the active Canvas view is laid out.** Background tabs are not touched.
- Groups without children are kept (validation warns about them but still produces a valid layout).
- Leaf card sizes are never changed; group sizes and positions are snapped to the grid.

## Development

```bash
npm install      # install dev dependencies
npm run build    # bundle src/main.ts -> main.js (production, minify off)
npm run dev      # esbuild watch mode
npm test         # bundle tests with esbuild and run node --test
npm run typecheck
```

Project layout:

```
manifest.json        Obsidian manifest (id: canvas-autolayout)
versions.json        Minimum app version per plugin version
esbuild.config.mjs   Build + test bundling (tests use tests/obsidian-mock.ts for "obsidian")
src/layout.ts        Pure TypeScript port of the layout algorithm + validation (no Obsidian imports)
src/apply.ts         Canvas read/write/history adapter and active view detection
src/main.ts          Plugin entry: command, settings tab, persisted settings
tests/               Node test runner tests (synthetic fixtures + mocked Obsidian module)
docs/demo.canvas     Synthetic "Example Homelab" demo board (RFC 5737 IPs, example.com only)
docs/preview.png     Rendered preview of the demo board
main.js              Committed build output, ready to copy into a vault
```

The layout is a TypeScript port of a reference Python implementation and was checked for byte-identical output on a 91-node test board with default settings, `preserveBandOrder` and custom spacing options.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) © 2026 steimerbyte · SPDX: `LicenseRef-MITNC-1.0`

Source-available, not OSI open source. MIT-style terms for everyone except Anthropic, PBC and its affiliates.

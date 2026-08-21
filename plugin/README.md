# Para-RAID

An Obsidian **plugin**. The iridescent edge glow, wired to Obsidian's event
stream so it responds to what you are doing.

Named for the resonance device in *86* — it is a thing that lights up when
something is coming through.

## Install

From the repo root: `./install.sh /path/to/vault --plugin`

Or by hand: copy this folder to `<vault>/.obsidian/plugins/para-raid`, then
**Settings → Community plugins → enable Para-RAID**. If it does not appear,
turn Restricted Mode off and hit **Reload plugins**.

There is no build step. `main.js` is hand-written CommonJS — edit it, run
**Reload app without saving**, done.

## What it adds over the theme's CSS-only ring

- **Reacts to typing.** Lifts to working brightness while you type, decays when
  you stop.
- **Pulses.** On a hotkey, on note open, or from any other plugin.
- **Sustained mode.** Holds lit and *breathes* — for long-running states where
  a static glow would look frozen.
- **Active-pane scope.** Ring the pane you are working in instead of the whole
  window. Tracks the rectangle through splits, sidebar drags, and resizes.
- **A real settings panel** — no Style Settings required.

## Commands

| Command | Does |
| --- | --- |
| Toggle the glow | On / off |
| Pulse once | One burst |
| Toggle sustained resonance | Hold lit until toggled back |

Bind them under **Settings → Hotkeys**.

## Driving it from other plugins

Anywhere you can run JS — Templater, QuickAdd, `dataviewjs`, another plugin:

```js
window.dispatchEvent(new CustomEvent("para-raid", {
	detail: { action: "pulse", ms: 900 }
}));
window.dispatchEvent(new CustomEvent("para-raid", { detail: { action: "on" } }));
window.dispatchEvent(new CustomEvent("para-raid", { detail: { action: "off" } }));
```

Or reach the plugin object directly:

```js
const praid = app.plugins.plugins["para-raid"];
praid.pulse(1200);
praid.setSustained(true);
```

## Colour

**Follow the active theme** (on by default) reads `--iri-rainbow-1` … `-6` from
whatever theme is loaded. Spearhead defines them. Most themes do not, so each
stop falls back individually to the palette you picked below it — meaning the
plugin never ends up half-coloured.

Turn it off to ignore the theme entirely and use the built-in palettes:
Spearhead, Siri, Ice, Gold, Ember, or a custom comma-separated list.

## How it draws

Two absolutely-positioned layers sharing one conic gradient:

- **Bloom** — masked by the *union* of a horizontal and a vertical edge-fade.
  A union has no inner boundary anywhere, which is the whole difference between
  something that reads as a glow and something that reads as a border.
- **Edge** — the same gradient masked to a hairline via the padding-box /
  content-box XOR, counter-rotating against the bloom.

Everything visible scales off one inherited `--praid-level` (0–1) with a single
CSS transition, so typing nudges, pulses, and settling all ease the same way
without any JS animation loop.

Reduced motion holds the gradient still but keeps the brightness response —
it still tells you things, it just does not spin.

## Notes

- `mask-composite` is written twice, `-webkit-` and standard, to cover older
  Electron builds. Do not delete either half.
- The glow sits at `z-index: 9999` with `pointer-events: none`. It draws over
  modals by design; if you would rather it did not, drop the z-index below
  `var(--layer-modal)`.
- Mobile works, but a full-viewport blended layer costs battery. Consider a
  lower resting brightness there.

## If you outgrow the single file

`main.js` is plain CommonJS so it needs no toolchain. To move to TypeScript
later: `npm init`, add `obsidian` and `esbuild` as dev dependencies, rename to
`main.ts`, add type annotations, and point esbuild's output at `main.js`. The
manifest and `styles.css` do not change, and the settings shape is already
serialisable as-is.

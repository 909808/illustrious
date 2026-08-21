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

- **Throbs while you are on a typing streak.** Measures your speed and pulses
  continuously above a threshold you pick, stopping when you stop.
- **Pulses.** On a hotkey, on note open, or from any other plugin.
- **Sustained mode.** Holds lit and *breathes* — for long-running states where
  a static glow would look frozen.
- **Active-pane scope.** Ring the pane you are working in instead of the whole
  window. Tracks the rectangle through splits, sidebar drags, and resizes.
- **A real settings panel** — no Style Settings required.

## Typing streaks

Set **Typing → React to typing** to *Throb above a speed*, pick a threshold, and
the ring pulses for exactly as long as you hold that pace. Cross the line and it
starts; drop below and it stops. There is no timer to wait out — the meter
decays on its own the moment you stop feeding it.

Two things scale with how far above the threshold you are:

- **Tempo.** The pulse gets faster, in four discrete gears. Discrete on purpose:
  `animation-duration` cannot be interpolated, so a tempo that varied smoothly
  would restart the cycle on every change and visibly stutter. Four gears read
  as the effect shifting up.
- **Bleed.** The colour seeps further in from the edges toward the middle of the
  screen. **Bleed colour inward with speed** turns this off on its own — you
  keep the throb, the edge just stays where it is.

*Speed range* sets what counts as flat out: with a threshold of 80 and a range
of 60, you hit maximum tempo and bleed at 140 wpm.

Turn on **Show words per minute** to get a live readout in the status bar. Type
normally for a minute, see what you actually run at, and set the threshold just
above it — that way the effect means "you are going well", not "you are typing".

### It does not read what you type

The meter watches **one integer: the document's length**, read from CodeMirror
on each edit and differenced against the last reading. Five characters make a
word, which is the same definition every typing test uses.

- **No key handler exists anywhere in this plugin.** Key identity is not
  discarded after the fact — it is never observed. Grep for `keydown`; there is
  nothing to find.
- **Nothing is stored.** The samples are a few dozen `{timestamp, count}` pairs
  that age out after four seconds and vanish on unload. Only your settings are
  written to disk.
- **Nothing is sent.** The plugin makes no network requests at all.

Worth keeping in proportion: any Obsidian plugin can already call `vault.read()`
on every note you have ever written. That is the baseline capability of the
plugin API. A counter that knows your document got seven characters longer is
strictly less than that. The trust boundary in Obsidian is whether you run a
plugin at all — and this one is a single readable file you own.

The rate meter is unit-tested against a fake clock:

```bash
node plugin/rate.test.js
```

## Commands

| Command | Does |
| --- | --- |
| Toggle the glow | On / off |
| Pulse once | One burst |
| Toggle sustained resonance | Hold lit until toggled back |
| Toggle the words-per-minute readout | Show/hide the status bar meter |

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

Reduced motion holds the gradient still but keeps the brightness and bleed
response — it still tells you things, it just does not spin or throb.

The bleed depth is a **registered** custom property (`@property --praid-bloom-reach`,
declared as a `<percentage>`). That registration is what makes it animatable: an
unregistered custom property is an opaque token stream and can only jump between
values, so without it the colour would snap inward in steps instead of seeping.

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

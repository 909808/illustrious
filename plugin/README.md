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

- **Bleeds colour inward as you type faster.** Measures your speed and lets an
  iridescent pattern seep in from the edges above a threshold you pick,
  receding when you stop. Slick, stripes or dots, each travelling a circle.
- **Pulses.** On a hotkey, on note open, or from any other plugin.
- **Sustained mode.** Holds lit and *breathes* — for long-running states where
  a static glow would look frozen.
- **Active-pane scope.** Ring the pane you are working in instead of the whole
  window. Tracks the rectangle through splits, sidebar drags, and resizes.
- **A real settings panel** — no Style Settings required.

## Typing streaks

Set **Typing → React to typing** to *Seep inward with speed*, pick a threshold,
and colour spreads in from the edges for as long as you hold that pace. Stop,
and it drains back out. There is no timer to wait out — the meter decays on its
own the moment you stop feeding it.

What actually happens as you go faster:

- **The film reaches further in.** A radial mask, transparent in the middle and
  opaque at the edges, has its transparent core pulled toward the centre. At
  rest it is a thin rim; flat out it crosses well past halfway.
- **It gets glossier.** Saturation lifts with the same value, so speed reads as
  a richer film rather than merely a brighter one.

### Patterns

Three, under **Motion → Pattern**:

| | |
| --- | --- |
| **Slick** | The oil film. Two conic gradients struck from different origins, blended and blurred past the point where either is readable, so what survives is the interference between them. |
| **Stripes** | Soft diagonal bands travelling across the window. |
| **Dots** | Three tiled dot fields drifting together. The dots *grow* with the bleed rather than just brightening, so typing faster makes the field swell. |

Whichever you pick also travels a circle, set by **Motion period** and **Travel**.
The circular path comes from nesting — an orbit element turns, and the pattern
inside it sits off-centre. Keyframing a transform around a circle would
interpolate across each chord instead of along the arc, so the pattern would
visibly pull toward the middle at every keyframe. Two elements and one rotation
get it exactly right. **Travel: 0** holds it in the centre and lets it turn in
place.

Stripes and dots loop seamlessly rather than approximately. Stripes run along
the element's own X axis under a static rotate, so their travel is a pure X
translation and the loop distance is exactly the gradient's 232px period. The
dot fields are 80/40/20px, every size dividing 80, so one 80px diagonal
translation returns all three to phase at once.

### Fades

**Fade in** and **Fade out** are separate sliders, 0.2 to 8 seconds. Setting
them apart from each other is what stops the effect reading as a light being
dimmed: a slow arrival with a quick departure feels like something washing in,
the reverse like something draining away.

Both are the time to *visually* complete. Under the hood the eased value is a
first-order filter, which never truly arrives, so "complete" is taken as three
time constants — within about 5%, the point where the eye stops being able to
tell. A commanded pulse ignores your fade-in and always arrives in ~0.5s, so it
still registers as an event however slow you have set the rest.

**Bleed colour inward with speed** turns the spreading off on its own — you keep
the brightening, the edge just stays where it is. *Speed range* sets what counts
as flat out: threshold 80 with a range of 60 means the film is fully spread at
140 wpm.

Turn on **Show words per minute** to get a live readout in the status bar. Type
normally for a minute, see what you actually run at, and set the threshold just
above it — so the effect means "you are going well", not "you are typing".

### Nothing blinks

This matters more than the aesthetics: **no part of this plugin oscillates
opacity.** A large area of screen flickering at one or two hertz is a genuine
photosensitivity hazard, and it is also just unpleasant to work under. Speed is
expressed as *how far the colour has spread*, never as anything flashing.

Everything visible is derived from a single number, `bleed`, eased toward its
target a little on each tick — roughly 2.2 seconds to spread and 3.4 to drain,
so it always arrives at the pace of liquid rather than a switch. Even a
commanded pulse is one wave washing in and receding, not a flash.

The film itself is two conic gradients struck from different origins, blended
and then blurred well past the point where either is individually readable.
What survives is the interference between them — bands that swell and pinch as
the two rotate against each other, which is what reads as oil on water. It
screens over dark grounds so the colour behaves like light in the room, and
multiplies over light ones so it stains like ink.

The opacity ceiling is capped at 0.42 on purpose. Past roughly 0.45 the screen
blend starts eating text contrast, and this has to be something you can work
underneath.

### It does not read what you type### It does not read what you type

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
| Pulse once | One wave washes in and recedes |
| Toggle sustained resonance | Hold the film spread until toggled back |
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

- **Bleed** — a radial mask whose transparent core is dragged toward the centre
  as you speed up, revealing the pattern beneath it. This layer is the only one
  that moves in response to *you*; the pattern's own motion is constant.
- **Orbit** — turns, carrying the off-centre pattern around a circle.
- **Edge** — a conic gradient masked to a hairline via the padding-box /
  content-box XOR, counter-rotating against the film.

Everything visible scales off one smoothed `--praid-bleed` (0–1), so streaks,
pulses, sustained holds and settling all ease through the same path and nothing
can drift out of step.

Reduced motion holds the film still — no turning, no wandering — but keeps the
seep, which is a slow fade rather than motion. The effect still tells you how
fast you are going.

The mask radius and the bleed value are **registered** custom properties
(`@property`, typed as `<percentage>` and `<number>`). That registration is what
makes them animatable: an unregistered custom property is an opaque token stream
and can only jump between values, so without it the colour would snap inward in
steps instead of seeping.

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

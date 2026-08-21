# Spearhead

An Obsidian **theme**. Dark and light, no dependencies, no build step.

## Install

From the repo root: `./install.sh /path/to/vault --theme`

Or by hand: copy this folder to `<vault>/.obsidian/themes/Spearhead`, then
**Settings → Appearance → Themes → Spearhead**.

## What it does

**The gradient plate.** The cover's central move is white type sitting on a
dimmed spectrum block. H1 and the note title get exactly that: a rainbow
gradient with a dark veil over it, drifting slowly sideways. In reading view
`width: fit-content` makes the plate hug the words instead of running the whole
column; Live Preview styles the inline span instead, because a CodeMirror line
is always full width.

**Brackets.** `[ H2 ]` in gold. H3 in tracked small caps behind a four-point
star. Callouts and the active tab get *two* corner ticks rather than four — an
unclosed frame reads as instrumentation, a closed one reads as a box.

**The ambient ring.** A rotating iridescent glow around the window edge, in two
layers: a soft bloom masked to fade inward from the edges, and a 1.5px hairline
masked with the padding-box XOR trick. They rotate at different speeds in
opposite directions, so the colour never settles into a recognisable wheel.

Turn the ring off if you install Para-RAID — that plugin draws its own, and does
it reactively. The theme retires its ring automatically when the plugin is
active, so this is only a manual step if you want *neither*.

## Tuning

Install [Style Settings](https://github.com/mgmeyers/obsidian-style-settings) for
sliders over ring brightness, thickness, rotation period, plate veil, and all six
spectrum stops.

Without it, everything still works at its defaults — the toggles are deliberately
phrased as opt-*outs* ("Plain H1", "No brackets", "Disable the ambient ring"), so
an absent Style Settings plugin means an absent class means the rich default. No
half-styled state.

To change colours without Style Settings, put this in a snippet
(`<vault>/.obsidian/snippets/`):

```css
body {
	--iri-rainbow-1: #ff6ba8;
	--iri-rainbow-2: #b06bff;
	--iri-rainbow-3: #5b7cff;
	--iri-rainbow-4: #38c8e8;
	--iri-rainbow-5: #57e0a8;
	--iri-rainbow-6: #d8e06a;

	--iri-ring-opacity: 0.5;
	--iri-ring-width: 1.5px;
	--iri-ring-speed: 24s;
	--iri-veil: 0.55;          /* higher = dimmer spectrum behind H1 */
	--iri-plate-radius: 4px;
}
```

## Motion

Everything that moves is behind one switch. The **Hold still** toggle freezes it,
and `prefers-reduced-motion` at the OS level does the same automatically without
any setting.

## Known rough edges

- The H1 plate in Live Preview needs vertical room, so `.HyperMD-header-1` gets
  `line-height: 1.55`. If your H1 font is unusually tall the plate can clip —
  raise that value.
- The ambient ring uses `body::before` / `body::after`. A snippet or plugin that
  also claims those will collide; move yours to `.app-container` if so.
- `width: fit-content` on H1 means a very long H1 wraps to the column width and
  the plate goes ragged-right. That is usually what you want, but it is worth
  knowing why it happens.

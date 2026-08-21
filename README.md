# illustrious

Two pieces of Obsidian dressing in the palette of *86 —EIGHTY SIX— Alter.2*:
void navy, silver-ice, gold, and a dimmed spectrum burning behind the type.

| Folder | What it is | Install as |
| --- | --- | --- |
| [`theme/`](theme) | **Spearhead** — colours, typography, `[ brackets ]`, the gradient plate behind H1, and an always-on iridescent ring around the window | a **theme** |
| [`plugin/`](plugin) | **Para-RAID** — the same ring, but reactive: it brightens while you type, pulses on command, and gets a settings panel | a **plugin** |

They are designed to be used together, and each works alone.

## Quick start

```bash
git clone https://github.com/909808/illustrious
cd illustrious
./install.sh /path/to/your/vault          # symlinks both; use --copy for a real install
```

Then in Obsidian: **Appearance → Themes → Spearhead**, and **Community plugins
→ enable Para-RAID**.

While iterating, edit a file in this repo and run **Reload app without saving**
from the command palette — a symlinked install picks it up immediately.

## Answering the actual question

**Can a vanilla theme do the Siri edge animation?** Yes. A theme is just a CSS
file, and CSS can animate — `@keyframes`, `@property`, conic gradients, the
whole thing. Spearhead draws the ring with two fixed pseudo-elements on
`<body>`, and it rotates forever with no JavaScript anywhere.

**So what is the plugin for?** The things CSS genuinely cannot do:

| | Theme (CSS only) | Plugin |
| --- | --- | --- |
| Ambient rotating glow | ✅ | ✅ |
| Colours, geometry, speed | ✅ (needs [Style Settings](https://github.com/mgmeyers/obsidian-style-settings) for a UI) | ✅ native settings panel |
| React to typing | ❌ | ✅ |
| Bleed colour inward above N wpm | ❌ | ✅ |
| Slick / stripes / dots patterns, orbiting | ❌ | ✅ |
| Cinema mode — caret as a light source | ❌ | ✅ |
| Pulse on a command / hotkey | ❌ | ✅ |
| Ring the *active pane* instead of the window | ❌ | ✅ |
| Trigger from another plugin, Templater, QuickAdd | ❌ | ✅ |

CSS has no access to Obsidian's event stream. It cannot know that you started
typing, that a note opened, or which pane is focused. Anything that responds to
*what is happening* needs a plugin. Anything that just needs to *look* a certain
way and move on its own does not.

The two coordinate rather than fight: the plugin sets `body.praid-active`, and
the theme retires its own ring when it sees that class, so you never get two
rings stacked on top of each other.

## One repo or two?

One repo, two folders — what you are looking at. For your own use this is
strictly easier: one clone, one `install.sh`, one place to make a change that
touches both.

The honest caveat, so it does not surprise you later: **Obsidian's community
directories want `manifest.json` at the repository root.** A theme submitted to
the community list needs `theme.css` + `manifest.json` at the top level, and
[BRAT](https://github.com/TfTHacker/obsidian42-brat) reads a theme from the repo
root too. Neither can see `theme/manifest.json` in a subfolder.

That only matters if you decide to publish. The migration when you get there is
mechanical:

- **Publishing the plugin only** — no split needed. Plugins are installed from
  *release assets*, not from the repo tree, so a GitHub Action that zips
  `plugin/main.js`, `plugin/manifest.json`, and `plugin/styles.css` into a
  release is enough. BRAT installs from releases too.
- **Publishing the theme** — this one needs its own repo, with the two files at
  the root. `git subtree split -P theme` will carry the history across.

Until then, subfolders. Splitting a repo later is a twenty-minute job;
maintaining two repos for something only you use is a permanent tax.

## Shared colour contract

Both halves read the same six variables:

```css
--iri-rainbow-1 … --iri-rainbow-6
```

Spearhead defines them; Para-RAID reads them when **Follow the active theme** is
on. So recolouring the theme recolours the glow, and Para-RAID still looks
deliberate on a theme that has never heard of them (it falls back per-stop to
its own palette).

Override them anywhere — a `.obsidian/snippets/*.css` file is the tidiest place:

```css
body {
	--iri-rainbow-1: #ff9ecb;
	--iri-rainbow-4: #7fe3ff;
}
```

## Triggering the glow from elsewhere

Para-RAID listens on `window` so anything that can run a line of JS can drive it
— Templater, QuickAdd, a `dataviewjs` block, another plugin:

```js
window.dispatchEvent(new CustomEvent("para-raid", {
	detail: { action: "pulse", ms: 900 }
}));

// or hold it lit while something long-running is happening
window.dispatchEvent(new CustomEvent("para-raid", { detail: { action: "on" } }));
window.dispatchEvent(new CustomEvent("para-raid", { detail: { action: "off" } }));
```

## Layout

```
theme/           Spearhead — theme.css, manifest.json
plugin/          Para-RAID — main.js, styles.css, manifest.json, rate.test.js
docs/            preview.html — the look, in a browser, without a vault
install.sh       symlink or copy both into a vault
```

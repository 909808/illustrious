"use strict";

/* ============================================================================
   PARA-RAID
   An iridescent glow around the workspace that reacts to what you are doing —
   the Apple-Intelligence edge effect, wired to Obsidian's event stream.

   Written as plain CommonJS on purpose. No build step, no node_modules: edit
   this file, hit "Reload app without saving", see the change. If you outgrow
   that, see README.md for the TypeScript migration path.

   On typing speed and privacy — see TypingRate below. The short version: this
   plugin never registers a key handler and never reads a character of your
   text. It watches one integer, the document's length, and differences it.
   ========================================================================== */

const { Plugin, PluginSettingTab, Setting, Notice } = require("obsidian");

/* ---------------------------------------------------------------------------
   Palettes
   `spearhead` matches the companion theme. Everything else is here so the
   plugin still looks intentional on somebody else's theme.
   -------------------------------------------------------------------------- */

const PALETTES = {
	spearhead: ["#ff6ba8", "#b06bff", "#5b7cff", "#38c8e8", "#57e0a8", "#d8e06a"],
	siri: ["#ff2d55", "#ff9500", "#ffd60a", "#30d158", "#0a84ff", "#bf5af2"],
	ice: ["#9fd8f2", "#5b7cff", "#b06bff", "#38c8e8", "#9fd8f2", "#c4e8fb"],
	gold: ["#e2c377", "#fff0c4", "#c9963f", "#ffdf9e", "#a97f1e", "#f5e6bd"],
	ember: ["#ff5f6d", "#ffc371", "#ff5f6d", "#c33764", "#ff8a5c", "#f9484a"],
};

/* --- typing-rate tuning ---------------------------------------------------
   Constants rather than settings: these shape *how the meter behaves*, and
   getting them wrong produces a confusing reading rather than a preference.
   -------------------------------------------------------------------------- */

/** The typing-test convention: one "word" is five characters, whatever they are. */
const CHARS_PER_WORD = 5;

/** Sliding window. Long enough to be steady, short enough to feel immediate. */
const RATE_WINDOW_MS = 4000;

/** How often the rate is recomputed. Also how fast it decays once you stop. */
const RATE_TICK_MS = 120;

/** A single edit larger than this is a paste or a template, not typing. */
const MAX_BURST_CHARS = 12;

/** Leave the streak below the threshold you entered it at, so the boundary
    does not chatter when you hover right on it. */
const STREAK_EXIT_RATIO = 0.85;

/** Throb periods, slowest to fastest. Quantised on purpose: animation-duration
    cannot be interpolated, so a continuously-varying tempo visibly stutters
    every time it changes. Four discrete gears read as deliberate instead. */
const TEMPO_STEPS = [1.15, 0.92, 0.72, 0.55];

const DEFAULTS = {
	enabled: true,

	// Colour
	palette: "spearhead",
	customColors: "#ff6ba8, #b06bff, #5b7cff, #38c8e8, #57e0a8, #d8e06a",
	followTheme: true,

	// Geometry
	scope: "window", // "window" | "pane"
	ringWidth: 1.5,
	bloomReach: 11,
	radius: 10,

	// Intensity
	idleLevel: 0.4,
	activeLevel: 1,
	speed: 24,

	// Reactions
	typingMode: "streak", // "off" | "nudge" | "streak"
	typingDecay: 1400, // nudge mode only
	streakThreshold: 80, // wpm at which the throb starts
	streakSpan: 60, // wpm above the threshold that counts as "flat out"
	streakBleed: true, // let colour seep inward as you speed up
	bleedMax: 32, // how deep, in %, at flat out
	showWpm: true,
	pulseOnFileOpen: false,
	respectReducedMotion: true,
};

/* ---------------------------------------------------------------------------
   TypingRate

   A words-per-minute meter that never sees what you type.

   The only thing fed into it is the *length* of the document — one integer,
   read from CodeMirror's state. The difference between successive lengths is
   how many characters an edit added or removed; five of those make a "word",
   which is the same definition every typing test uses. No key handler is
   registered anywhere in this plugin, so key identity is not merely discarded,
   it is never observed. Nothing here is written to disk or sent anywhere: the
   samples are a few dozen {timestamp, count} pairs that age out after four
   seconds and vanish entirely when the plugin unloads.

   Deletions count. Backspacing over a typo is still typing, and a meter that
   rewarded you for never correcting yourself would be measuring the wrong
   thing.
   -------------------------------------------------------------------------- */

class TypingRate {
	constructor() {
		this.samples = [];
		this.lastLength = null;
	}

	/** Forget the current document — call when switching files, so the jump
	    from one document's length to another's is not counted as typing. */
	rebase(length) {
		this.lastLength = typeof length === "number" ? length : null;
	}

	reset() {
		this.samples.length = 0;
		this.lastLength = null;
	}

	/** Record one edit, given only the document's new length.
	    `now` is injectable so the meter can be tested against a fake clock. */
	observe(length, now) {
		if (this.lastLength === null) {
			this.lastLength = length;
			return;
		}
		// Clamp rather than discard: a paste should not read as 400 wpm, but a
		// multi-character IME commit or an autocomplete is still real input.
		const delta = Math.min(
			Math.abs(length - this.lastLength),
			MAX_BURST_CHARS
		);
		this.lastLength = length;
		if (delta > 0) {
			this.samples.push({ t: now === undefined ? Date.now() : now, n: delta });
		}
	}

	/** Words per minute over the trailing window. Decays to 0 on its own once
	    the samples age out, which is what makes the effect stop when you do. */
	wpm(now) {
		const cutoff = now - RATE_WINDOW_MS;
		while (this.samples.length && this.samples[0].t < cutoff) {
			this.samples.shift();
		}
		if (!this.samples.length) return 0;

		let chars = 0;
		for (const s of this.samples) chars += s.n;

		// Measure over the span actually covered by samples, floored so that
		// the first keystroke of a burst cannot divide by ~0 and read as 900.
		const span = Math.max(1200, now - this.samples[0].t);
		return chars / CHARS_PER_WORD / (span / 60000);
	}
}

class ParaRaidPlugin extends Plugin {
	async onload() {
		await this.loadSettings();

		this.frame = null;
		this.decayTimer = null;
		this.pulseTimer = null;
		this.sustained = false; // hold at full until told otherwise
		this.rafHandle = null;

		this.rate = new TypingRate();
		this.wpm = 0;
		this.streaking = false;
		this.tempoStep = -1;
		this.shownWpm = null;
		this.lastEditor = null;

		this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
		this.onMotionChange = () => this.applySettings();
		this.motionQuery.addEventListener("change", this.onMotionChange);

		this.build();
		this.applySettings();
		this.registerReactions();
		this.registerCommands();

		this.registerInterval(
			window.setInterval(() => this.tickRate(), RATE_TICK_MS)
		);

		this.addSettingTab(new ParaRaidSettingTab(this.app, this));

		// Public trigger for anything that cannot reach the plugin object:
		//   window.dispatchEvent(new CustomEvent("para-raid", {
		//       detail: { action: "pulse", ms: 900 }
		//   }));
		this.onExternal = (evt) => {
			const d = (evt && evt.detail) || {};
			if (d.action === "pulse") this.pulse(d.ms);
			else if (d.action === "on") this.setSustained(true);
			else if (d.action === "off") this.setSustained(false);
		};
		window.addEventListener("para-raid", this.onExternal);
	}

	onunload() {
		window.removeEventListener("para-raid", this.onExternal);
		this.motionQuery.removeEventListener("change", this.onMotionChange);
		window.clearTimeout(this.decayTimer);
		window.clearTimeout(this.pulseTimer);
		if (this.rafHandle) cancelAnimationFrame(this.rafHandle);
		if (this.paneObserver) this.paneObserver.disconnect();
		this.rate.reset();
		if (this.frame) this.frame.remove();
		document.body.classList.remove("praid-active");
	}

	async loadSettings() {
		const data = await this.loadData();
		this.settings = Object.assign({}, DEFAULTS, data);

		// `reactToTyping` became the three-way `typingMode` — carry the old
		// choice across rather than silently switching behaviour under anyone.
		if (data && data.typingMode === undefined && "reactToTyping" in data) {
			this.settings.typingMode = data.reactToTyping ? "nudge" : "off";
		}
		delete this.settings.reactToTyping;
	}

	/* ----------------------------------------------------------------------
	   DOM
	   Two stacked layers: a soft bloom masked to fade inward from the edges,
	   and a crisp hairline masked with the padding-box XOR. Separating them
	   means each can rotate at its own speed, which is what stops the colour
	   from looking like a wheel.
	   ---------------------------------------------------------------------- */

	build() {
		this.frame = document.createElement("div");
		this.frame.addClass("praid-frame");
		this.frame.setAttribute("aria-hidden", "true");

		this.bloom = this.frame.createDiv({ cls: "praid-layer praid-bloom" });
		this.edge = this.frame.createDiv({ cls: "praid-layer praid-edge" });

		document.body.appendChild(this.frame);
		document.body.addClass("praid-active");

		this.wpmEl = this.addStatusBarItem();
		this.wpmEl.addClass("praid-wpm");
	}

	/* ----------------------------------------------------------------------
	   Settings -> CSS custom properties
	   All the visual work happens in styles.css; this only publishes values.
	   ---------------------------------------------------------------------- */

	colors() {
		const fallback = this.resolvedPalette();
		if (this.settings.followTheme) {
			// Defer to the theme's contract, but give every stop its own
			// fallback: one unresolved var invalidates the whole custom
			// property and the gradient disappears entirely.
			return fallback.map((hex, i) => `var(--iri-rainbow-${i + 1}, ${hex})`);
		}
		return fallback;
	}

	resolvedPalette() {
		if (this.settings.palette === "custom") {
			const parsed = this.settings.customColors
				.split(",")
				.map((s) => s.trim())
				.filter(Boolean);
			if (parsed.length >= 2) return parsed;
		}
		return PALETTES[this.settings.palette] || PALETTES.spearhead;
	}

	applySettings() {
		const s = this.settings;
		const root = this.frame;
		if (!root) return;

		const stops = this.colors();
		// Repeat the first stop so the conic gradient closes seamlessly.
		root.style.setProperty("--praid-stops", stops.concat(stops[0]).join(", "));

		root.style.setProperty("--praid-ring-width", `${s.ringWidth}px`);
		root.style.setProperty("--praid-radius", `${s.radius}px`);
		root.style.setProperty("--praid-speed", `${s.speed}s`);
		this.resetBleed();

		const still = s.respectReducedMotion && this.motionQuery.matches;
		root.toggleClass("praid-still", still);
		root.toggleClass("praid-pane", s.scope === "pane");

		document.body.toggleClass("praid-active", s.enabled);
		root.toggleClass("praid-off", !s.enabled);

		if (s.scope === "pane") this.watchPane();
		else this.unwatchPane();

		if (s.typingMode !== "streak") this.endStreak();
		if (this.wpmEl) this.wpmEl.toggleClass("praid-hidden", !s.showWpm);
		this.shownWpm = null;

		this.setLevel(this.sustained ? s.activeLevel : s.idleLevel);
	}

	setLevel(level) {
		if (!this.frame) return;
		const clamped = Math.max(0, Math.min(1, level));
		this.frame.style.setProperty("--praid-level", String(clamped));
	}

	/** Return the bleed to its resting depth. The CSS transition on the
	    registered --praid-bloom-reach property eases it back on its own. */
	resetBleed() {
		if (!this.frame) return;
		this.frame.style.setProperty(
			"--praid-bloom-reach",
			`${this.settings.bloomReach}%`
		);
	}

	/* ----------------------------------------------------------------------
	   Typing speed
	   ---------------------------------------------------------------------- */

	/** The document's LENGTH — an integer. Character data is never touched,
	    which is what keeps this a rate meter rather than a key logger. */
	docLength(editor) {
		const cm = editor && editor.cm;
		if (cm && cm.state && cm.state.doc) return cm.state.doc.length;
		// Older editor internals: fall back to the public API. The string is
		// measured and dropped on the same line; nothing inspects it.
		return editor && editor.getValue ? editor.getValue().length : null;
	}

	onEdit(editor) {
		if (this.settings.typingMode === "off") return;

		const length = this.docLength(editor);
		if (length === null) return;

		// Switching documents changes the length by an arbitrary amount that
		// has nothing to do with how fast anyone is typing.
		if (editor !== this.lastEditor) {
			this.lastEditor = editor;
			this.rate.rebase(length);
			return;
		}

		this.rate.observe(length);
		if (this.settings.typingMode === "nudge") this.nudge();
	}

	/** Runs on a fixed interval so the rate keeps falling after you stop —
	    an event-driven meter would freeze at your last reading forever. */
	tickRate() {
		if (!this.frame) return;

		const streakMode =
			this.settings.enabled && this.settings.typingMode === "streak";
		if (!streakMode && !this.settings.showWpm) return;

		this.wpm = this.rate.wpm(Date.now());
		this.renderWpm();
		if (!streakMode) return;

		const s = this.settings;
		const enter = s.streakThreshold;
		const exit = enter * STREAK_EXIT_RATIO;
		const streaking = this.streaking ? this.wpm >= exit : this.wpm >= enter;

		if (streaking !== this.streaking) {
			this.streaking = streaking;
			this.frame.toggleClass("praid-streaking", streaking);
		}

		if (!streaking) {
			this.endStreak();
			return;
		}

		// 0 at the threshold, 1 at flat out. Everything below is driven off it.
		const t = Math.max(
			0,
			Math.min(1, (this.wpm - enter) / Math.max(1, s.streakSpan))
		);

		// Brightness starts most of the way up the moment the streak begins,
		// so crossing the threshold registers as an event rather than a fade.
		this.setLevel(s.idleLevel + (s.activeLevel - s.idleLevel) * (0.6 + 0.4 * t));

		if (s.streakBleed) {
			const reach = s.bloomReach + (s.bleedMax - s.bloomReach) * t;
			this.frame.style.setProperty("--praid-bloom-reach", `${reach}%`);
		}

		this.setTempo(Math.min(TEMPO_STEPS.length - 1, Math.floor(t * TEMPO_STEPS.length)));
	}

	endStreak() {
		if (!this.frame) return;
		this.streaking = false;
		this.frame.removeClass("praid-streaking");
		this.setTempo(-1);
		this.resetBleed();
		this.settle();
	}

	/** Quantised — see TEMPO_STEPS. */
	setTempo(step) {
		if (step === this.tempoStep) return;
		this.tempoStep = step;
		if (step < 0) this.frame.style.removeProperty("--praid-throb-period");
		else this.frame.style.setProperty("--praid-throb-period", `${TEMPO_STEPS[step]}s`);
	}

	renderWpm() {
		if (!this.wpmEl || !this.settings.showWpm) return;
		const value = this.wpm >= 1 ? Math.round(this.wpm) : 0;
		if (value === this.shownWpm) return; // 8 ticks a second; only touch the DOM on change
		this.shownWpm = value;
		this.wpmEl.setText(value ? `${value} wpm` : "");
	}

	/* ----------------------------------------------------------------------
	   Other behaviour
	   ---------------------------------------------------------------------- */

	/** Flare to full, then settle back to idle. */
	pulse(ms) {
		if (!this.settings.enabled) return;
		const duration = typeof ms === "number" && ms > 0 ? ms : 900;
		window.clearTimeout(this.pulseTimer);
		this.frame.addClass("praid-pulsing");
		this.setLevel(1);
		this.pulseTimer = window.setTimeout(() => {
			this.frame.removeClass("praid-pulsing");
			this.settle();
		}, duration);
	}

	/** Hold at working intensity — for "the model is thinking" style states. */
	setSustained(on) {
		this.sustained = !!on;
		this.frame.toggleClass("praid-sustained", this.sustained);
		this.settle();
	}

	/** Brief lift while the user is typing, decaying once they stop. */
	nudge() {
		this.setLevel(this.settings.activeLevel);
		window.clearTimeout(this.decayTimer);
		this.decayTimer = window.setTimeout(
			() => this.settle(),
			this.settings.typingDecay
		);
	}

	/** Return to whatever the resting level currently is. */
	settle() {
		this.setLevel(
			this.sustained ? this.settings.activeLevel : this.settings.idleLevel
		);
	}

	registerReactions() {
		this.registerEvent(
			this.app.workspace.on("editor-change", (editor) => this.onEdit(editor))
		);

		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.rate.reset();
				this.lastEditor = null;
				if (this.settings.pulseOnFileOpen) this.pulse(700);
			})
		);

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				if (this.settings.scope === "pane") this.positionPane();
			})
		);

		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				if (this.settings.scope === "pane") this.positionPane();
			})
		);

		this.registerDomEvent(window, "resize", () => {
			if (this.settings.scope === "pane") this.positionPane();
		});
	}

	registerCommands() {
		this.addCommand({
			id: "toggle",
			name: "Toggle the glow",
			callback: async () => {
				this.settings.enabled = !this.settings.enabled;
				await this.saveSettings();
				new Notice(
					`Para-RAID ${this.settings.enabled ? "resonating" : "silent"}`
				);
			},
		});

		this.addCommand({
			id: "pulse",
			name: "Pulse once",
			callback: () => this.pulse(900),
		});

		this.addCommand({
			id: "toggle-sustained",
			name: "Toggle sustained resonance",
			callback: () => this.setSustained(!this.sustained),
		});

		this.addCommand({
			id: "toggle-wpm",
			name: "Toggle the words-per-minute readout",
			callback: async () => {
				this.settings.showWpm = !this.settings.showWpm;
				await this.saveSettings();
			},
		});
	}

	/* ----------------------------------------------------------------------
	   Pane scope
	   Drawing around one pane means tracking a moving rectangle. Obsidian's
	   layout events cover most of it; a ResizeObserver catches sidebar drags
	   and split resizes, which fire no workspace event at all.
	   ---------------------------------------------------------------------- */

	watchPane() {
		if (this.paneObserver) return;
		this.paneObserver = new ResizeObserver(() => this.positionPane());
		const container = document.querySelector(".workspace");
		if (container) this.paneObserver.observe(container);
		this.positionPane();
	}

	unwatchPane() {
		if (this.paneObserver) {
			this.paneObserver.disconnect();
			this.paneObserver = null;
		}
		if (!this.frame) return;
		for (const prop of ["left", "top", "width", "height"]) {
			this.frame.style.removeProperty(prop);
		}
	}

	positionPane() {
		if (this.rafHandle) cancelAnimationFrame(this.rafHandle);
		this.rafHandle = requestAnimationFrame(() => {
			this.rafHandle = null;
			if (!this.frame || this.settings.scope !== "pane") return;
			const leaf = document.querySelector(
				".workspace-leaf.mod-active .view-content"
			);
			if (!leaf) return;
			const r = leaf.getBoundingClientRect();
			this.frame.style.left = `${r.left}px`;
			this.frame.style.top = `${r.top}px`;
			this.frame.style.width = `${r.width}px`;
			this.frame.style.height = `${r.height}px`;
		});
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.applySettings();
	}
}

/* ---------------------------------------------------------------------------
   Settings tab
   -------------------------------------------------------------------------- */

class ParaRaidSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();

		const s = this.plugin.settings;
		const save = () => this.plugin.saveSettings();

		new Setting(containerEl)
			.setName("Enable")
			.setDesc("Draw the glow at all.")
			.addToggle((t) =>
				t.setValue(s.enabled).onChange(async (v) => {
					s.enabled = v;
					await save();
				})
			);

		new Setting(containerEl)
			.setName("Preview")
			.setDesc("Fire a pulse so you can see the current settings move.")
			.addButton((b) =>
				b.setButtonText("Pulse").onClick(() => this.plugin.pulse(1200))
			);

		/* --- colour ------------------------------------------------------- */
		new Setting(containerEl).setName("Colour").setHeading();

		new Setting(containerEl)
			.setName("Follow the active theme")
			.setDesc(
				"Use the theme's --iri-rainbow-1..6 variables when it defines them. " +
					"Spearhead does; most themes do not, in which case the palette below is used."
			)
			.addToggle((t) =>
				t.setValue(s.followTheme).onChange(async (v) => {
					s.followTheme = v;
					await save();
				})
			);

		new Setting(containerEl).setName("Palette").addDropdown((d) => {
			d.addOption("spearhead", "Spearhead");
			d.addOption("siri", "Siri");
			d.addOption("ice", "Ice");
			d.addOption("gold", "Gold");
			d.addOption("ember", "Ember");
			d.addOption("custom", "Custom");
			d.setValue(s.palette).onChange(async (v) => {
				s.palette = v;
				await save();
				this.display();
			});
		});

		if (s.palette === "custom") {
			new Setting(containerEl)
				.setName("Custom colours")
				.setDesc("Comma-separated CSS colours, in gradient order.")
				.addTextArea((t) =>
					t.setValue(s.customColors).onChange(async (v) => {
						s.customColors = v;
						await save();
					})
				);
		}

		/* --- shape -------------------------------------------------------- */
		new Setting(containerEl).setName("Shape").setHeading();

		new Setting(containerEl)
			.setName("Scope")
			.setDesc("Ring the whole window, or just the pane you are working in.")
			.addDropdown((d) => {
				d.addOption("window", "Whole window");
				d.addOption("pane", "Active pane");
				d.setValue(s.scope).onChange(async (v) => {
					s.scope = v;
					await save();
				});
			});

		this.slider(containerEl, "Ring thickness", "ringWidth", 0, 8, 0.5, "In pixels.");
		this.slider(
			containerEl,
			"Resting bleed",
			"bloomReach",
			2,
			40,
			1,
			"How far colour reaches inward from the edge when nothing is happening, as a percentage."
		);
		this.slider(containerEl, "Corner radius", "radius", 0, 32, 1, "In pixels.");

		/* --- intensity ---------------------------------------------------- */
		new Setting(containerEl).setName("Intensity").setHeading();

		this.slider(containerEl, "Resting brightness", "idleLevel", 0, 1, 0.05);
		this.slider(containerEl, "Working brightness", "activeLevel", 0, 1, 0.05);
		this.slider(containerEl, "Rotation period", "speed", 4, 120, 1, "In seconds.");

		/* --- typing ------------------------------------------------------- */
		new Setting(containerEl).setName("Typing").setHeading();

		new Setting(containerEl)
			.setName("React to typing")
			.setDesc(
				"Streak mode measures your speed and throbs while you are above the threshold, " +
					"stopping when you stop. It counts the document's length, never your keystrokes."
			)
			.addDropdown((d) => {
				d.addOption("off", "Don't react");
				d.addOption("nudge", "Brighten while typing");
				d.addOption("streak", "Throb above a speed");
				d.setValue(s.typingMode).onChange(async (v) => {
					s.typingMode = v;
					await save();
					this.display();
				});
			});

		if (s.typingMode === "nudge") {
			this.slider(
				containerEl,
				"Decay",
				"typingDecay",
				200,
				5000,
				100,
				"How long after your last keystroke the glow settles, in milliseconds."
			);
		}

		if (s.typingMode === "streak") {
			this.slider(
				containerEl,
				"Threshold",
				"streakThreshold",
				20,
				200,
				5,
				"Words per minute at which the throb starts. Turn on the readout below to find yours."
			);
			this.slider(
				containerEl,
				"Speed range",
				"streakSpan",
				20,
				120,
				5,
				"How many words per minute above the threshold counts as flat out — where the effect maxes out."
			);

			new Setting(containerEl)
				.setName("Bleed colour inward with speed")
				.setDesc(
					"Let the colour seep further toward the middle of the screen the faster you go. " +
						"Turn this off to keep the throb but hold the edge where it is."
				)
				.addToggle((t) =>
					t.setValue(s.streakBleed).onChange(async (v) => {
						s.streakBleed = v;
						await save();
						this.display();
					})
				);

			if (s.streakBleed) {
				this.slider(
					containerEl,
					"Maximum bleed",
					"bleedMax",
					12,
					50,
					1,
					"How far inward the colour reaches at flat out, as a percentage of the window."
				);
			}
		}

		new Setting(containerEl)
			.setName("Show words per minute")
			.setDesc("A live readout in the status bar. Useful for picking a threshold.")
			.addToggle((t) =>
				t.setValue(s.showWpm).onChange(async (v) => {
					s.showWpm = v;
					await save();
				})
			);

		/* --- other -------------------------------------------------------- */
		new Setting(containerEl).setName("Other").setHeading();

		new Setting(containerEl)
			.setName("Pulse when a note opens")
			.addToggle((t) =>
				t.setValue(s.pulseOnFileOpen).onChange(async (v) => {
					s.pulseOnFileOpen = v;
					await save();
				})
			);

		new Setting(containerEl)
			.setName("Respect reduced motion")
			.setDesc(
				"When your OS asks for reduced motion, hold the gradient still instead of rotating " +
					"or throbbing. Brightness and bleed still respond."
			)
			.addToggle((t) =>
				t.setValue(s.respectReducedMotion).onChange(async (v) => {
					s.respectReducedMotion = v;
					await save();
				})
			);
	}

	slider(containerEl, name, key, min, max, step, desc) {
		const s = this.plugin.settings;
		const setting = new Setting(containerEl).setName(name);
		if (desc) setting.setDesc(desc);
		setting.addSlider((sl) =>
			sl
				.setLimits(min, max, step)
				.setValue(s[key])
				.setDynamicTooltip()
				.onChange(async (v) => {
					s[key] = v;
					await this.plugin.saveSettings();
				})
		);
	}
}

module.exports = ParaRaidPlugin;
module.exports.TypingRate = TypingRate;

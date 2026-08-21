"use strict";

/* ============================================================================
   PARA-RAID
   An iridescent glow around the workspace that reacts to what you are doing —
   the Apple-Intelligence edge effect, wired to Obsidian's event stream.

   Written as plain CommonJS on purpose. No build step, no node_modules: edit
   this file, hit "Reload app without saving", see the change. If you outgrow
   that, see README.md for the TypeScript migration path.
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
	reactToTyping: true,
	typingDecay: 1400,
	pulseOnFileOpen: false,
	respectReducedMotion: true,
};

class ParaRaidPlugin extends Plugin {
	async onload() {
		this.settings = Object.assign({}, DEFAULTS, await this.loadData());

		this.frame = null;
		this.decayTimer = null;
		this.pulseTimer = null;
		this.sustained = false; // "thinking" mode: hold at full until told otherwise
		this.rafHandle = null;

		this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
		this.onMotionChange = () => this.applySettings();
		this.motionQuery.addEventListener("change", this.onMotionChange);

		this.build();
		this.applySettings();
		this.registerReactions();
		this.registerCommands();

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
		if (this.frame) this.frame.remove();
		document.body.classList.remove("praid-active");
	}

	/* ----------------------------------------------------------------------
	   DOM
	   Two stacked layers, same trick as the theme's CSS-only ring: a soft
	   bloom masked to fade inward from the edges, and a crisp hairline masked
	   with the padding-box XOR. Separating them means each can rotate at its
	   own speed, which is what stops the colour from looking like a wheel.
	   ---------------------------------------------------------------------- */

	build() {
		this.frame = document.createElement("div");
		this.frame.addClass("praid-frame");
		this.frame.setAttribute("aria-hidden", "true");

		this.bloom = this.frame.createDiv({ cls: "praid-layer praid-bloom" });
		this.edge = this.frame.createDiv({ cls: "praid-layer praid-edge" });

		document.body.appendChild(this.frame);
		document.body.addClass("praid-active");
	}

	/* ----------------------------------------------------------------------
	   Settings -> CSS custom properties
	   All the visual work happens in styles.css; this only publishes values.
	   ---------------------------------------------------------------------- */

	colors() {
		if (this.settings.followTheme) {
			// Defer to the theme's contract, falling back per-stop to the
			// chosen palette if the active theme does not define it.
			const fallback = this.resolvedPalette();
			return fallback.map(
				(hex, i) => `var(--iri-rainbow-${i + 1}, ${hex})`
			);
		}
		return this.resolvedPalette();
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
		root.style.setProperty(
			"--praid-stops",
			stops.concat(stops[0]).join(", ")
		);

		root.style.setProperty("--praid-ring-width", `${s.ringWidth}px`);
		root.style.setProperty("--praid-bloom-reach", `${s.bloomReach}%`);
		root.style.setProperty("--praid-radius", `${s.radius}px`);
		root.style.setProperty("--praid-speed", `${s.speed}s`);

		const still = s.respectReducedMotion && this.motionQuery.matches;
		root.toggleClass("praid-still", still);
		root.toggleClass("praid-pane", s.scope === "pane");

		document.body.toggleClass("praid-active", s.enabled);
		root.toggleClass("praid-off", !s.enabled);

		if (s.scope === "pane") this.watchPane();
		else this.unwatchPane();

		this.setLevel(this.sustained ? s.activeLevel : s.idleLevel);
	}

	setLevel(level) {
		if (!this.frame) return;
		const clamped = Math.max(0, Math.min(1, level));
		this.frame.style.setProperty("--praid-level", String(clamped));
	}

	/* ----------------------------------------------------------------------
	   Behaviour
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
		if (!this.settings.enabled || !this.settings.reactToTyping) return;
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
			this.app.workspace.on("editor-change", () => this.nudge())
		);

		this.registerEvent(
			this.app.workspace.on("file-open", () => {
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

		new Setting(containerEl)
			.setName("Palette")
			.addDropdown((d) => {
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

		this.slider(containerEl, "Ring thickness", "ringWidth", 0, 8, 0.5, "px");
		this.slider(containerEl, "Bloom reach", "bloomReach", 2, 40, 1, "%");
		this.slider(containerEl, "Corner radius", "radius", 0, 32, 1, "px");

		/* --- intensity ---------------------------------------------------- */
		new Setting(containerEl).setName("Intensity").setHeading();

		this.slider(containerEl, "Resting brightness", "idleLevel", 0, 1, 0.05, "");
		this.slider(containerEl, "Working brightness", "activeLevel", 0, 1, 0.05, "");
		this.slider(containerEl, "Rotation period", "speed", 4, 120, 1, "s");

		/* --- reactions ---------------------------------------------------- */
		new Setting(containerEl).setName("Reactions").setHeading();

		new Setting(containerEl)
			.setName("React to typing")
			.setDesc("Lift to working brightness while you type, then decay.")
			.addToggle((t) =>
				t.setValue(s.reactToTyping).onChange(async (v) => {
					s.reactToTyping = v;
					await save();
				})
			);

		this.slider(containerEl, "Typing decay", "typingDecay", 200, 5000, 100, "ms");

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
				"When your OS asks for reduced motion, hold the gradient still instead of rotating it."
			)
			.addToggle((t) =>
				t.setValue(s.respectReducedMotion).onChange(async (v) => {
					s.respectReducedMotion = v;
					await save();
				})
			);
	}

	slider(containerEl, name, key, min, max, step, unit) {
		const s = this.plugin.settings;
		new Setting(containerEl).setName(name).addSlider((sl) =>
			sl
				.setLimits(min, max, step)
				.setValue(s[key])
				.setDynamicTooltip()
				.onChange(async (v) => {
					s[key] = v;
					await this.plugin.saveSettings();
				})
		);
		if (unit) {
			// Obsidian's dynamic tooltip shows the raw number; the unit lives
			// in the description so the value is never ambiguous.
			const el = containerEl.lastElementChild;
			const desc = el && el.querySelector(".setting-item-description");
			if (desc) desc.setText(`in ${unit}`);
			else if (el) {
				const info = el.querySelector(".setting-item-info");
				if (info) info.createDiv({ cls: "setting-item-description", text: `in ${unit}` });
			}
		}
	}
}

module.exports = ParaRaidPlugin;

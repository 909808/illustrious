"use strict";

/* ============================================================================
   Tests for TypingRate — the words-per-minute meter in main.js.

   Run with:  node plugin/rate.test.js

   No framework and no dependencies, in keeping with the plugin itself. The
   meter takes an injectable clock, so a whole minute of typing is simulated in
   microseconds and the results are exact rather than flaky.
   ========================================================================== */

/* main.js requires "obsidian", which only exists inside the app. Hand it a
   stub so the pure logic can be exercised in node. */
const Module = require("module");
const realLoad = Module._load;
Module._load = function (request, ...rest) {
	if (request === "obsidian") {
		return {
			Plugin: class {},
			PluginSettingTab: class {},
			Setting: class {},
			Notice: class {},
		};
	}
	return realLoad.call(this, request, ...rest);
};

const { TypingRate } = require("./main.js");

let pass = 0;
let fail = 0;

function check(name, got, want, tol) {
	const ok = tol === undefined ? got === want : Math.abs(got - want) <= tol;
	const detail = ok
		? ""
		: `  got ${got}, want ${want}${tol !== undefined ? ` +/- ${tol}` : ""}`;
	console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail}`);
	ok ? pass++ : fail++;
}

/** Type at a target rate, one character at a time, on a fake clock.
    A "word" is five characters, so `wpm * 5` characters per minute. */
function typeAt(rate, wpm, seconds, t0, startLen) {
	const cps = (wpm * 5) / 60;
	const gap = 1000 / cps;
	let len = startLen;
	let t = t0;
	const n = Math.floor(seconds * cps);
	for (let i = 0; i < n; i++) {
		t += gap;
		len += 1;
		rate.observe(len, t);
	}
	return { t, len };
}

/* --- the meter reads back what was typed --------------------------------- */

for (const target of [40, 80, 120, 160]) {
	const r = new TypingRate();
	r.observe(0, 0);
	const { t } = typeAt(r, target, 6, 0, 0);
	check(`steady ${target} wpm reads ${target}`, Math.round(r.wpm(t)), target, 4);
}

/* --- and stops when you do ------------------------------------------------ */

{
	const r = new TypingRate();
	r.observe(0, 0);
	const { t } = typeAt(r, 100, 6, 0, 0);
	check("while typing, reads high", Math.round(r.wpm(t)) > 90, true);
	check("1s after stopping, falling", r.wpm(t + 1000) < r.wpm(t), true);
	check("once the window empties, zero", r.wpm(t + 4100), 0);
}

/* --- things that are not typing ------------------------------------------ */

{
	// A paste arrives as one enormous edit. Clamped, not counted as 6000 wpm.
	const r = new TypingRate();
	r.observe(0, 0);
	r.observe(3000, 100);
	check("a 3000-character paste is clamped", r.wpm(200) < 130, true);
}

{
	// Opening another note changes the length by an arbitrary amount.
	const r = new TypingRate();
	r.observe(0, 0);
	typeAt(r, 100, 5, 0, 0);
	r.reset();
	r.rebase(99999);
	r.observe(99999, 6000);
	check("switching files reads 0", r.wpm(6000), 0);
}

/* --- edge cases ----------------------------------------------------------- */

{
	// Backspacing over a typo is still typing. A meter that only counted
	// insertions would reward never correcting yourself.
	const r = new TypingRate();
	r.observe(100, 0);
	let len = 100;
	let t = 0;
	for (let i = 0; i < 40; i++) {
		t += 120;
		len -= 1;
		r.observe(len, t);
	}
	check("deleting registers as typing", r.wpm(t) > 40, true);
}

{
	// One keystroke over ~0ms must not divide by nothing and read as 900.
	const r = new TypingRate();
	r.observe(0, 0);
	r.observe(1, 10);
	check("a single keystroke does not spike", r.wpm(12) < 20, true);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Maximum safety: turns off the parts of the browser most used in attacks on
 * web pages: the JavaScript JIT compilers, WebGL, and optionally WebAssembly
 * and downloadable fonts. Pages get slower and some stop working.
 *
 * Applied on the default branch, so turning it off gives Firefox's own values
 * back. TwoToned's own pages and the browser itself keep the JIT
 * (javascript.options.jit_trustedprincipals), so TwoToned stays fast.
 *
 * The JIT settings are read when a process starts: TwoTonedStartup runs this
 * before the first window, so pages get them from the start. Changing it later
 * applies to new pages' processes; a restart applies it to every tab.
 *
 * "Private windows and burner tabs" runs just those pages in processes with
 * the JIT off entirely, which also turns off WebAssembly (Firefox's own
 * JIT-off processes, made for an enterprise policy). They get no WebGL, and
 * no downloaded fonts if chosen. That's patches/0018, which reads the
 * isolated prefs below. Pages pick it up when the tab opens another page
 * (a reload keeps its process), without a restart. "Everywhere" does the same for
 * private windows and burner tabs too.
 *
 * "Sites you haven't trusted" does the same for every site you haven't
 * trusted, in any window (patches/0019, which checks TwoTonedSites' trusted
 * permission). Trusted sites run normally, except in private windows and
 * burner tabs. Trusting or untrusting a site applies when a page on it is
 * next opened.
 */

export const MAX_SAFETY_PREFS = {
  mode: "twotoned.maxSafety.mode", // "off", "private", "untrusted" or "everywhere"
  wasm: "twotoned.maxSafety.blockWasm", // also turn off WebAssembly
  fonts: "twotoned.maxSafety.blockFonts", // also turn off fonts that sites download
};
export const MAX_SAFETY_TOPIC = "twotoned-max-safety-changed";
export const MAX_SAFETY_MODES = ["off", "private", "untrusted", "everywhere"];

// Read by patches/0018 for private windows and burner tabs.
const ISOLATED = "twotoned.maxSafety.isolated";
const ISOLATED_FONTS = "twotoned.maxSafety.isolatedBlockFonts";
// Read by patches/0019: also sites you haven't trusted.
const UNTRUSTED = "twotoned.maxSafety.untrusted";

const JIT = {
  "javascript.options.baselinejit": false,
  "javascript.options.ion": false,
  "javascript.options.native_regexp": false,
  "javascript.options.wasm_optimizingjit": false,
  // Keep the JIT for the browser's own code.
  "javascript.options.jit_trustedprincipals": true,
  "webgl.disabled": true,
};
const WASM = {
  "javascript.options.wasm": false,
  "javascript.options.wasm_baselinejit": false,
};
const FONTS = {
  "gfx.downloadable_fonts.enabled": false,
  "gfx.font_rendering.opentype_svg.enabled": false,
};
const ALL = { ...JIT, ...WASM, ...FONTS };
// Read when a process starts, so a change needs a restart for open tabs.
const AT_START = new Set([
  "javascript.options.baselinejit",
  "javascript.options.ion",
  "javascript.options.native_regexp",
  "javascript.options.jit_trustedprincipals",
]);

function readBool(branch, name) {
  return branch.getPrefType(name) == branch.PREF_BOOL ? branch.getBoolPref(name) : undefined;
}

export const TwoTonedMaxSafety = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    // Firefox's own values, from before TwoToned changed anything.
    let defaults = Services.prefs.getDefaultBranch("");
    this._firefox = {};
    for (let name of Object.keys(ALL)) {
      // jit_trustedprincipals has no default: Firefox reads a missing value as false.
      this._firefox[name] = readBool(defaults, name) ?? (name == "javascript.options.jit_trustedprincipals" ? false : undefined);
    }
    this._apply();
    this._atStart = this._startValues();
    for (let pref of Object.values(MAX_SAFETY_PREFS)) {
      Services.prefs.addObserver(pref, () => this._apply());
    }
  },

  /**
   * "off", "private" (private windows and burner tabs), "untrusted" (those,
   * and sites you haven't trusted) or "everywhere".
   */
  get mode() {
    let mode = Services.prefs.getStringPref(MAX_SAFETY_PREFS.mode, "off");
    return MAX_SAFETY_MODES.includes(mode) ? mode : "off";
  },

  /** On in some or all tabs. */
  get on() {
    return this.mode != "off";
  },

  get everywhere() {
    return this.mode == "everywhere";
  },

  /**
   * Whether it applies to a page: in a private window or burner tab, or on a
   * site that isn't trusted (null for pages that aren't websites).
   */
  appliesTo({ privateOrBurner = false, trusted = null } = {}) {
    switch (this.mode) {
      case "everywhere":
        return true;
      case "untrusted":
        return privateOrBurner || trusted === false;
      case "private":
        return privateOrBurner;
    }
    return false;
  },

  /** The settings this choice wants, with Firefox's values for the rest. */
  wanted() {
    let want = { ...this._firefox };
    if (this.everywhere) {
      Object.assign(want, JIT);
      if (Services.prefs.getBoolPref(MAX_SAFETY_PREFS.wasm, false)) {
        Object.assign(want, WASM);
      }
      if (Services.prefs.getBoolPref(MAX_SAFETY_PREFS.fonts, false)) {
        Object.assign(want, FONTS);
      }
    }
    return want;
  },

  _apply() {
    let defaults = Services.prefs.getDefaultBranch("");
    for (let [name, value] of Object.entries(this.wanted())) {
      if (value === undefined) {
        continue; // not in this version of Firefox
      }
      if (readBool(defaults, name) !== value) {
        defaults.setBoolPref(name, value);
      }
      // A value set by hand would win over Maximum safety.
      if (this.on && Services.prefs.prefHasUserValue(name)) {
        Services.prefs.clearUserPref(name);
      }
    }
    defaults.setBoolPref(ISOLATED, this.on);
    defaults.setBoolPref(UNTRUSTED, this.mode == "untrusted");
    defaults.setBoolPref(ISOLATED_FONTS, this.on && Services.prefs.getBoolPref(MAX_SAFETY_PREFS.fonts, false));
    Services.obs.notifyObservers(null, MAX_SAFETY_TOPIC);
  },

  _startValues() {
    return [...AT_START].map(name => Services.prefs.getBoolPref(name, false)).join();
  },

  /** True when open tabs still run with the settings from before a change. */
  get needsRestart() {
    return this._initialized && this._startValues() != this._atStart;
  },
};

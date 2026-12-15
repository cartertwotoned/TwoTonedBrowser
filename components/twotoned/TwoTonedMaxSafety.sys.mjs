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
 */

export const MAX_SAFETY_PREFS = {
  mode: "twotoned.maxSafety.mode", // "off" or "everywhere"
  wasm: "twotoned.maxSafety.blockWasm", // also turn off WebAssembly
  fonts: "twotoned.maxSafety.blockFonts", // also turn off fonts that sites download
};
export const MAX_SAFETY_TOPIC = "twotoned-max-safety-changed";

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

  get on() {
    return Services.prefs.getStringPref(MAX_SAFETY_PREFS.mode, "off") == "everywhere";
  },

  /** The settings this choice wants, with Firefox's values for the rest. */
  wanted() {
    let want = { ...this._firefox };
    if (this.on) {
      Object.assign(want, JIT);
      if (Services.prefs.getBoolPref(MAX_SAFETY_PREFS.wasm, true)) {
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

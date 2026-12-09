/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Accent colors and light/dark mode for the browser's own UI.
 *
 * The accent is applied with one user stylesheet, limited to chrome:// and
 * about: pages so websites never see it. It overrides Firefox's design-system
 * accent tokens plus the theme colors for the address bar and selected tab.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
});

export const PREFS = {
  color: "twotoned.accent.color",
  secondary: "twotoned.accent.secondary",
  twoTone: "twotoned.accent.twoTone",
  mode: "twotoned.theme.mode",
  glow: "twotoned.glow",
};

// How strong the two-color glow behind TwoToned's pages is.
export const GLOW_STRENGTH = { off: 0, subtle: 1, strong: 1.8 };

// Firefox's own pages (Settings, Add-ons, Passwords, error pages and more) in
// TwoToned's colors. Loaded once; it reads the accent from the sheet below.
const FIREFOX_PAGES_SHEET = "chrome://browser/content/twotoned/firefox-pages.css";
// TwoToned's font (Geist) in the browser's own windows and pages, never on websites.
const FONTS_SHEET = "chrome://browser/content/twotoned/fonts.css";

export const DEFAULTS = {
  color: "#1FB0E6",
  secondary: "#8B4FC9",
};

export const THEMES = {
  dark: "twotoned-dark@twotoned.com",
  light: "twotoned-light@twotoned.com",
};

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Returns a safe #rrggbb color, so prefs can never inject CSS. */
export function sanitizeColor(value, fallback) {
  return typeof value == "string" && HEX.test(value) ? value.toUpperCase() : fallback;
}

function channels(hex) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

/** Black or white, whichever reads better on the given color. */
export function textOn(hex) {
  let [r, g, b] = channels(hex).map(c => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  let luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? "#0B0C10" : "#FFFFFF";
}

function buildSheet(accent, secondary, twoTone, glow) {
  let [r, g, b] = channels(accent);
  let onAccent = textOn(accent);
  let tabBorder = twoTone
    ? `--tab-border-color-selected: ${accent} !important;
       --tab-border-color-selected-leading: ${accent} !important;
       --tab-border-color-selected-trailing: ${secondary} !important;
       --tab-border-color-accent: linear-gradient(96deg, ${accent} 20%, ${secondary} 80%) !important;`
    : `--tab-border-color-selected: ${accent} !important;
       --tab-border-color-selected-leading: ${accent} !important;
       --tab-border-color-selected-trailing: ${accent} !important;
       --tab-border-color-accent: ${accent} !important;`;
  return `
@-moz-document url-prefix("chrome://"), url-prefix("about:") {
  :root {
    --twotoned-accent: ${accent} !important;
    --twotoned-accent-secondary: ${secondary} !important;
    --twotoned-on-accent: ${onAccent} !important;
    --twotoned-glow-left: ${accent} !important;
    --twotoned-glow-right: ${twoTone ? secondary : accent} !important;
    --twotoned-glow: ${glow} !important;
    --color-accent-primary: ${accent} !important;
    --color-accent-primary-hover: color-mix(in srgb, ${accent} 85%, ${onAccent}) !important;
    --color-accent-primary-active: color-mix(in srgb, ${accent} 70%, ${onAccent}) !important;
    --color-accent-primary-selected: ${accent} !important;
    --button-background-color-primary: ${accent} !important;
    --button-background-color-primary-hover: color-mix(in srgb, ${accent} 85%, ${onAccent}) !important;
    --button-background-color-primary-active: color-mix(in srgb, ${accent} 70%, ${onAccent}) !important;
    --button-background-color-primary-selected: ${accent} !important;
    --button-text-color-primary: ${onAccent} !important;
    --button-text-color-primary-hover: ${onAccent} !important;
    --button-text-color-primary-active: ${onAccent} !important;
    --button-text-color-primary-selected: ${onAccent} !important;
    --focus-outline-color: ${accent} !important;
    --toolbar-field-border-color-focus: ${accent} !important;
    --toolbarbutton-icon-fill-attention: ${accent} !important;
    --lwt-toolbar-field-highlight: rgba(${r}, ${g}, ${b}, 0.35) !important;
    --lwt-tab-line-color: ${accent} !important;
    --tab-loading-fill: ${secondary} !important;
    ${tabBorder}
  }
}
@-moz-document url("chrome://browser/content/browser.xhtml") {
  #twotoned-menu-button {
    list-style-image: url("chrome://browser/content/twotoned/menu.svg");
  }
}
`;
}

export const TwoTonedAccent = {
  _sheetURI: null,
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this.applyAccent();
    this._loadFirefoxPagesSheet();
    for (let pref of [PREFS.color, PREFS.secondary, PREFS.twoTone, PREFS.glow]) {
      Services.prefs.addObserver(pref, () => this.applyAccent());
    }
    Services.prefs.addObserver(PREFS.mode, () => this.applyMode());
  },

  get accent() {
    return sanitizeColor(Services.prefs.getStringPref(PREFS.color, ""), DEFAULTS.color);
  },

  get secondary() {
    return sanitizeColor(Services.prefs.getStringPref(PREFS.secondary, ""), DEFAULTS.secondary);
  },

  get glow() {
    let value = Services.prefs.getStringPref(PREFS.glow, "subtle");
    // Only the known values, so a pref can never put anything else into the CSS.
    return Object.hasOwn(GLOW_STRENGTH, value) ? GLOW_STRENGTH[value] : GLOW_STRENGTH.subtle;
  },

  _loadFirefoxPagesSheet() {
    let sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
    for (let sheet of [FIREFOX_PAGES_SHEET, FONTS_SHEET]) {
      let uri = Services.io.newURI(sheet);
      if (!sss.sheetRegistered(uri, sss.USER_SHEET)) {
        sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
      }
    }
  },

  applyAccent() {
    let css = buildSheet(
      this.accent,
      this.secondary,
      Services.prefs.getBoolPref(PREFS.twoTone, true),
      this.glow
    );
    let sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(
      Ci.nsIStyleSheetService
    );
    let uri = Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
    // Register the new sheet before removing the old one to avoid a flash.
    sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
    if (this._sheetURI && sss.sheetRegistered(this._sheetURI, sss.USER_SHEET)) {
      sss.unregisterSheet(this._sheetURI, sss.USER_SHEET);
    }
    this._sheetURI = uri;
  },

  async applyMode() {
    let mode = Services.prefs.getStringPref(PREFS.mode, "dark") == "light" ? "light" : "dark";
    // Websites follow the browser: 0 = dark, 1 = light.
    Services.prefs.setIntPref(
      "layout.css.prefers-color-scheme.content-override",
      mode == "dark" ? 0 : 1
    );
    try {
      let addon = await lazy.AddonManager.getAddonByID(THEMES[mode]);
      if (addon && !addon.isActive) {
        await addon.enable();
      }
    } catch (e) {
      console.error("TwoToned: could not switch theme", e);
    }
  },
};

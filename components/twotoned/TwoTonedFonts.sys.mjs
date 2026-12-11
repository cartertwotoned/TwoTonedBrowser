/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The font of the browser itself (toolbars, menus, TwoToned's pages and
 * Firefox's pages), chosen in TwoToned Settings › Appearance. Websites are
 * never affected.
 *
 * Two prefs, each "" for TwoToned's own font (Geist / Geist Mono), "system"
 * for the system font, or the name of an installed font:
 *   twotoned.font.sans  the font for everything
 *   twotoned.font.mono  the font for code and addresses shown as code
 *
 * fonts.css loads the TwoToned fonts; this module registers a user stylesheet
 * built from the prefs, scoped to the browser's own documents the same way.
 * A font name is only used if it is plain text (no quotes, backslashes or
 * brackets), and it is quoted, so a pref can never inject CSS. A font that
 * isn't installed on this device (the prefs sync) falls back to TwoToned's.
 */

export const FONT_PREFS = {
  sans: "twotoned.font.sans",
  mono: "twotoned.font.mono",
};

export const SYSTEM = "system";

// Letters, digits, spaces and a few marks: enough for real font names, never
// quotes, backslashes or brackets.
const SAFE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._&+-]{0,62}$/u;

const STACKS = {
  sans: {
    twotoned: `"TwoToned Sans", system-ui, -apple-system, sans-serif`,
    system: `system-ui, -apple-system, "Segoe UI", sans-serif`,
  },
  mono: {
    twotoned: `"TwoToned Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
    system: `ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
  },
};

/** The pref's value if it can be used: "", "system" or a safe font name. */
export function cleanFontName(value) {
  if (typeof value != "string") {
    return "";
  }
  value = value.trim();
  if (value == SYSTEM) {
    return SYSTEM;
  }
  return SAFE_NAME.test(value) ? value : "";
}

/** The CSS font-family list for a kind ("sans" or "mono") and a chosen font. */
export function fontStack(kind, choice) {
  let stacks = STACKS[kind];
  choice = cleanFontName(choice);
  if (!choice) {
    return stacks.twotoned;
  }
  if (choice == SYSTEM) {
    return stacks.system;
  }
  return `"${choice}", ${stacks.twotoned}`;
}

/** The stylesheet for the chosen fonts. */
export function buildFontSheet(sans, mono) {
  let sansStack = fontStack("sans", sans);
  let monoStack = fontStack("mono", mono);
  return `@-moz-document regexp("chrome://(?!devtools/).*"),
  regexp("about:(?!blank|srcdoc|reader|devtools|debugging).*") {
  :root {
    --twotoned-font-sans: ${sansStack};
    --twotoned-font-mono: ${monoStack};
  }
  @media not (forced-colors) {
    /* Not Windows' minimize, maximize and close buttons: their icons are
       letters in Windows' own icon font (Segoe Fluent Icons). */
    *:not(.titlebar-button) {
      font-family: ${sansStack} !important;
    }
    code,
    kbd,
    pre,
    samp,
    tt,
    var,
    .monospace,
    [class~="monospace"] {
      font-family: ${monoStack} !important;
    }
  }
}
`;
}

export const TwoTonedFonts = {
  _sheetURI: null,
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this.apply();
    for (let pref of Object.values(FONT_PREFS)) {
      Services.prefs.addObserver(pref, () => this.apply());
    }
  },

  get sans() {
    return cleanFontName(Services.prefs.getStringPref(FONT_PREFS.sans, ""));
  },

  get mono() {
    return cleanFontName(Services.prefs.getStringPref(FONT_PREFS.mono, ""));
  },

  apply() {
    let sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
    let css = buildFontSheet(this.sans, this.mono);
    let uri = Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
    // Register the new sheet before removing the old one, so nothing flashes.
    sss.loadAndRegisterSheet(uri, sss.USER_SHEET);
    if (this._sheetURI && sss.sheetRegistered(this._sheetURI, sss.USER_SHEET)) {
      sss.unregisterSheet(this._sheetURI, sss.USER_SHEET);
    }
    this._sheetURI = uri;
  },

  /** Installed fonts, for Settings: { sans: [names], mono: [names] }. */
  async installed() {
    let fonts = Cc["@mozilla.org/gfx/fontenumerator;1"].getService(Ci.nsIFontEnumerator);
    // Symbol fonts (Webdings, Wingdings, Symbol) would make the browser unreadable.
    let usable = list =>
      [...new Set(list)].filter(
        name => cleanFontName(name) == name && name != SYSTEM && !/dings|^symbol$|emoji/i.test(name)
      );
    let [all, mono] = await Promise.all([
      fonts.EnumerateAllFontsAsync(),
      fonts.EnumerateFontsAsync(null, "monospace"),
    ]);
    // Hidden system fonts on macOS start with a dot; the enumerator skips them.
    return { sans: usable(all), mono: usable(mono) };
  },
};

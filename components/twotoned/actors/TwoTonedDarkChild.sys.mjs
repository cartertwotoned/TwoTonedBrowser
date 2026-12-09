/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Darkens light pages (see TwoTonedDark.sys.mjs). The page is checked by the
 * colors actually showing at a few points; only pages that come out light are
 * changed, so sites with their own dark mode are left as they are.
 *
 * Darkening inverts the page's lightness and keeps its hues, then turns
 * photos, videos, canvases and large background images back so they look
 * normal. Small images (icons) stay inverted so dark icons don't vanish on the
 * dark background. The style sheet is a user sheet, which doesn't show up in
 * the page's own list of style sheets.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const SHARED_KEY = "TwoToned:Dark";
const MEDIA_ATTR = "twotoned-media";
const ICON_ATTR = "twotoned-icon";
const ICON_SIZE = 40;
const MIN_BACKGROUND_IMAGE = 64;
const MAX_SCAN = 5000;
const RECHECK_MS = 1000;
const INVERT = "invert(1) hue-rotate(180deg)";
const VIDEO_FRAMES = ["youtube", "vimeo", "dailymotion", "twitch", "player", "video"];

function parseColor(value) {
  let m = /rgba?\(([^)]+)\)/.exec(value ?? "");
  if (!m) {
    return null;
  }
  let [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return { r, g, b, a };
}

/** Relative luminance, 0 (black) to 1 (white). */
function luminance({ r, g, b }) {
  let lin = c => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Your levels from Settings › Dark websites, as CSS filters. */
function levels({ brightness = 100, contrast = 100 } = {}) {
  let parts = [];
  if (brightness != 100) {
    parts.push(`brightness(${brightness / 100})`);
  }
  if (contrast != 100) {
    parts.push(`contrast(${contrast / 100})`);
  }
  return parts.join(" ");
}

function sheetFor(canvasColor, settings) {
  let frames = VIDEO_FRAMES.map(word => `iframe[src*="${word}"]`).join(", ");
  let media = `${INVERT}${settings?.dimMedia ? " brightness(0.8)" : ""}`;
  let css = `
    :root {
      filter: ${INVERT} ${levels(settings)} !important;
      ${canvasColor ? `background-color: ${canvasColor} !important;` : ""}
    }
    img:not([${ICON_ATTR}]), video, canvas, embed, object, [${MEDIA_ATTR}], ${frames} {
      filter: ${media} !important;
    }
    [${MEDIA_ATTR}] :is(img, video, canvas, embed, object, [${MEDIA_ATTR}]) {
      filter: none !important;
    }
  `;
  return Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(css));
}

export class TwoTonedDarkChild extends JSWindowActorChild {
  constructor() {
    super();
    this._sheet = null;
    this._observer = null;
    this._timer = null;
    this._lastRun = 0;
    this._settings = null;
    this._paused = false;
    this._pendingScan = false;
    this._canvas = null;
  }

  handleEvent(event) {
    switch (event.type) {
      case "DOMContentLoaded":
      case "pageshow":
        this._update();
        // Styles and scripts often finish theming the page a little later.
        this._schedule(RECHECK_MS);
        break;
      case "fullscreenchange":
        // Fullscreen video is shown above the darkened page; show it as is.
        this._paused = !!this.document?.fullscreenElement;
        this._update();
        break;
    }
  }

  receiveMessage({ name, data }) {
    if (name == "TwoToned:DarkRefresh") {
      this._settings = data;
      this._update();
    }
  }

  didDestroy() {
    this._observer?.disconnect();
    lazy.clearTimeout(this._timer);
  }

  _getSettings() {
    return this._settings ?? Services.cpmm.sharedData.get(SHARED_KEY) ?? { active: false };
  }

  _wanted() {
    let doc = this.document;
    if (!doc?.documentElement || !["text/html", "application/xhtml+xml"].includes(doc.contentType)) {
      return false;
    }
    let settings = this._getSettings();
    if (!settings.active || this._paused) {
      return false;
    }
    let site;
    try {
      site = Services.eTLD.getBaseDomain(doc.documentURIObject).toLowerCase();
    } catch {
      site = doc.documentURIObject?.host?.toLowerCase();
    }
    let off = this.browsingContext.usePrivateBrowsing ? settings.privateOff : settings.off;
    return !off?.includes(site);
  }

  _update({ scan = true } = {}) {
    this._lastRun = Date.now();
    if (!this._wanted()) {
      this._remove();
      return;
    }
    let canvas = this._canvasColor();
    if (!this._isLight(canvas)) {
      this._remove();
      this._watch();
      return;
    }
    if (scan || !this._sheet) {
      this._markMedia();
    }
    this._apply(canvas);
    this._watch();
  }

  /** The color behind everything: the root's background, else the body's, else the default. */
  _canvasColor() {
    let doc = this.document;
    let win = this.contentWindow;
    // While darkened, the root's background is ours, so only the body's counts.
    let candidates = this._sheet ? [doc.body] : [doc.documentElement, doc.body];
    for (let el of candidates) {
      let color = el && parseColor(win.getComputedStyle(el).backgroundColor);
      if (color && color.a > 0.5) {
        return `rgb(${color.r}, ${color.g}, ${color.b})`;
      }
    }
    if (this._sheet) {
      return this._canvas;
    }
    let scheme = win.getComputedStyle(doc.documentElement).colorScheme ?? "";
    let dark = scheme.includes("dark") && win.matchMedia("(prefers-color-scheme: dark)").matches;
    return dark ? "rgb(28, 27, 34)" : "rgb(255, 255, 255)";
  }

  /** Samples what's showing at a few points; light if most of them are light. */
  _isLight(canvas) {
    let doc = this.document;
    let win = this.contentWindow;
    let w = win.innerWidth;
    let h = win.innerHeight;
    let points = [
      [0.5, 0.5],
      [0.25, 0.3],
      [0.75, 0.3],
      [0.25, 0.75],
      [0.75, 0.75],
      [0.5, 0.12],
      [0.1, 0.5],
    ];
    let light = 0;
    for (let [px, py] of points) {
      let color = null;
      for (let el of doc.elementsFromPoint(px * w, py * h)) {
        if (el == doc.documentElement || el == doc.body) {
          break;
        }
        let bg = parseColor(win.getComputedStyle(el).backgroundColor);
        if (bg && bg.a > 0.5) {
          color = bg;
          break;
        }
      }
      color ??= parseColor(canvas);
      if (color && luminance(color) > 0.4) {
        light++;
      }
    }
    return light > points.length / 2;
  }

  /** Marks large background images (to show normally) and small images (icons, left inverted). */
  _markMedia() {
    let doc = this.document;
    let win = this.contentWindow;
    let elements = doc.body?.getElementsByTagName("*") ?? [];
    let count = Math.min(elements.length, MAX_SCAN);
    for (let i = 0; i < count; i++) {
      let el = elements[i];
      if (el.localName == "img") {
        let src = el.currentSrc || el.src || "";
        let icon =
          (el.width && el.width <= ICON_SIZE && el.height <= ICON_SIZE) ||
          /\.svg(\?|#|$)/i.test(src);
        el.toggleAttribute(ICON_ATTR, !!icon);
        continue;
      }
      let image = win.getComputedStyle(el).backgroundImage;
      let big = el.clientWidth >= MIN_BACKGROUND_IMAGE && el.clientHeight >= MIN_BACKGROUND_IMAGE;
      el.toggleAttribute(MEDIA_ATTR, big && image.includes("url("));
    }
  }

  _apply(canvas) {
    let settings = this._getSettings();
    let key = `${canvas}|${settings.brightness}|${settings.contrast}|${settings.dimMedia}`;
    if (this._sheet && this._sheetKey == key) {
      return;
    }
    this._removeSheet();
    this._canvas = canvas;
    this._sheetKey = key;
    this._sheet = sheetFor(canvas, settings);
    this.contentWindow.windowUtils.loadSheet(this._sheet, Ci.nsIDOMWindowUtils.USER_SHEET);
  }

  _removeSheet() {
    if (this._sheet) {
      try {
        this.contentWindow.windowUtils.removeSheet(this._sheet, Ci.nsIDOMWindowUtils.USER_SHEET);
      } catch {}
      this._sheet = null;
    }
  }

  _remove() {
    this._removeSheet();
    if (!this._wanted()) {
      this._observer?.disconnect();
      this._observer = null;
    }
  }

  /**
   * Rechecks after the page changes: added content (rescans images), or a
   * class or style change, such as a theme switch (only rechecks the colors).
   * At most once a second.
   */
  _watch() {
    let doc = this.document;
    if (this._observer || !doc?.documentElement) {
      return;
    }
    this._observer = new this.contentWindow.MutationObserver(records => {
      let added = records.some(r => r.type == "childList" && r.addedNodes.length);
      this._schedule(Math.max(this._lastRun + RECHECK_MS - Date.now(), 200), added);
    });
    // One observe() call: a second one on the same node would replace it.
    this._observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributeFilter: ["class", "style", "data-theme", "data-color-mode"],
    });
  }

  _schedule(ms, scan = true) {
    this._pendingScan ||= scan;
    if (this._timer) {
      return;
    }
    this._timer = lazy.setTimeout(() => {
      this._timer = null;
      let pendingScan = this._pendingScan;
      this._pendingScan = false;
      if (!this.manager || this.manager.isClosed) {
        return;
      }
      this._update({ scan: pendingScan });
    }, ms);
  }
}

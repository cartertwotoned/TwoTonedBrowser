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
 * normal, with your brightness and contrast levels undone too. Only small
 * images can be icons, which stay inverted so dark icons don't vanish on the
 * dark background. Images are checked again when they load or change, so a
 * lazy-loaded picture isn't judged by its blank placeholder. Small images are told apart by their pixels, read from the
 * browser's decoded copy so other sites' images work too: colorful, detailed
 * ones (avatars, thumbnails) are photos; flat, few-color or see-through
 * mostly-gray ones are icons. The style sheet is a user sheet, which doesn't
 * show up in the page's own list of style sheets.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const SHARED_KEY = "TwoToned:Dark";
const MEDIA_ATTR = "twotoned-media";
const ICON_ATTR = "twotoned-icon";
// Images up to this size (CSS pixels, both sides) are checked pixel by pixel;
// bigger ones are always photos, shown as they are.
const CHECK_SIZE = 64;
const MIN_BACKGROUND_IMAGE = 16;
const SAMPLE = 16; // images are shrunk to SAMPLE x SAMPLE to look at them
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

/**
 * "icon" or "photo" from a SAMPLE x SAMPLE RGBA sample of the image.
 * Photos are colorful or have many shades; icons are flat or gray with
 * see-through parts.
 */
export function classifyPixels(data) {
  let pixels = data.length / 4;
  let clear = 0;
  let colorful = 0;
  let shades = new Map(); // shade -> pixels
  for (let i = 0; i < data.length; i += 4) {
    let [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) {
      clear++;
      continue;
    }
    let max = Math.max(r, g, b);
    let min = Math.min(r, g, b);
    if (max > 40 && (max - min) / max > 0.3) {
      colorful++;
    }
    let shade = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
    shades.set(shade, (shades.get(shade) ?? 0) + 1);
  }
  let solid = pixels - clear;
  if (solid < pixels * 0.1) {
    return "icon";
  }
  // A flat graphic is mostly its one or two main colors (the rest is edges).
  let [first = 0, second = 0] = [...shades.values()].sort((a, b) => b - a);
  let flat = (first + second) / solid > 0.6 || shades.size <= 6;
  if (colorful > solid * 0.15 && !flat) {
    return "photo"; // avatars, thumbnails, colorful pictures
  }
  if (clear > pixels * 0.25) {
    return "icon"; // glyphs on a see-through background
  }
  return flat ? "icon" : "photo"; // flat graphics vs gray photos
}

/**
 * Any loaded image, including ones from other sites (avatars usually come
 * from a separate image server, which a page's canvas can't read): the
 * browser's decoded image, shrunk to SAMPLE x SAMPLE as an uncompressed
 * 32-bit BMP. Returns RGBA bytes, or null. Nothing is downloaded again.
 */
function pixelsFromImage(img) {
  try {
    let container = img.getRequest(Ci.nsIImageLoadingContent.CURRENT_REQUEST)?.image;
    if (!container) {
      return null;
    }
    let tools = Cc["@mozilla.org/image/tools;1"].getService(Ci.imgITools);
    let stream = tools.encodeScaledImage(container, "image/bmp", SAMPLE, SAMPLE, "bpp=32");
    let input = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
    input.setInputStream(stream);
    let bytes = input.readByteArray(stream.available());
    let at = (i, n) => bytes.slice(i, i + n).reduce((v, b, k) => v + b * 256 ** k, 0);
    let offset = at(10, 4);
    let count = Math.abs(at(18, 4) * (at(22, 4) | 0));
    if (at(28, 2) != 32 || offset + count * 4 > bytes.length) {
      return null;
    }
    let rgba = new Uint8ClampedArray(count * 4);
    for (let i = 0; i < count; i++) {
      let o = offset + i * 4; // stored as blue, green, red, alpha
      rgba.set([bytes[o + 2], bytes[o + 1], bytes[o], bytes[o + 3]], i * 4);
    }
    return rgba;
  } catch {
    return null;
  }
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

/**
 * The filter that turns photos back: the page's filter undone, in reverse
 * order, so your brightness and contrast levels don't change pictures either.
 */
function undoPage({ brightness = 100, contrast = 100 } = {}) {
  let parts = [];
  if (contrast != 100) {
    parts.push(`contrast(${100 / contrast})`);
  }
  if (brightness != 100) {
    parts.push(`brightness(${100 / brightness})`);
  }
  parts.push("hue-rotate(180deg) invert(1)");
  return parts.join(" ");
}

function sheetFor(canvasColor, settings) {
  let frames = VIDEO_FRAMES.map(word => `iframe[src*="${word}"]`).join(", ");
  let media = `${undoPage(settings)}${settings?.dimMedia ? " brightness(0.8)" : ""}`;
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
    this._kinds = new Map(); // image address -> "icon" or "photo"
    this._probe = null;
    this._waiting = new WeakSet(); // images we're waiting on to load
    // Content added since the last check. After a full check, only this is
    // looked at again, so busy pages don't re-check everything each second.
    this._added = new Set();
    this._fullScan = true;
  }

  handleEvent(event) {
    switch (event.type) {
      case "load":
        // An image finished loading, often a lazy-loaded one replacing a
        // blank placeholder: look at it again, as it is now.
        if (this._sheet && event.target?.localName == "img") {
          this._added.add(event.target);
          this._schedule(200);
        }
        break;
      case "DOMContentLoaded":
      case "pageshow":
        this._fullScan = true;
        this._update();
        // Styles and scripts often finish theming the page a little later,
        // which can add background images without adding content: check it all.
        this._fullScan = true;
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
      this._fullScan = true;
      this._update();
    }
  }

  didDestroy() {
    this._observer?.disconnect();
    if (this._loadListener) {
      try {
        this.contentWindow?.removeEventListener("load", this._loadListener, { capture: true, mozSystemGroup: true });
      } catch {}
    }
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
      let full = this._fullScan || !this._sheet;
      this._markMedia(full ? null : [...this._added]);
      this._fullScan = false;
      this._added.clear();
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

  /**
   * Marks icons (left inverted) among the images, and background images that
   * are photos (turned back to normal). Small images are looked at once
   * they've loaded; until then they're left as they are.
   */
  _markMedia(roots = null) {
    let doc = this.document;
    let win = this.contentWindow;
    let elements;
    if (roots) {
      // Only what was added (and what's inside it).
      elements = [];
      for (let root of roots) {
        if (!root.isConnected || !doc.body?.contains(root)) {
          continue;
        }
        elements.push(root, ...root.getElementsByTagName("*"));
        if (elements.length >= MAX_SCAN) {
          break;
        }
      }
    } else {
      elements = doc.body?.getElementsByTagName("*") ?? [];
    }
    let count = Math.min(elements.length, MAX_SCAN);
    for (let i = 0; i < count; i++) {
      let el = elements[i];
      if (el.localName == "img") {
        // Until an image is known to be an icon, it's shown as a photo.
        let kind = this._imageKind(el);
        el.toggleAttribute(ICON_ATTR, kind == "icon");
        continue;
      }
      let image = win.getComputedStyle(el).backgroundImage;
      if (!image.includes("url(")) {
        if (el.hasAttribute(MEDIA_ATTR)) {
          el.removeAttribute(MEDIA_ATTR);
        }
        continue;
      }
      let w = el.clientWidth;
      let h = el.clientHeight;
      if (w < MIN_BACKGROUND_IMAGE || h < MIN_BACKGROUND_IMAGE) {
        continue;
      }
      let kind = w > CHECK_SIZE || h > CHECK_SIZE ? "photo" : this._backgroundKind(el, image);
      if (kind) {
        el.toggleAttribute(MEDIA_ATTR, kind == "photo");
      }
    }
  }

  /** "icon", "photo", or null until the image has loaded. */
  _imageKind(img) {
    let src = img.currentSrc || img.src || "";
    if (!src) {
      return "photo";
    }
    if (/\.svg(\?|#|$)/i.test(src) || src.startsWith("data:image/svg")) {
      return "icon";
    }
    let w = img.width || img.clientWidth;
    let h = img.height || img.clientHeight;
    if (w > CHECK_SIZE || h > CHECK_SIZE) {
      return "photo";
    }
    // If the pixels can't be read, guess by size: tiny ones are icons.
    let guess = w <= 32 && h <= 32 ? "icon" : "photo";
    if (this._kinds.has(src)) {
      return this._kinds.get(src) ?? guess;
    }
    // Not loaded yet, or a 1-pixel placeholder waiting for lazy loading.
    if (!img.complete || !img.naturalWidth || (img.naturalWidth <= 2 && img.naturalHeight <= 2)) {
      if (!this._waiting.has(img)) {
        this._waiting.add(img);
        img.addEventListener("load", () => this._schedule(200), { once: true });
      }
      return null;
    }
    return this._look(img, src) ?? guess;
  }

  _backgroundKind(el, image) {
    let m = /url\((["']?)(.*?)\1\)/.exec(image);
    let src = m?.[2];
    if (!src) {
      return null;
    }
    if (/\.svg(\?|#|$)/i.test(src) || src.startsWith("data:image/svg")) {
      return "icon";
    }
    if (this._kinds.has(src)) {
      return this._kinds.get(src);
    }
    let probe = new this.contentWindow.Image();
    probe.addEventListener(
      "load",
      () => {
        this._look(probe, src);
        this._schedule(200);
      },
      { once: true }
    );
    probe.src = src;
    this._kinds.set(src, null); // loading
    return null;
  }

  /** Looks at the image's pixels; remembers and returns its kind, or null. */
  _look(img, src) {
    let pixels = this._pixelsFromCanvas(img) ?? pixelsFromImage(img);
    let kind = pixels ? classifyPixels(pixels) : null;
    if (this._kinds.size > 2000) {
      this._kinds.clear();
    }
    this._kinds.set(src, kind);
    return kind;
  }

  /** Same-site images: drawn on a small canvas. Null for other sites' images. */
  _pixelsFromCanvas(img) {
    try {
      this._probe ??= this.document.createElement("canvas");
      this._probe.width = this._probe.height = SAMPLE;
      let ctx = this._probe.getContext("2d", { willReadFrequently: true });
      ctx.clearRect(0, 0, SAMPLE, SAMPLE);
      ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
      return ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
    } catch {
      return null;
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
      let added = false;
      for (let record of records) {
        if (record.type == "attributes" && record.target.localName == "img") {
          // A new picture in the same image (lazy loading swaps src).
          added = true;
          this._added.add(record.target);
          continue;
        }
        if (record.type != "childList") {
          continue;
        }
        for (let node of record.addedNodes) {
          if (node.nodeType == node.ELEMENT_NODE) {
            added = true;
            this._added.add(node);
          }
        }
      }
      // So much was added that checking it all is simpler.
      if (this._added.size > 500) {
        this._added.clear();
        this._fullScan = true;
      }
      this._schedule(Math.max(this._lastRun + RECHECK_MS - Date.now(), 200), added);
    });
    // One observe() call: a second one on the same node would replace it.
    this._observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributeFilter: ["class", "style", "data-theme", "data-color-mode", "src", "srcset"],
    });
    // Image loads don't bubble, so they're caught on the way down.
    if (!this._loadListener) {
      this._loadListener = event => this.handleEvent(event);
      this.contentWindow.addEventListener("load", this._loadListener, { capture: true, mozSystemGroup: true });
    }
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

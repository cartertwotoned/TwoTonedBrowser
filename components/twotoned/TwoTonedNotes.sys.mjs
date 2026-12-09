/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Site notes: one note per site, kept on your computer. A site is its main
 * domain, so roblox.com, www.roblox.com and create.roblox.com share a note.
 *
 * The notes panel opens from the TwoToned menu or with Cmd+Option+N
 * (Ctrl+Alt+N elsewhere) and follows the tab you're on. In Settings it can
 * sit on the left or right, and either push the page aside, lie over it, or
 * float as a box you can move and resize.
 *
 * Notes are saved to notes.json in the profile. They aren't history, so
 * clearing history doesn't remove them; delete them in Settings.
 */

import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";
import { SHORTCUTS, TwoTonedShortcuts } from "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

export const NOTES_TOPIC = "twotoned-notes-changed";
export const NOTES_PREFS = {
  side: "twotoned.notes.side", // "right" or "left"
  style: "twotoned.notes.style", // "push", "overlay" or "floating"
  width: "twotoned.notes.width",
  floating: "twotoned.notes.floating", // JSON: { x, y, w, h } in px
  fontSize: "twotoned.notes.fontSize", // px
  dot: "twotoned.notes.dot", // dot on the TwoToned button when the site has a note
};
const MENU_BUTTON_ID = "twotoned-menu-button"; // TwoTonedSiteMenu.sys.mjs
export const NOTES_KEY_ID = SHORTCUTS.notes.keyId;

const HTML_NS = "http://www.w3.org/1999/xhtml";
const PANEL_ID = "twotoned-notes";
const STYLESHEET = "chrome://browser/content/twotoned/notes.css";
const SAVE_DELAY_MS = 600;
const MAX_LENGTH = 100000;
const MIN_WIDTH = 220;
const MAX_WIDTH = 900;

export const TwoTonedNotes = {
  _notes: null, // site -> { text, updated }
  _loading: null,
  _saveTimer: null,
  _initialized: false,

  get file() {
    return PathUtils.join(PathUtils.profileDir, "notes.json");
  },

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this.load();
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    Services.obs.addObserver(this, "quit-application-granted");
    for (let pref of Object.values(NOTES_PREFS)) {
      Services.prefs.addObserver(pref, this);
    }
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._setUpWindow(win);
      }
    }
  },

  observe(subject, topic, data) {
    if (topic == "browser-delayed-startup-finished") {
      this._setUpWindow(subject);
    } else if (topic == "quit-application-granted") {
      this._saveNow();
    } else if (topic == "nsPref:changed") {
      for (let win of Services.wm.getEnumerator("navigator:browser")) {
        if (win.document.getElementById(PANEL_ID)) {
          this._place(win);
        }
        this._updateDot(win);
      }
      if (data != NOTES_PREFS.width && data != NOTES_PREFS.floating) {
        this._notify();
      }
    }
  },

  _notify(site = null) {
    Services.obs.notifyObservers(null, NOTES_TOPIC, site);
  },

  // ---- Storage ----

  load() {
    this._loading ??= IOUtils.readJSON(this.file)
      .then(saved => (saved && typeof saved == "object" ? saved : {}))
      .catch(() => ({}))
      .then(saved => {
        this._notes = new Map(
          Object.entries(saved).filter(([, v]) => typeof v?.text == "string" && v.text)
        );
        this._notify();
      });
    return this._loading;
  },

  get ready() {
    return !!this._notes;
  },

  /** The site a page belongs to (its main domain), or null for non-web pages. */
  siteFor(uri) {
    return TwoTonedSites.siteForURI(uri);
  },

  get(site) {
    return (site && this._notes?.get(site)?.text) || "";
  },

  has(site) {
    return !!this.get(site);
  },

  set(site, text) {
    if (!site || !this._notes) {
      return;
    }
    text = String(text ?? "").slice(0, MAX_LENGTH);
    if (text.trim()) {
      this._notes.set(site, { text, updated: Date.now() });
    } else {
      this._notes.delete(site);
    }
    this._scheduleSave();
    this._notify(site);
  },

  remove(site) {
    this.set(site, "");
  },

  /** For Settings: [{ site, text, updated }], most recent first. */
  list() {
    return [...(this._notes ?? [])]
      .map(([site, { text, updated }]) => ({ site, text, updated }))
      .sort((a, b) => b.updated - a.updated);
  },

  _scheduleSave() {
    lazy.clearTimeout(this._saveTimer);
    this._saveTimer = lazy.setTimeout(() => this._saveNow(), SAVE_DELAY_MS);
  },

  _saveNow() {
    lazy.clearTimeout(this._saveTimer);
    this._saveTimer = null;
    if (!this._notes) {
      return Promise.resolve();
    }
    return IOUtils.writeJSON(this.file, Object.fromEntries(this._notes), {
      tmpPath: this.file + ".tmp",
    }).catch(e => console.error("TwoToned: couldn't save notes:", e));
  },

  // ---- Preferences ----

  get side() {
    return Services.prefs.getStringPref(NOTES_PREFS.side, "right") == "left" ? "left" : "right";
  },

  get style() {
    let style = Services.prefs.getStringPref(NOTES_PREFS.style, "push");
    return ["push", "overlay", "floating"].includes(style) ? style : "push";
  },

  get width() {
    let width = Services.prefs.getIntPref(NOTES_PREFS.width, 320);
    return Math.min(Math.max(width, MIN_WIDTH), MAX_WIDTH);
  },

  get fontSize() {
    return Math.min(Math.max(Services.prefs.getIntPref(NOTES_PREFS.fontSize, 14), 10), 28);
  },

  get floatingBox() {
    try {
      let box = JSON.parse(Services.prefs.getStringPref(NOTES_PREFS.floating, ""));
      if (["x", "y", "w", "h"].every(k => Number.isFinite(box?.[k]))) {
        return box;
      }
    } catch {}
    return null;
  },

  // ---- The panel ----

  _setUpWindow(win) {
    let doc = win.document;
    win.windowUtils.loadSheetUsingURIString(STYLESHEET, win.windowUtils.AUTHOR_SHEET);

    // Shortcut: Cmd+Option+N on Mac, Ctrl+Alt+N elsewhere, unless changed in Settings.
    TwoTonedShortcuts.register(win, "notes", w => this.toggle(w));

    let update = () => {
      this._showSite(win);
      this._updateDot(win);
    };
    win.gBrowser.tabContainer.addEventListener("TabSelect", update);
    win.gBrowser.addProgressListener({
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
      onLocationChange(webProgress) {
        if (webProgress.isTopLevel) {
          update();
        }
      },
    });
    let observer = {
      observe: (subject, topic, site) => {
        this._updateDot(win);
        if (!site || site == win.document.getElementById(PANEL_ID)?.dataset.site) {
          update();
        }
      },
    };
    Services.obs.addObserver(observer, NOTES_TOPIC);
    this._updateDot(win);
    win.addEventListener("unload", () => {
      this._flush(win);
      Services.obs.removeObserver(observer, NOTES_TOPIC);
    });
  },

  /** A dot on the TwoToned button while you're on a site that has a note. */
  _updateDot(win) {
    let button = win.document.getElementById(MENU_BUTTON_ID);
    if (!button) {
      return;
    }
    let site = this.siteFor(win.gBrowser.selectedBrowser.currentURI);
    let show = Services.prefs.getBoolPref(NOTES_PREFS.dot, true) && this.has(site);
    button.toggleAttribute("twotoned-has-note", show);
  },

  isOpen(win) {
    return !!win.document.getElementById(PANEL_ID);
  },

  toggle(win) {
    if (this.isOpen(win)) {
      this.close(win);
    } else {
      this.open(win);
    }
  },

  open(win) {
    let doc = win.document;
    let panel = doc.getElementById(PANEL_ID);
    if (!panel) {
      panel = this._createPanel(win);
      doc.getElementById("tabbrowser-tabbox").after(panel); // _place moves it
      this._place(win);
      this._showSite(win);
    }
    panel.querySelector("textarea").focus();
  },

  close(win) {
    let panel = win.document.getElementById(PANEL_ID);
    if (panel) {
      this._flush(win);
      panel.remove();
      win.gBrowser.selectedBrowser.focus();
    }
  },

  _createPanel(win) {
    let doc = win.document;
    let el = (tag, props = {}) => Object.assign(doc.createElementNS(HTML_NS, tag), props);

    let panel = el("div", { id: PANEL_ID });
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", "Site notes");

    let header = el("div", { className: "twotoned-notes-header" });
    let title = el("div", { className: "twotoned-notes-title" });
    let close = el("button", { className: "twotoned-notes-close", textContent: "✕", title: "Close notes" });
    close.addEventListener("click", () => this.close(win));
    header.append(title, close);

    let text = el("textarea", { className: "twotoned-notes-text", spellcheck: true, maxLength: MAX_LENGTH });
    text.setAttribute("aria-label", "Note");
    text.addEventListener("input", () => {
      let site = panel.dataset.site;
      if (site) {
        this.set(site, text.value);
        status.textContent = "Saved on this computer";
      }
    });

    let status = el("div", { className: "twotoned-notes-status" });
    let grip = el("div", { className: "twotoned-notes-grip" });
    grip.setAttribute("aria-hidden", "true");
    this._makeResizable(win, panel, grip);
    this._makeDraggable(win, panel, header);

    panel.append(grip, header, text, status);
    return panel;
  },

  /** Puts the panel where Settings say, and sizes it. */
  _place(win) {
    let doc = win.document;
    let panel = doc.getElementById(PANEL_ID);
    if (!panel) {
      return;
    }
    let tabbox = doc.getElementById("tabbrowser-tabbox");
    let { side, style } = this;
    panel.querySelector("textarea").style.fontSize = this.fontSize + "px";
    panel.dataset.side = side;
    panel.dataset.style = style;
    panel.style.cssText = "";

    if (style == "push") {
      // A column beside the page, which gets narrower.
      if (side == "left") {
        tabbox.before(panel);
      } else {
        tabbox.after(panel);
      }
      panel.style.width = `${this.width}px`;
      this._syncOrder(win);
    } else {
      // Over the page: along one side, or as a box you move. Inside the
      // page's area, so it never covers the tabs.
      tabbox.append(panel);
      tabbox.style.position = "relative";
      if (style == "overlay") {
        panel.style.width = `${this.width}px`;
        panel.style[side] = "0";
      } else {
        let box = this.floatingBox ?? this._defaultFloating(win);
        Object.assign(panel.style, {
          left: `${box.x}px`,
          top: `${box.y}px`,
          width: `${box.w}px`,
          height: `${box.h}px`,
        });
        this._keepOnScreen(win, panel);
      }
    }
  },

  /**
   * The window's columns are ordered with CSS order (Firefox moves the
   * sidebar that way), so the panel takes the page's, beside it in the DOM.
   */
  _syncOrder(win) {
    let panel = win.document.getElementById(PANEL_ID);
    if (panel?.dataset.style == "push") {
      let tabbox = win.document.getElementById("tabbrowser-tabbox");
      panel.style.order = win.getComputedStyle(tabbox).order;
    }
  },

  _defaultFloating(win) {
    let area = win.document.getElementById("tabbrowser-tabbox").getBoundingClientRect();
    let w = 320;
    let h = Math.min(420, Math.max(240, area.height - 40));
    let x = this.side == "left" ? 20 : area.width - w - 20;
    return { x: Math.max(0, x), y: 20, w, h };
  },

  _keepOnScreen(win, panel) {
    let bounds = win.document.getElementById("tabbrowser-tabbox").getBoundingClientRect();
    let x = Math.min(Math.max(0, parseFloat(panel.style.left)), Math.max(0, bounds.width - 120));
    let y = Math.min(Math.max(0, parseFloat(panel.style.top)), Math.max(0, bounds.height - 60));
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
  },

  /** Push and overlay: drag the inner edge to change the width. */
  _makeResizable(win, panel, grip) {
    grip.addEventListener("pointerdown", event => {
      if (panel.dataset.style == "floating" || event.button != 0) {
        return;
      }
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      let startX = event.screenX;
      let startWidth = panel.getBoundingClientRect().width;
      let sign = panel.dataset.side == "left" ? 1 : -1;
      let move = e => {
        let width = Math.min(Math.max(startWidth + sign * (e.screenX - startX), MIN_WIDTH), MAX_WIDTH);
        panel.style.width = `${width}px`;
      };
      let up = () => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        Services.prefs.setIntPref(NOTES_PREFS.width, Math.round(panel.getBoundingClientRect().width));
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
    });
  },

  /** Floating: drag the header to move it; its size is remembered after resizing. */
  _makeDraggable(win, panel, header) {
    let remember = () => {
      if (panel.dataset.style != "floating") {
        return;
      }
      let rect = panel.getBoundingClientRect();
      let parent = win.document.getElementById("tabbrowser-tabbox").getBoundingClientRect();
      Services.prefs.setStringPref(
        NOTES_PREFS.floating,
        JSON.stringify({
          x: Math.round(rect.left - parent.left),
          y: Math.round(rect.top - parent.top),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        })
      );
    };
    header.addEventListener("pointerdown", event => {
      if (panel.dataset.style != "floating" || event.button != 0 || event.target.closest("button")) {
        return;
      }
      event.preventDefault();
      header.setPointerCapture(event.pointerId);
      let startX = event.screenX;
      let startY = event.screenY;
      let left = parseFloat(panel.style.left) || 0;
      let top = parseFloat(panel.style.top) || 0;
      let move = e => {
        panel.style.left = `${left + e.screenX - startX}px`;
        panel.style.top = `${top + e.screenY - startY}px`;
        this._keepOnScreen(win, panel);
      };
      let up = () => {
        header.removeEventListener("pointermove", move);
        header.removeEventListener("pointerup", up);
        remember();
      };
      header.addEventListener("pointermove", move);
      header.addEventListener("pointerup", up);
    });
    // The box is resized with its corner (CSS resize).
    panel.addEventListener("pointerup", () => remember());
  },

  /** Saves what's typed right away (before switching tabs or closing). */
  _flush(win) {
    let panel = win.document.getElementById(PANEL_ID);
    if (panel?.dataset.site) {
      let text = panel.querySelector("textarea").value;
      if (text != this.get(panel.dataset.site)) {
        this.set(panel.dataset.site, text);
      }
    }
    if (this._saveTimer) {
      this._saveNow();
    }
  },

  /** Shows the note for the site in the selected tab. */
  _showSite(win) {
    let panel = win.document.getElementById(PANEL_ID);
    if (!panel) {
      return;
    }
    this._syncOrder(win);
    let site = this.siteFor(win.gBrowser.selectedBrowser.currentURI);
    let text = panel.querySelector("textarea");
    let title = panel.querySelector(".twotoned-notes-title");
    let status = panel.querySelector(".twotoned-notes-status");
    let isPrivate = lazy.PrivateBrowsingUtils.isWindowPrivate(win);
    let sameSite = panel.dataset.site == (site ?? "");
    if (!sameSite) {
      this._flush(win);
    }
    panel.dataset.site = site ?? "";
    title.textContent = site ? `Notes · ${site}` : "Notes";
    text.disabled = !site || !this.ready;
    text.placeholder = site
      ? `Anything you want to remember about ${site}. It's shown on every page of the site.`
      : "Notes are for websites. Open a site to see or write its note.";
    // Don't replace what's being typed with the same note from another window.
    if (!sameSite || win.document.activeElement != text) {
      text.value = this.get(site);
    }
    status.textContent = !site
      ? ""
      : isPrivate
        ? "Saved on this computer, even in private windows"
        : "Saved on this computer";
  },
};

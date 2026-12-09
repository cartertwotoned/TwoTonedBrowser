/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The TwoToned search box: one box, centered over the window, for going to
 * an address, switching to an open tab, finding a bookmark, history page or
 * site note, running a TwoToned action, doing quick sums and conversions,
 * and searching the web.
 *
 * The shortcut is set in Settings:
 *   "k"   Cmd+K (Ctrl+K elsewhere) opens it over the current page.
 *   "t"   Cmd+T (Ctrl+T) opens it instead of a blank new tab. The + button
 *         and File › New Tab still open a blank tab, and so does Enter in
 *         an empty box.
 *   "off" no shortcut.
 *
 * Typing never sends anything anywhere: matches come from your tabs,
 * bookmarks, history and notes on this computer. The one exception is
 * currency conversion, which fetches the European Central Bank's public
 * rate table (never your query) once a day, and only after you type a
 * currency conversion. It can be turned off in Settings.
 */

import {
  calculate,
  convertCurrency,
  convertUnits,
  parseCurrency,
  parseEcbRates,
} from "resource:///modules/twotoned/TwoTonedCalc.sys.mjs";
import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";
import { TwoTonedNotes } from "resource:///modules/twotoned/TwoTonedNotes.sys.mjs";
import { TwoTonedBurner } from "resource:///modules/twotoned/TwoTonedBurner.sys.mjs";
import { TwoTonedDark } from "resource:///modules/twotoned/TwoTonedDark.sys.mjs";
import { PREFS as ACCENT_PREFS } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";
import {
  SHORTCUTS,
  SHORTCUTS_TOPIC,
  TwoTonedShortcuts,
  parseShortcut,
} from "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  TwoTonedPopOut: "resource:///modules/twotoned/TwoTonedPopOut.sys.mjs",
  TwoTonedTabSleep: "resource:///modules/twotoned/TwoTonedTabSleep.sys.mjs",
  TwoTonedLock: "resource:///modules/twotoned/TwoTonedLock.sys.mjs",
  TwoTonedClaude: "resource:///modules/twotoned/TwoTonedClaude.sys.mjs",
  TwoTonedUI: "resource:///modules/twotoned/TwoTonedUI.sys.mjs",
  sleptMessage: "resource:///modules/twotoned/TwoTonedUI.sys.mjs",
});

export const SEARCH_PREFS = {
  shortcut: "twotoned.search.shortcut", // "k", "t" or "off"
  currency: "twotoned.search.currencyRates", // currency answers (fetches ECB rates)
  hints: "twotoned.search.showHints", // the keyboard hint line under the results
  openIn: "twotoned.search.openIn", // "auto" (follows the shortcut), "current" or "tab"
  results: "twotoned.search.results", // "few", "normal" or "many" per section
  position: "twotoned.search.position", // "middle" (default) or "top"
};

/** Result types you can turn off in Settings: twotoned.search.show.<type>. */
export const SEARCH_RESULT_TYPES = [
  "tabs",
  "bookmarks",
  "history",
  "notes",
  "actions",
  "calculator",
  "units",
];

/** How many rows a section shows, scaled by Settings › Search box › Results per section. */
function count(normal) {
  let size = Services.prefs.getStringPref(SEARCH_PREFS.results, "normal");
  return size == "few" ? Math.min(3, normal) : size == "many" ? normal * 2 : normal;
}

function shows(type) {
  return Services.prefs.getBoolPref("twotoned.search.show." + type, true);
}
export const SEARCH_KEY_ID = SHORTCUTS.search.keyId;

const HTML_NS = "http://www.w3.org/1999/xhtml";
const OVERLAY_ID = "twotoned-search";
const STYLESHEET = "chrome://browser/content/twotoned/search.css";
const SETTINGS_URL = "about:twotoned";
const ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const RATES_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RATES_RETRY_MS = 10 * 60 * 1000;
const PLACES_DELAY_MS = 60;


const GROUP_TITLES = {
  address: "Go to",
  tabs: "Open tabs",
  places: "Bookmarks and history",
  notes: "Notes",
  actions: "Actions",
  answers: "Answers",
  search: "Search the web",
};

function words(text) {
  return text.toLowerCase().split(/\s+/).filter(Boolean);
}

function matchesAll(haystack, terms) {
  let h = haystack.toLowerCase();
  return terms.every(t => h.includes(t));
}

/** A URL for comparing: no fragment, no trailing slash, no "www.". */
function comparable(uri) {
  try {
    let u = uri.mutate().setRef("").finalize();
    return u.spec.replace(/\/$/, "").replace(/^(https?:\/\/)www\./, "$1");
  } catch {
    return null;
  }
}

function hostOf(uri) {
  try {
    return uri.host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export const TwoTonedSpotlight = {
  _initialized: false,
  _rates: null, // { date, rates, fetched }
  _ratesLoading: null,
  _ratesFailedAt: 0,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    Services.prefs.addObserver(SEARCH_PREFS.shortcut, this);
    Services.prefs.addObserver(SHORTCUTS.search.pref, this);
    // Firefox's shortcuts changed in Settings: recheck which one ours replaces.
    Services.obs.addObserver(this, SHORTCUTS_TOPIC);
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._setUpWindow(win);
      }
    }
  },

  observe(subject, topic) {
    if (topic == "browser-delayed-startup-finished") {
      this._setUpWindow(subject);
    } else if (topic == SHORTCUTS_TOPIC) {
      if (!subject.closed) {
        this._applyShortcut(subject);
      }
    } else if (topic == "nsPref:changed") {
      for (let win of Services.wm.getEnumerator("navigator:browser")) {
        this._applyShortcut(win);
      }
    }
  },

  /** Where results open: in a new tab with the Cmd+T shortcut, unless Settings say otherwise. */
  get _opensInNewTab() {
    let openIn = Services.prefs.getStringPref(SEARCH_PREFS.openIn, "auto");
    return openIn == "tab" || (openIn != "current" && this.shortcut == "t");
  },

  get shortcut() {
    let mode = Services.prefs.getStringPref(SEARCH_PREFS.shortcut, "k");
    return ["k", "t", "off"].includes(mode) ? mode : "k";
  },

  // ---- Shortcut ----

  _setUpWindow(win) {
    win.windowUtils.loadSheetUsingURIString(STYLESHEET, win.windowUtils.AUTHOR_SHEET);
    this._applyShortcut(win);
  },

  /**
   * Puts our key in place for the current mode and turns off the Firefox
   * key it replaces (and gives back the one it replaced before).
   */
  _applyShortcut(win) {
    let doc = win.document;
    let keyset = doc.getElementById("mainKeyset");
    if (!keyset) {
      return;
    }
    let mode = this.shortcut;
    let combo = mode == "t" ? "accel|T" : mode == "k" ? TwoTonedShortcuts.get("search") : "";

    // Give back the Firefox keys we turned off before.
    for (let key of doc.querySelectorAll("#mainKeyset key[data-twotoned-replaced]")) {
      key.removeAttribute("disabled");
      key.removeAttribute("data-twotoned-replaced");
    }
    for (let item of doc.querySelectorAll("#main-menubar [data-twotoned-key]")) {
      item.setAttribute("key", item.getAttribute("data-twotoned-key"));
      item.removeAttribute("data-twotoned-key");
    }

    // Turn off the Firefox key ours replaces (Cmd+K's "focus search" or
    // Cmd+T's new tab). On a Mac the menu bar has its own copy of the
    // shortcut: take it off the menu item too, so the two don't both fire.
    for (let key of TwoTonedShortcuts.firefoxKeys(doc, combo)) {
      key.setAttribute("disabled", "true");
      key.setAttribute("data-twotoned-replaced", "true");
      for (let item of doc.querySelectorAll(`#main-menubar [key="${key.id}"]`)) {
        item.setAttribute("data-twotoned-key", key.id);
        item.removeAttribute("key");
      }
    }

    // Adding or removing a <key> makes the keyset rebuild its handlers.
    doc.getElementById(SEARCH_KEY_ID)?.remove();
    let parsed = parseShortcut(combo);
    if (parsed) {
      let key = doc.createXULElement("key");
      key.id = SEARCH_KEY_ID;
      key.setAttribute("key", parsed.key);
      key.setAttribute("modifiers", parsed.modifiers.join(","));
      // Cmd+T must always be ours. Cmd+K stays like Firefox's: a web app that
      // uses it (Slack, GitHub) gets it first.
      if (mode == "t") {
        key.setAttribute("reserved", "true");
      }
      key.addEventListener("command", () => this.toggle(win));
      keyset.append(key);
    }
  },

  // ---- The box ----

  isOpen(win) {
    return !!win.document.getElementById(OVERLAY_ID);
  },

  toggle(win) {
    if (this.isOpen(win)) {
      this.close(win);
    } else {
      this.open(win);
    }
  },

  /**
   * Opens the box. newTab: Enter opens results in a new tab (Cmd+T mode).
   * Leave it out to follow the shortcut setting.
   */
  open(win, { newTab = this._opensInNewTab, text = "" } = {}) {
    let doc = win.document;
    if (this.isOpen(win)) {
      doc.getElementById(OVERLAY_ID).querySelector("input").select();
      return;
    }
    let state = {
      win,
      newTab,
      isPrivate: lazy.PrivateBrowsingUtils.isWindowPrivate(win),
      rows: [],
      selected: -1,
      generation: 0,
      placesTimer: null,
      engine: null,
      returnFocus: doc.activeElement,
    };
    let overlay = this._build(state);
    doc.body.append(overlay);
    state.input.value = text;
    state.input.focus();
    this._getEngine(state).then(() => this._update(state));
    this._update(state);
  },

  close(win, { focusPage = true } = {}) {
    let overlay = win.document.getElementById(OVERLAY_ID);
    if (!overlay) {
      return;
    }
    overlay.remove();
    if (focusPage) {
      win.gBrowser.selectedBrowser.focus();
    }
  },

  _build(state) {
    let doc = state.win.document;
    let el = (tag, props = {}) => Object.assign(doc.createElementNS(HTML_NS, tag), props);

    let overlay = el("div", { id: OVERLAY_ID });
    overlay.dataset.position =
      Services.prefs.getStringPref(SEARCH_PREFS.position, "middle") == "top" ? "top" : "middle";
    let box = el("div", { className: "twotoned-search-box" });
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Search");

    let input = el("input", {
      className: "twotoned-search-input",
      type: "text",
      spellcheck: false,
      autocomplete: "off",
      placeholder: state.newTab
        ? "Search, type an address, or press Enter for a blank tab"
        : "Search, type an address, or find a tab",
    });
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", OVERLAY_ID + "-list");
    input.setAttribute("aria-autocomplete", "list");

    let list = el("div", { className: "twotoned-search-list", id: OVERLAY_ID + "-list" });
    list.setAttribute("role", "listbox");

    let hint = el("div", { className: "twotoned-search-hint" });
    let mac = Services.appinfo.OS == "Darwin";
    hint.textContent = `↑↓ to choose · Enter to open · ${mac ? "⌘" : "Ctrl+"}Enter in a new tab · > actions · # notes · @ tabs · Esc to close`;

    hint.hidden = !Services.prefs.getBoolPref(SEARCH_PREFS.hints, true);
    box.append(input, list, hint);
    overlay.append(box);
    Object.assign(state, { overlay, input, list });

    overlay.addEventListener("mousedown", e => {
      if (e.target == overlay) {
        e.preventDefault();
        this.close(state.win);
      }
    });
    input.addEventListener("input", () => {
      state.userMoved = false;
      this._update(state);
    });
    input.addEventListener("keydown", e => this._onKey(state, e));
    list.addEventListener("mousemove", e => {
      let row = e.target.closest("[data-index]");
      if (row && Number(row.dataset.index) != state.selected) {
        this._select(state, Number(row.dataset.index), false);
      }
    });
    list.addEventListener("mousedown", e => e.preventDefault()); // keep focus in the box
    list.addEventListener("click", e => {
      let row = e.target.closest("[data-index]");
      if (row) {
        this._run(state, state.rows[Number(row.dataset.index)], {
          forceNewTab: e.metaKey || e.ctrlKey || e.button == 1,
        });
      }
    });
    return overlay;
  },

  _onKey(state, e) {
    let accel = Services.appinfo.OS == "Darwin" ? e.metaKey : e.ctrlKey;
    switch (e.key) {
      case "Escape":
        e.preventDefault();
        this.close(state.win);
        break;
      case "ArrowDown":
      case "ArrowUp": {
        e.preventDefault();
        let n = state.rows.length;
        if (n) {
          let step = e.key == "ArrowDown" ? 1 : -1;
          state.userMoved = true;
          this._select(state, (state.selected + step + n) % n);
        }
        break;
      }
      case "Tab":
        // Keep focus in the box; Tab moves like the arrows.
        e.preventDefault();
        if (state.rows.length) {
          let step = e.shiftKey ? -1 : 1;
          let n = state.rows.length;
          state.userMoved = true;
          this._select(state, (state.selected + step + n) % n);
        }
        break;
      case "Enter": {
        e.preventDefault();
        // Empty box: Enter opens a blank tab (Cmd+T mode), unless you picked
        // a result with the arrow keys, which opens that instead.
        if (!state.input.value.trim()) {
          let picked = state.userMoved && state.selected >= 0 && state.rows[state.selected];
          if (!picked && (state.newTab || !state.rows.length || state.selected < 0)) {
            this._openBlankTab(state);
            return;
          }
        }
        let row = state.rows[state.selected];
        if (row) {
          this._run(state, row, { forceNewTab: accel });
        }
        break;
      }
    }
  },

  _select(state, index, scroll = true) {
    state.selected = index;
    for (let row of state.list.querySelectorAll("[data-index]")) {
      let on = Number(row.dataset.index) == index;
      row.toggleAttribute("selected", on);
      row.setAttribute("aria-selected", on);
      if (on) {
        state.input.setAttribute("aria-activedescendant", row.id);
        if (scroll) {
          row.scrollIntoView({ block: "nearest" });
        }
      }
    }
  },

  async _getEngine(state) {
    try {
      state.engine = state.isPrivate
        ? await lazy.SearchService.getDefaultPrivate()
        : await lazy.SearchService.getDefault();
    } catch (e) {
      console.error("TwoToned: no search engine:", e);
    }
  },

  // ---- Results ----

  /** Builds the rows for what's typed. Places results arrive a moment later. */
  _update(state) {
    let raw = state.input.value;
    let text = raw.trim();
    let generation = ++state.generation;
    lazy.clearTimeout(state.placesTimer);

    let only = null;
    let query = text;
    let prefix = /^([>#@])\s*/.exec(text);
    if (prefix) {
      only = { ">": "actions", "#": "notes", "@": "tabs" }[prefix[1]];
      query = text.slice(prefix[0].length);
    }
    let terms = words(query);
    let groups = {};

    if (!only) {
      let address = this._address(state, text);
      if (address) {
        groups.address = [address];
      }
      state.address = address;
    } else {
      state.address = null;
    }

    if ((!only || only == "tabs") && shows("tabs")) {
      groups.tabs = this._tabs(state, terms, only ? null : state.address);
    }
    if ((!only || only == "notes") && shows("notes")) {
      groups.notes = this._notes(terms, !!only);
    }
    if ((!only || only == "actions") && shows("actions")) {
      groups.actions = this._actions(state, terms, !!only);
    }
    if (!only && text) {
      groups.answers = this._answers(state, text);
      groups.search = this._searchRow(state, text);
    }

    // The matching open tab comes first when you type its address.
    let order = ["tabs", "address", "places", "notes", "actions", "answers", "search"];
    if (!groups.tabs?.[0]?.exact) {
      order = ["address", "tabs", "places", "notes", "actions", "answers", "search"];
    }
    state.groups = groups;
    state.order = order;
    this._render(state);

    if (!only && terms.length && (shows("bookmarks") || shows("history"))) {
      state.placesTimer = lazy.setTimeout(async () => {
        let places = await this._places(state, terms).catch(e => {
          console.error("TwoToned: search couldn't read bookmarks and history:", e);
          return [];
        });
        if (generation == state.generation && this.isOpen(state.win)) {
          state.groups.places = places;
          this._render(state, true);
        }
      }, PLACES_DELAY_MS);
    }
  },

  _render(state, keepSelection = false) {
    let doc = state.win.document;
    let el = (tag, props = {}) => Object.assign(doc.createElementNS(HTML_NS, tag), props);
    let previous = keepSelection && state.userMoved ? state.rows[state.selected] : null;
    let rows = [];
    let children = [];
    for (let group of state.order) {
      let items = state.groups[group];
      if (!items?.length) {
        continue;
      }
      let header = el("div", { className: "twotoned-search-group", textContent: GROUP_TITLES[group] });
      header.setAttribute("role", "presentation");
      children.push(header);
      for (let item of items) {
        let index = rows.length;
        rows.push(item);
        let row = el("div", { className: "twotoned-search-row", id: `${OVERLAY_ID}-row-${index}` });
        row.dataset.index = index;
        row.dataset.kind = item.kind;
        row.setAttribute("role", "option");
        let icon = el("span", { className: "twotoned-search-icon", textContent: item.icon || "" });
        icon.setAttribute("aria-hidden", "true");
        let label = el("span", { className: "twotoned-search-label" });
        label.append(el("span", { className: "twotoned-search-title", textContent: item.title }));
        if (item.detail) {
          label.append(el("span", { className: "twotoned-search-detail", textContent: item.detail }));
        }
        row.append(icon, label);
        if (item.badge) {
          row.append(el("span", { className: "twotoned-search-badge", textContent: item.badge }));
        }
        children.push(row);
      }
    }
    if (!rows.length) {
      children.push(
        el("div", {
          className: "twotoned-search-empty",
          textContent: state.input.value.trim()
            ? "No matches"
            : shows("tabs")
              ? "No open tabs"
              : "Type to search",
        })
      );
    }
    state.list.replaceChildren(...children);
    state.rows = rows;
    let index = previous ? rows.indexOf(previous) : -1;
    if (index < 0) {
      index = this._defaultRow(state, rows);
    }
    this._select(state, index, false);
  },

  /**
   * The row Enter picks before you move: a strong match (an address, the
   * tab you typed, or a title that starts with what you typed), else the
   * answer to a sum, else the web search. With a > # @ prefix, the first row.
   */
  _defaultRow(state, rows) {
    if (!rows.length) {
      return -1;
    }
    let text = state.input.value.trim().toLowerCase();
    if (!text || /^[>#@]/.test(text)) {
      return 0;
    }
    let starts = s => !!s && s.toLowerCase().replace(/^www\./, "").startsWith(text);
    let strong = row => {
      switch (row.kind) {
        case "address":
          return true;
        case "tab":
          return row.exact || starts(row.title) || starts(hostOf(row.tab.linkedBrowser.currentURI));
        case "place":
          return starts(row.title) || starts(hostOf(row.uri));
        case "note":
          return starts(row.site);
        case "action":
          return starts(row.title);
      }
      return false;
    };
    let pick = rows.findIndex(strong);
    if (pick < 0) {
      pick = rows.findIndex(row => row.kind == "answer" && row.copy);
    }
    if (pick < 0) {
      pick = rows.findIndex(row => row.kind == "search");
    }
    return pick < 0 ? 0 : pick;
  },

  // ---- Sources ----

  /** A "Go to" row when the text is an address rather than a search. */
  _address(state, text) {
    if (!text || /^[>#@]/.test(text)) {
      return null;
    }
    let flags =
      Ci.nsIURIFixup.FIXUP_FLAG_ALLOW_KEYWORD_LOOKUP | Ci.nsIURIFixup.FIXUP_FLAG_FIX_SCHEME_TYPOS;
    if (state.isPrivate) {
      flags |= Ci.nsIURIFixup.FIXUP_FLAG_PRIVATE_CONTEXT;
    }
    let info;
    try {
      info = Services.uriFixup.getFixupURIInfo(text, flags);
    } catch {
      return null;
    }
    // A search, not an address
    if (info.keywordAsSent || info.keywordProviderName || !info.preferredURI) {
      return null;
    }
    let uri = info.preferredURI;
    if (!["http", "https", "about", "file", "view-source"].includes(uri.scheme)) {
      return null;
    }
    // A bare host ("roblox.com") counts as already open on any of its pages.
    let bareHost = !/[/?#]/.test(text.replace(/^[a-z]+:\/\//i, ""));
    return {
      kind: "address",
      icon: "↗",
      title: uri.displaySpec.replace(/\/$/, ""),
      detail: "Go to this address",
      uri,
      bareHost,
    };
  },

  /** Open tabs in windows like this one (private with private). */
  _tabs(state, terms, address) {
    let found = [];
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed || lazy.PrivateBrowsingUtils.isWindowPrivate(win) != state.isPrivate) {
        continue;
      }
      for (let tab of win.gBrowser.tabs) {
        if (tab.closing || tab.hidden) {
          continue;
        }
        let uri = tab.linkedBrowser.currentURI;
        let spec = uri?.displaySpec ?? "";
        let title = tab.label || spec;
        let exact = false;
        if (address) {
          exact = address.bareHost
            ? hostOf(uri) && hostOf(uri) == hostOf(address.uri)
            : comparable(uri) == comparable(address.uri);
        }
        if (!exact && terms.length && !matchesAll(title + " " + spec, terms)) {
          continue;
        }
        found.push({
          kind: "tab",
          icon: "▢",
          title,
          detail: spec,
          badge: tab.selected && win == state.win ? "This tab" : "Switch to tab",
          tab,
          exact,
          lastAccessed: tab.selected && win == state.win ? 0 : tab.lastAccessed || 0,
        });
      }
    }
    // Exact matches first, then the most recently used.
    found.sort((a, b) => b.exact - a.exact || b.lastAccessed - a.lastAccessed);
    let result = found.slice(0, count(terms.length ? 6 : 8));
    // You typed the address of a tab that's open: offer it again as a new tab.
    if (result[0]?.exact) {
      result.splice(1, 0, {
        kind: "duplicate",
        icon: "+",
        title: "Open in a new tab anyway",
        detail: address.title,
        uri: address.uri,
      });
    }
    return result;
  },

  async _places(state, terms) {
    let db = await lazy.PlacesUtils.promiseDBConnection();
    let params = {};
    // Bookmarks, pages from history, or both, as Settings say.
    let which = !shows("history")
      ? "b.id IS NOT NULL"
      : !shows("bookmarks")
        ? "h.visit_count > 0 AND NOT EXISTS (SELECT 1 FROM moz_bookmarks bb WHERE bb.fk = h.id AND bb.type = 1)"
        : "(h.visit_count > 0 OR b.id IS NOT NULL)";
    let clauses = terms.slice(0, 8).map((term, i) => {
      params["w" + i] = term.toLowerCase();
      return `(instr(lower(h.url), :w${i}) > 0 OR instr(lower(COALESCE(b.title, h.title, '')), :w${i}) > 0)`;
    });
    let rows = await db.executeCached(
      `SELECT h.url, COALESCE(MAX(b.title), h.title) AS title, COUNT(b.id) > 0 AS bookmarked
       FROM moz_places h
       LEFT JOIN moz_bookmarks b ON b.fk = h.id AND b.type = 1
       WHERE h.hidden = 0 AND ${which}
         AND substr(h.url, 1, 6) <> 'place:' AND ${clauses.join(" AND ")}
       GROUP BY h.id
       ORDER BY h.frecency DESC
       LIMIT 20`,
      params
    );
    // Pages already open show up as tabs, not twice.
    let open = new Set();
    for (let row of state.rows) {
      if (row.kind == "tab") {
        open.add(comparable(row.tab.linkedBrowser.currentURI));
      }
    }
    let address = state.address ? comparable(state.address.uri) : null;
    let out = [];
    for (let row of rows) {
      let url = row.getResultByName("url");
      let uri;
      try {
        uri = Services.io.newURI(url);
      } catch {
        continue;
      }
      let key = comparable(uri);
      if (open.has(key) || key == address) {
        continue;
      }
      open.add(key);
      let bookmarked = !!row.getResultByName("bookmarked");
      out.push({
        kind: "place",
        icon: bookmarked ? "★" : "🕘",
        title: row.getResultByName("title") || uri.displaySpec,
        detail: uri.displaySpec,
        uri,
      });
      if (out.length >= count(6)) {
        break;
      }
    }
    return out;
  },

  _notes(terms, showAll) {
    if (!terms.length && !showAll) {
      return [];
    }
    return TwoTonedNotes.list()
      .filter(note => !terms.length || matchesAll(note.site + " " + note.text, terms))
      .slice(0, count(4))
      .map(note => ({
        kind: "note",
        icon: "✎",
        title: `Note for ${note.site}`,
        detail: note.text.trim().split("\n")[0].slice(0, 120),
        site: note.site,
      }));
  },

  /** Things TwoToned and Firefox can do, for what's on screen now. */
  _actionList(state) {
    let win = state.win;
    let doc = win.document;
    let browser = win.gBrowser.selectedBrowser;
    let site = TwoTonedSites.siteForURI(browser.currentURI);
    let cmd = id => () => doc.getElementById(id)?.doCommand();
    let reload = () => win.BrowserCommands.reload();
    let settings = (hash, title, keywords) => ({
      title,
      keywords: "settings preferences options " + keywords,
      icon: "⚙",
      run: () => this._openSettings(win, hash),
    });
    let list = [
      { title: "New tab", keywords: "blank open", icon: "+", run: () => this._openBlankTab(state) },
      !state.isPrivate && {
        title: "New burner tab",
        keywords: "temporary forget throwaway container",
        icon: "🔥",
        run: () => TwoTonedBurner.open(win),
      },
      { title: "New window", keywords: "open", icon: "▣", run: cmd("cmd_newNavigator") },
      { title: "New private window", keywords: "incognito open", icon: "◐", run: cmd("Tools:PrivateBrowsing") },
      { title: "Reopen closed tab", keywords: "undo restore", icon: "↶", run: cmd("History:UndoCloseTab") },
      site && {
        title: TwoTonedNotes.isOpen(win) ? "Hide notes" : `Notes for ${site}`,
        keywords: "site note notes write",
        icon: "✎",
        run: () => TwoTonedNotes.toggle(win),
      },
      site &&
        !state.isPrivate && {
          title: TwoTonedSites.isTrusted(site) ? `Stop trusting ${site}` : `Trust ${site}`,
          keywords: "trusted site keep login cookies",
          icon: "✓",
          run: () => TwoTonedSites.setTrusted(site, !TwoTonedSites.isTrusted(site)),
        },
      site &&
        !state.isPrivate && {
          title: TwoTonedSites.isFixed(site) ? `Undo "Fix this page" on ${site}` : "Fix this page",
          keywords: "broken site protection tracking",
          icon: "🔧",
          run: () => {
            TwoTonedSites.setFixed(site, !TwoTonedSites.isFixed(site));
            reload();
          },
        },
      site &&
        TwoTonedDark.active && {
          title: TwoTonedDark.isOff(site, state.isPrivate)
            ? `Make ${site} dark`
            : `Show ${site} in its own colors`,
          keywords: "dark website mode colors light",
          icon: "◑",
          run: () =>
            TwoTonedDark.setOff(site, !TwoTonedDark.isOff(site, state.isPrivate), state.isPrivate),
        },
      {
        title:
          Services.prefs.getStringPref(ACCENT_PREFS.mode, "dark") == "light"
            ? "Switch to dark mode"
            : "Switch to light mode",
        keywords: "theme appearance dark light mode",
        icon: "☀",
        run: () =>
          Services.prefs.setStringPref(
            ACCENT_PREFS.mode,
            Services.prefs.getStringPref(ACCENT_PREFS.mode, "dark") == "light" ? "dark" : "light"
          ),
      },
      { title: "Clear recent history", keywords: "delete forget cookies cache sanitize", icon: "🧹", run: cmd("Tools:Sanitize") },
      { title: "Downloads", keywords: "files", icon: "↓", run: cmd("Tools:Downloads") },
      { title: "Bookmark this page", keywords: "star save favorite", icon: "★", run: () => win.PlacesCommandHook.bookmarkPage() },
      { title: "Show all bookmarks", keywords: "library manage organize", icon: "★", run: () => win.PlacesCommandHook.showPlacesOrganizer("AllBookmarks") },
      { title: "Show all history", keywords: "library", icon: "🕘", run: () => win.PlacesCommandHook.showPlacesOrganizer("History") },
      { title: "Reader view", keywords: "read article", icon: "📖", run: cmd("View:ReaderView") },
      {
        title: lazy.TwoTonedPopOut.isPoppedOut(win) ? "Pop video back in" : "Pop out video",
        keywords: "picture in picture pip video float window",
        icon: "⧉",
        run: () => {
          if (!lazy.TwoTonedPopOut.toggle(win)) {
            lazy.TwoTonedUI.toast(win, "There's no video on this page to pop out.");
          }
        },
      },
      {
        title: "Put other tabs to sleep",
        keywords: "unload memory free sleep tabs suspend",
        icon: "☾",
        run: async () =>
          lazy.TwoTonedUI.toast(win, lazy.sleptMessage(await lazy.TwoTonedTabSleep.sleepOtherTabs(win))),
      },
      !state.isPrivate && {
        title: !lazy.TwoTonedClaude.isOn
          ? "Turn on Claude for this session"
          : lazy.TwoTonedClaude.isShared(win.gBrowser.selectedTab)
            ? "Stop sharing this tab with Claude"
            : "Share this tab with Claude",
        keywords: "claude ai assistant share tab mcp",
        icon: "✦",
        run: async () => {
          let claude = lazy.TwoTonedClaude;
          let tab = win.gBrowser.selectedTab;
          if (!claude.isOn) {
            await claude.turnOn();
          } else if (claude.isShared(tab)) {
            claude.unshare(tab);
          } else if (!claude.share(tab)) {
            lazy.TwoTonedUI.toast(win, "Only website tabs can be shared, not private windows or burner tabs.");
          }
        },
      },
      lazy.TwoTonedLock.mode != "off" && {
        title: "Lock TwoToned now",
        keywords: "app lock touch id password hello hide away",
        icon: "🔒",
        run: () => lazy.TwoTonedLock.lockNow(),
      },
      { title: "Mute or unmute tab", keywords: "sound audio", icon: "🔇", run: cmd("cmd_toggleMute") },
      { title: "Take a screenshot", keywords: "capture image", icon: "⌗", run: cmd("Browser:Screenshot") },
      { title: "Print", keywords: "pdf", icon: "⎙", run: cmd("cmd_print") },
      { title: "Add-ons and themes", keywords: "extensions", icon: "🧩", run: cmd("Tools:Addons") },
      { title: "Extensions", keywords: "addons ublock puzzle", icon: "🧩", run: cmd("cmd_openUnifiedExtensionsPanel") },
      settings("", "TwoToned settings", ""),
      settings("#appearance", "Appearance settings", "theme color accent dark light"),
      settings("#tabs", "Tab settings", "vertical horizontal layout sleep sleeping unload memory"),
      settings("#video", "Video pop-out settings", "picture in picture pip video"),
      settings("#lock", "App lock settings", "touch id password windows hello lock"),
      settings("#claude", "Claude settings", "claude ai assistant mcp connect"),
      settings("#privacy", "Privacy settings", "dns cookies fingerprinting link cleaning"),
      settings("#clipboard", "Clipboard and permission settings", "camera microphone location"),
      settings("#search", "Search box settings", "shortcut cmd k t currency"),
      settings("#notes", "Notes settings", "panel side"),
      settings("#shortcuts", "Shortcut settings", "keyboard keys hotkeys"),
      settings("#newtab", "New tab settings", "background image wallpaper shortcuts"),
      settings("#menu", "TwoToned menu settings", "order reorder extensions toolbar"),
      settings("#account", "Firefox account settings", "sign in sync mozilla"),
      settings("#safety", "Safety settings", "dangerous sites downloads lookalike"),
      settings("#sitecheck", "Site check keys", "api google virustotal urlhaus"),
      settings("#sites", "Site lists", "trusted fixed allowed"),
      settings("#data", "Saved data", "storage delete clear cache size"),
      settings("#export", "Export and import", "backup restore move computer file"),
      settings("#updates", "Updates", "version"),
    ];
    return list.filter(Boolean);
  },

  _actions(state, terms, showAll) {
    if (!showAll && (!terms.length || terms.join(" ").length < 2)) {
      return [];
    }
    let out = this._actionList(state).filter(action => {
      if (!terms.length) {
        return true;
      }
      let hay = (action.title + " " + action.keywords).toLowerCase();
      // Every word must start a word in the title or keywords.
      return terms.every(t => new RegExp("(^|[^a-z0-9])" + t.replace(/[^a-z0-9]/g, "\\$&")).test(hay));
    });
    return out.slice(0, showAll ? 40 : count(5)).map(action => ({
      kind: "action",
      icon: action.icon,
      title: action.title,
      action,
    }));
  },

  _answers(state, text) {
    let rates = this._ratesIfFresh();
    let found = [];
    let unit = shows("units") ? convertUnits(text) : null;
    if (unit) {
      found.push(unit);
    }
    let currencyOn = Services.prefs.getBoolPref(SEARCH_PREFS.currency, true);
    let money = !unit && currencyOn ? parseCurrency(text) : null;
    let converted = money && convertCurrency(money, rates);
    if (converted) {
      found.push(converted);
    }
    let sum = shows("calculator") ? calculate(text) : null;
    if (sum) {
      found.push(sum);
    }
    let wantsMoney = money && !converted;
    if (wantsMoney) {
      if (!rates && Date.now() - this._ratesFailedAt < RATES_RETRY_MS) {
        found.unshift({ kind: "pending", label: "Couldn't get exchange rates", detail: "Check your connection and try again in a few minutes" });
      } else if (!rates) {
        this._loadRates().then(() => {
          if (this.isOpen(state.win) && state.input.value.trim() == text) {
            this._update(state);
          }
        });
        found.unshift({ kind: "pending", label: "Getting today's exchange rates…", detail: "From the European Central Bank" });
      }
    }
    return found.map(answer => ({
      kind: "answer",
      icon: answer.kind == "currency" ? "¤" : answer.kind == "unit" ? "⇄" : answer.kind == "pending" ? "…" : "=",
      title: answer.label,
      detail: answer.copy ? [answer.detail, "Enter copies the result"].filter(Boolean).join(" · ") : answer.detail,
      copy: answer.copy,
    }));
  },

  _searchRow(state, text) {
    let name = state.engine?.name ?? "the web";
    return [
      {
        kind: "search",
        icon: "⌕",
        title: `Search ${name} for “${text}”`,
        text,
      },
    ];
  },

  // ---- Doing it ----

  _run(state, row, { forceNewTab = false } = {}) {
    let win = state.win;
    let newTab = forceNewTab || state.newTab;
    let where = newTab ? "tab" : "current";
    switch (row.kind) {
      case "address":
      case "place":
        this.close(win, { focusPage: false });
        this._openURI(win, row.uri, where);
        break;
      case "duplicate":
        this.close(win, { focusPage: false });
        this._openURI(win, row.uri, "tab");
        break;
      case "tab": {
        this.close(win, { focusPage: false });
        let tabWin = row.tab.documentGlobal;
        tabWin.gBrowser.selectedTab = row.tab;
        tabWin.focus();
        tabWin.gBrowser.selectedBrowser.focus();
        break;
      }
      case "note":
        this.close(win, { focusPage: false });
        this._openNote(state, row.site, newTab);
        break;
      case "action":
        this.close(win);
        try {
          row.action.run();
        } catch (e) {
          console.error("TwoToned: search action failed:", e);
        }
        break;
      case "answer":
        if (row.copy) {
          Cc["@mozilla.org/widget/clipboardhelper;1"]
            .getService(Ci.nsIClipboardHelper)
            .copyString(row.copy);
          this.close(win);
        }
        break;
      case "search":
        this.close(win, { focusPage: false });
        this._search(state, row.text, where);
        break;
    }
  },

  _openURI(win, uri, where) {
    if (where == "tab" && this._burnerNewTabs(win)) {
      TwoTonedBurner.open(win, uri.spec);
      return;
    }
    win.openTrustedLinkIn(uri.spec, where, {
      inBackground: false,
      private: lazy.PrivateBrowsingUtils.isWindowPrivate(win),
    });
    win.gBrowser.selectedBrowser.focus();
  },

  _search(state, text, where) {
    let engine = state.engine;
    let submission = engine?.getSubmission(text);
    if (!submission) {
      return;
    }
    if (where == "tab" && !submission.postData && this._burnerNewTabs(state.win)) {
      TwoTonedBurner.open(state.win, submission.uri.spec);
      return;
    }
    state.win.openTrustedLinkIn(submission.uri.spec, where, {
      postData: submission.postData,
      inBackground: false,
    });
    state.win.gBrowser.selectedBrowser.focus();
  },

  _burnerNewTabs(win) {
    return TwoTonedBurner.newTabsAreBurners && !lazy.PrivateBrowsingUtils.isWindowPrivate(win);
  },

  _openBlankTab(state) {
    this.close(state.win, { focusPage: false });
    // The command the + button uses, so a blank tab works as usual.
    state.win.BrowserCommands.openTab();
  },

  /** Opens the site (or its open tab) with its notes panel. */
  _openNote(state, site, newTab) {
    let win = state.win;
    let existing = this._tabs(state, [], null).find(
      row => TwoTonedSites.siteForURI(row.tab.linkedBrowser.currentURI) == site
    );
    if (existing) {
      let tabWin = existing.tab.documentGlobal;
      tabWin.gBrowser.selectedTab = existing.tab;
      tabWin.focus();
      TwoTonedNotes.open(tabWin);
      return;
    }
    win.openTrustedLinkIn("https://" + site + "/", newTab ? "tab" : "current", { inBackground: false });
    TwoTonedNotes.open(win);
  },

  _openSettings(win, hash) {
    win.switchToTabHavingURI(SETTINGS_URL + hash, true, {
      ignoreFragment: "whenComparingAndReplace",
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  },

  // ---- Exchange rates ----

  get _ratesFile() {
    return PathUtils.join(PathUtils.profileDir, "exchange-rates.json");
  },

  /** Deletes the saved exchange rates (Settings › Saved data). Fetched again by the next currency sum. */
  async forgetRates() {
    await this._ratesLoading?.catch(() => {});
    this._rates = null;
    this._ratesFailedAt = 0;
    await IOUtils.remove(this._ratesFile, { ignoreAbsent: true });
  },

  _ratesIfFresh() {
    let r = this._rates;
    return r && Date.now() - r.fetched < RATES_MAX_AGE_MS ? r : null;
  },

  /** Reads saved rates, or fetches today's table. Resolves true when there are fresh rates. */
  _loadRates() {
    if (this._ratesLoading) {
      return this._ratesLoading;
    }
    this._ratesLoading = (async () => {
      if (!this._rates) {
        try {
          let saved = await IOUtils.readJSON(this._ratesFile);
          if (saved?.rates && Number.isFinite(saved.fetched)) {
            this._rates = saved;
          }
        } catch {}
      }
      if (this._ratesIfFresh()) {
        return true;
      }
      if (Date.now() - this._ratesFailedAt < RATES_RETRY_MS) {
        return false;
      }
      try {
        let controller = new AbortController();
        let timer = lazy.setTimeout(() => controller.abort(), 10000);
        let response = await fetch(ECB_URL, {
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
        });
        lazy.clearTimeout(timer);
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        let parsed = parseEcbRates(await response.text());
        if (!parsed) {
          throw new Error("no rates in the response");
        }
        this._rates = { ...parsed, fetched: Date.now() };
        await IOUtils.writeJSON(this._ratesFile, this._rates, {
          tmpPath: this._ratesFile + ".tmp",
        }).catch(() => {});
        return true;
      } catch (e) {
        this._ratesFailedAt = Date.now();
        console.warn("TwoToned: couldn't get exchange rates:", e);
        return false;
      }
    })().finally(() => {
      this._ratesLoading = null;
    });
    return this._ratesLoading;
  },
};

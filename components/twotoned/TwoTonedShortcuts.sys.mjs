/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Keyboard shortcuts you can set, change or turn off in Settings › Shortcuts:
 * TwoToned's own, and the common ones of Firefox's. Each is kept in a pref as
 * "modifiers|key", such as "accel,alt|N" (accel is Cmd on a Mac, Ctrl
 * elsewhere); an empty pref means off. New TwoToned shortcuts start unset.
 *
 * TwoToned's: features call register() once per window; the <key> is rebuilt
 * when the pref changes. Firefox's: setUpFirefoxKeys() changes Firefox's own
 * <key> in place, so its command, menu item and Mac menu bar entry follow.
 * Changing a <key> makes the keyset rebuild its handlers straight away.
 */

/** Settings › Shortcuts shows the shortcuts in these groups, in this order. */
export const SHORTCUT_SECTIONS = [
  "TwoToned",
  "This site",
  "Appearance",
  "Tabs and windows",
  "Pages",
  "Bookmarks, history and tools",
];

/**
 * TwoToned's own shortcuts. fallback is the default ("" = none: new ones
 * start unset, for you to pick in Settings).
 */
const OWN = {
  search: { section: "TwoToned", fallback: "accel|K", label: "Open the search box" },
  notes: { section: "TwoToned", fallback: "accel,alt|N", label: "Show or hide site notes" },
  burner: { section: "TwoToned", fallback: "accel,alt|B", label: "New burner tab" },
  menu: { section: "TwoToned", fallback: "", label: "Open the TwoToned menu" },
  settings: { section: "TwoToned", fallback: "", label: "Open TwoToned settings" },
  lockNow: { section: "TwoToned", fallback: "", label: "Lock TwoToned now (when App lock is on)" },
  trust: { section: "This site", fallback: "", label: "Trust or stop trusting this site" },
  relax: { section: "This site", fallback: "", label: "Relax fingerprinting protection on this site" },
  fix: { section: "This site", fallback: "", label: "Fix this page (or undo it)" },
  darkSite: { section: "This site", fallback: "", label: "Dark website on or off for this site" },
  newAccount: { section: "This site", fallback: "", label: "Use another account on this site" },
  nextAccount: { section: "This site", fallback: "", label: "Switch to this site's next account" },
  mode: { section: "Appearance", fallback: "", label: "Switch between dark and light mode" },
  darkWebsites: { section: "Appearance", fallback: "", label: "Make websites dark, on or off" },
  popOut: { section: "Pages", fallback: "", label: "Pop out the video (or back in)" },
  sleepOthers: { section: "Tabs and windows", fallback: "", label: "Put other tabs to sleep" },
};

/**
 * Firefox's own shortcuts you can change. keyIds: Firefox's <key>, the first
 * one this platform has. Their defaults are Firefox's, read from the window.
 */
const FIREFOX = {
  newTab: { section: "Tabs and windows", label: "New tab", keyIds: ["key_newNavigatorTab"] },
  closeTab: { section: "Tabs and windows", label: "Close tab", keyIds: ["key_close"] },
  reopenTab: { section: "Tabs and windows", label: "Reopen closed tab", keyIds: ["key_restoreLastClosedTabOrWindowOrSession"] },
  duplicateTab: { section: "Tabs and windows", label: "Duplicate tab", keyIds: ["key_duplicateTab"] },
  copyAddress: { section: "Tabs and windows", label: "Copy the page's address", keyIds: ["key_copyTabURL"] },
  muteTab: { section: "Tabs and windows", label: "Mute or unmute tab", keyIds: ["key_toggleMute"] },
  listTabs: { section: "Tabs and windows", label: "Search open tabs (Firefox's list)", keyIds: ["key_searchTabs"] },
  sidebar: { section: "Tabs and windows", label: "Show or hide the sidebar", keyIds: ["toggleSidebarKb"] },
  newWindow: { section: "Tabs and windows", label: "New window", keyIds: ["key_newNavigator"] },
  newPrivate: { section: "Tabs and windows", label: "New private window", keyIds: ["key_privatebrowsing"] },
  closeWindow: { section: "Tabs and windows", label: "Close window", keyIds: ["key_closeWindow"] },
  addressBar: { section: "Pages", label: "Go to the address bar", keyIds: ["focusURLBar"] },
  reload: { section: "Pages", label: "Reload", keyIds: ["key_reload"] },
  back: { section: "Pages", label: "Back", keyIds: ["goBackKb"] },
  forward: { section: "Pages", label: "Forward", keyIds: ["goForwardKb"] },
  find: { section: "Pages", label: "Find in page", keyIds: ["key_find"] },
  zoomIn: { section: "Pages", label: "Zoom in", keyIds: ["key_fullZoomEnlarge"] },
  zoomOut: { section: "Pages", label: "Zoom out", keyIds: ["key_fullZoomReduce"] },
  zoomReset: { section: "Pages", label: "Reset zoom", keyIds: ["key_fullZoomReset"] },
  readerView: { section: "Pages", label: "Reader view", keyIds: ["key_toggleReaderMode"] },
  pip: { section: "Pages", label: "Picture-in-picture", keyIds: ["key_togglePictureInPicture"] },
  screenshot: { section: "Pages", label: "Take a screenshot", keyIds: ["key_screenshot"] },
  print: { section: "Pages", label: "Print", keyIds: ["printKb"] },
  savePage: { section: "Pages", label: "Save page", keyIds: ["key_savePage"] },
  bookmarkPage: { section: "Bookmarks, history and tools", label: "Bookmark this page", keyIds: ["addBookmarkAsKb"] },
  bookmarksSidebar: { section: "Bookmarks, history and tools", label: "Bookmarks in the sidebar", keyIds: ["viewBookmarksSidebarKb"] },
  allBookmarks: { section: "Bookmarks, history and tools", label: "Show all bookmarks", keyIds: ["manBookmarkKb"] },
  historySidebar: { section: "Bookmarks, history and tools", label: "History in the sidebar", keyIds: ["key_gotoHistory"] },
  allHistory: { section: "Bookmarks, history and tools", label: "Show all history", keyIds: ["showAllHistoryKb"] },
  clearHistory: { section: "Bookmarks, history and tools", label: "Clear recent history", keyIds: ["key_sanitize_mac", "key_sanitize"] },
  downloads: { section: "Bookmarks, history and tools", label: "Downloads", keyIds: ["key_openDownloads"] },
  addons: { section: "Bookmarks, history and tools", label: "Add-ons and themes", keyIds: ["key_openAddons"] },
  firefoxSettings: { section: "Bookmarks, history and tools", label: "Firefox settings", keyIds: ["key_preferencesCmdMac"] },
};

/**
 * Every shortcut in Settings › Shortcuts. Each is kept in a pref as
 * "modifiers|key" ("" = off). TwoToned's: twotoned.shortcut.<name>.
 * Firefox's: twotoned.shortcut.firefox.<name>, unset = Firefox's own.
 */
export const SHORTCUTS = {};
for (let [name, def] of Object.entries(OWN)) {
  SHORTCUTS[name] = { ...def, pref: `twotoned.shortcut.${name}`, keyId: `twotoned-key-${name}` };
}
for (let [name, def] of Object.entries(FIREFOX)) {
  // fallback is filled in from the first window (Firefox's own shortcut there).
  SHORTCUTS[name] = { ...def, firefox: true, pref: `twotoned.shortcut.firefox.${name}`, fallback: "" };
}
export const FIREFOX_SHORTCUTS_PREFIX = "twotoned.shortcut.firefox.";
export const SHORTCUTS_TOPIC = "twotoned-shortcuts-changed";

const MODIFIER_ORDER = ["accel", "control", "alt", "shift"];

// Keys without a character, as XUL names them, and how they're shown.
const VK_NAMES = {
  VK_LEFT: "←",
  VK_RIGHT: "→",
  VK_UP: "↑",
  VK_DOWN: "↓",
  VK_BACK: "⌫",
  VK_DELETE: "⌦",
  VK_HOME: "Home",
  VK_END: "End",
  VK_PAGE_UP: "Page Up",
  VK_PAGE_DOWN: "Page Down",
  VK_ESCAPE: "Esc",
  VK_TAB: "Tab",
  VK_RETURN: "Return",
};
for (let i = 1; i <= 12; i++) {
  VK_NAMES[`VK_F${i}`] = `F${i}`;
}
// event.key → XUL keycode, for recording.
const EVENT_KEYS = {
  ArrowLeft: "VK_LEFT",
  ArrowRight: "VK_RIGHT",
  ArrowUp: "VK_UP",
  ArrowDown: "VK_DOWN",
  Backspace: "VK_BACK",
  Delete: "VK_DELETE",
  Home: "VK_HOME",
  End: "VK_END",
  PageUp: "VK_PAGE_UP",
  PageDown: "VK_PAGE_DOWN",
};
for (let i = 1; i <= 12; i++) {
  EVENT_KEYS[`F${i}`] = `VK_F${i}`;
}

/** { modifiers: ["accel", "alt"], key: "N" } or null when off or unreadable. key may be a VK_ name. */
export function parseShortcut(value) {
  let m = /^([a-z,]*)\|(VK_[A-Z0-9_]+|.)$/u.exec(value ?? "");
  if (!m) {
    return null;
  }
  let modifiers = m[1].split(",").filter(Boolean);
  if (modifiers.some(mod => !MODIFIER_ORDER.includes(mod))) {
    return null;
  }
  let key = m[2].length > 1 ? m[2] : m[2].toUpperCase();
  // Without a modifier only F-keys make sense (F5 reloads).
  if (!modifiers.length && !/^VK_F\d+$/.test(key)) {
    return null;
  }
  if (key.length > 1 && !VK_NAMES[key]) {
    return null;
  }
  modifiers.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
  return { modifiers, key };
}

export function formatShortcut(value, mac = Services.appinfo.OS == "Darwin") {
  let parsed = typeof value == "string" ? parseShortcut(value) : value;
  if (!parsed) {
    return "Off";
  }
  let key = parsed.key == " " ? "Space" : (VK_NAMES[parsed.key] ?? parsed.key);
  if (mac) {
    let symbols = { control: "⌃", alt: "⌥", shift: "⇧", accel: "⌘" };
    return parsed.modifiers.map(m => symbols[m]).join("") + key;
  }
  let names = { accel: "Ctrl", control: "Ctrl", alt: "Alt", shift: "Shift" };
  return [...new Set(parsed.modifiers.map(m => names[m])), key].join("+");
}

/** The pref value for a key press, or null if it can't be a shortcut. */
export function shortcutFromEvent(event, mac = Services.appinfo.OS == "Darwin") {
  let key = EVENT_KEYS[event.key] ?? event.key;
  if (!key || (key.length != 1 && !VK_NAMES[key])) {
    return null;
  }
  // With Option held, a Mac types a symbol (⌥N is "˜"): use the key's own letter.
  let code = /^(?:Key([A-Z])|Digit(\d))$/.exec(event.code ?? "");
  if (code) {
    key = code[1] ?? code[2];
  }
  let modifiers = [];
  if (mac ? event.metaKey : event.ctrlKey) {
    modifiers.push("accel");
  }
  if (mac && event.ctrlKey) {
    modifiers.push("control");
  }
  if (event.altKey) {
    modifiers.push("alt");
  }
  if (event.shiftKey) {
    modifiers.push("shift");
  }
  // Needs Cmd/Ctrl (or Ctrl on a Mac), so typing in a page isn't taken over.
  // F-keys are the exception.
  if (!modifiers.includes("accel") && !modifiers.includes("control") && !/^VK_F\d+$/.test(key)) {
    return null;
  }
  return `${modifiers.join(",")}|${key.length > 1 ? key : key.toUpperCase()}`;
}

function sameShortcut(a, b) {
  return (
    a &&
    b &&
    a.key == b.key &&
    a.modifiers.length == b.modifiers.length &&
    a.modifiers.every(m => b.modifiers.includes(m))
  );
}

/** A <key> element's shortcut as a pref value ("" if it has none). */
function keyValue(key, attrs = null) {
  let get = name => (attrs ? attrs[name] : key.getAttribute(name));
  let letter = get("key") || get("keycode");
  if (!letter) {
    return "";
  }
  let mods = (get("modifiers") ?? "").split(/[\s,]+/).filter(Boolean);
  return parseShortcut(`${mods.join(",")}|${letter}`) ? `${mods.join(",")}|${letter}` : "";
}

/** Sets a <key>'s shortcut ("" or null clears it, so it never fires). */
function setKeyElement(key, parsed) {
  key.removeAttribute("key");
  key.removeAttribute("keycode");
  key.removeAttribute("modifiers");
  if (!parsed) {
    return;
  }
  key.setAttribute(parsed.key.length > 1 ? "keycode" : "key", parsed.key);
  if (parsed.modifiers.length) {
    key.setAttribute("modifiers", parsed.modifiers.join(","));
  }
}

// Firefox's own attributes on the <key>s we change, so Reset gives them back.
const ORIGINALS = new WeakMap();
const KEY_ATTRS = ["key", "keycode", "modifiers", "data-l10n-id"];

function remember(key) {
  if (!ORIGINALS.has(key)) {
    ORIGINALS.set(key, Object.fromEntries(KEY_ATTRS.map(a => [a, key.getAttribute(a)])));
  }
  return ORIGINALS.get(key);
}

function restore(key) {
  let original = ORIGINALS.get(key);
  if (!original) {
    return;
  }
  for (let [attr, value] of Object.entries(original)) {
    if (value == null) {
      key.removeAttribute(attr);
    } else if (key.getAttribute(attr) != value) {
      key.setAttribute(attr, value);
    }
  }
}

export const TwoTonedShortcuts = {
  /** The shortcut in use ("" when off). */
  get(name) {
    let def = SHORTCUTS[name];
    return Services.prefs.getStringPref(def.pref, def.fallback);
  },

  set(name, value) {
    Services.prefs.setStringPref(SHORTCUTS[name].pref, value ?? "");
  },

  reset(name) {
    Services.prefs.clearUserPref(SHORTCUTS[name].pref);
  },

  isDefault(name) {
    return !Services.prefs.prefHasUserValue(SHORTCUTS[name].pref);
  },

  /**
   * What already uses the shortcut: another shortcut's label ("Firefox: New
   * tab" for Firefox's), "Firefox" for one of Firefox's we don't list, or null.
   */
  conflict(name, value) {
    let wanted = parseShortcut(value);
    if (!wanted) {
      return null;
    }
    let searchMode = Services.prefs.getStringPref("twotoned.search.shortcut", "k");
    // The search box in place of Cmd+T.
    if (name != "search" && searchMode == "t" && sameShortcut(wanted, parseShortcut("accel|T"))) {
      return SHORTCUTS.search.label;
    }
    for (let [other, def] of Object.entries(SHORTCUTS)) {
      // The search box's own shortcut is only in use in its "k" mode.
      if (other == "search" && searchMode != "k") {
        continue;
      }
      if (other != name && sameShortcut(wanted, parseShortcut(this.get(other)))) {
        return def.firefox ? `Firefox: ${def.label}` : def.label;
      }
    }
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    // A Firefox key we turned off ourselves still belongs to Firefox.
    let theirs = win ? this.firefoxKeys(win.document, value, { includeReplaced: true }) : [];
    let mine = win ? this._managedKeys(win.document, name) : new Set();
    return theirs.some(
      key =>
        !mine.has(key) &&
        (key.getAttribute("disabled") != "true" || key.hasAttribute("data-twotoned-replaced"))
    )
      ? "Firefox"
      : null;
  },

  /** The <key>s that belong to a listed shortcut (its own, and its aliases). */
  _managedKeys(doc, onlyName = null) {
    let keys = new Set();
    for (let [name, def] of Object.entries(SHORTCUTS)) {
      if (!def.firefox || (onlyName && onlyName != name)) {
        continue;
      }
      let key = this._firefoxKey(doc, def);
      if (key) {
        keys.add(key);
        for (let alias of this._aliases(key)) {
          keys.add(alias);
        }
      }
    }
    return keys;
  },

  /** Firefox's own <key> elements for the shortcut (not TwoToned's). */
  firefoxKeys(doc, value, { includeReplaced = false } = {}) {
    let wanted = parseShortcut(value);
    if (!wanted) {
      return [];
    }
    let ours = new Set(
      Object.values(SHORTCUTS)
        .filter(def => !def.firefox)
        .map(def => def.keyId)
    );
    return [...doc.querySelectorAll("keyset key[key], keyset key[keycode]")].filter(key => {
      if (ours.has(key.id)) {
        return false;
      }
      if (key.getAttribute("disabled") == "true" && !(includeReplaced && key.hasAttribute("data-twotoned-replaced"))) {
        return false;
      }
      return sameShortcut(wanted, parseShortcut(keyValue(key)));
    });
  },

  /**
   * Adds the shortcut's <key> to the window and keeps it up to date.
   * onChange(win) runs after each rebuild (for features that do more).
   */
  register(win, name, command, { onChange = null, when = () => true, reserved = false } = {}) {
    let def = SHORTCUTS[name];
    let apply = () => {
      if (win.closed) {
        return;
      }
      let doc = win.document;
      doc.getElementById(def.keyId)?.remove();
      let parsed = when() ? parseShortcut(this.get(name)) : null;
      let keyset = doc.getElementById("mainKeyset");
      if (parsed && keyset) {
        let key = doc.createXULElement("key");
        key.id = def.keyId;
        setKeyElement(key, parsed);
        if (reserved) {
          key.setAttribute("reserved", "true");
        }
        key.addEventListener("command", () => command(win));
        keyset.append(key);
      }
      onChange?.(win, parsed);
    };
    let observer = { observe: apply };
    Services.prefs.addObserver(def.pref, observer);
    win.addEventListener("unload", () => Services.prefs.removeObserver(def.pref, observer), {
      once: true,
    });
    apply();
    return apply;
  },

  // ---- Firefox's own shortcuts ----

  _firefoxKey(doc, def) {
    for (let id of def.keyIds) {
      let key = doc.getElementById(id);
      if (key?.localName == "key") {
        return key;
      }
    }
    return null;
  },

  /**
   * Other <key>s for the same command that are typed the same way (Cmd+= as
   * well as Cmd++ for zoom, Cmd+[ as well as Cmd+← for back). They go along
   * with the shortcut when you change it. F-keys (F5 to reload) stay.
   */
  _aliases(key) {
    let command = key.getAttribute("command");
    if (!command) {
      return [];
    }
    return [...key.parentNode.querySelectorAll(":scope > key")].filter(other => {
      if (other == key || other.getAttribute("command") != command) {
        return false;
      }
      let value = parseShortcut(keyValue(other, remember(other)));
      return !!value && !/^VK_F\d+$/.test(value.key);
    });
  },

  /** Sets up Firefox's listed shortcuts in a window, and keeps them in step with the prefs. */
  setUpFirefoxKeys(win) {
    let doc = win.document;
    for (let def of Object.values(SHORTCUTS)) {
      if (!def.firefox) {
        continue;
      }
      let key = this._firefoxKey(doc, def);
      if (key) {
        // Firefox's own shortcut is the default (the same in every window).
        def.fallback = keyValue(key, remember(key));
        def.available = true;
      }
    }
    let apply = () => this._applyFirefoxKeys(win);
    let observer = { observe: apply };
    Services.prefs.addObserver(FIREFOX_SHORTCUTS_PREFIX, observer);
    win.addEventListener("unload", () => Services.prefs.removeObserver(FIREFOX_SHORTCUTS_PREFIX, observer), {
      once: true,
    });
    apply();
  },

  _applyFirefoxKeys(win) {
    if (win.closed) {
      return;
    }
    let doc = win.document;
    for (let [name, def] of Object.entries(SHORTCUTS)) {
      if (!def.firefox) {
        continue;
      }
      let key = this._firefoxKey(doc, def);
      if (!key) {
        continue;
      }
      let aliases = this._aliases(key);
      if (this.isDefault(name)) {
        restore(key);
        aliases.forEach(restore);
        continue;
      }
      // Fluent would put Firefox's shortcut back: take the key out of it while it's changed.
      key.removeAttribute("data-l10n-id");
      // Changing a <key>'s attributes rebuilds the keyset's handlers and the
      // Mac menu bar's shortcut for it.
      setKeyElement(key, parseShortcut(this.get(name)));
      for (let alias of aliases) {
        alias.removeAttribute("data-l10n-id");
        setKeyElement(alias, null);
      }
    }
    // The search box re-checks which Firefox key its own shortcut replaces.
    Services.obs.notifyObservers(win, SHORTCUTS_TOPIC);
  },
};

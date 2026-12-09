/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Tab sleeping: tabs you haven't looked at for a while are unloaded to free
 * memory, and load again when you go back to them. Built on Firefox's own
 * unloading (gBrowser.discardBrowser), which saves the tab's state first and
 * refuses pages that would lose unsaved changes (a beforeunload handler).
 *
 * Never put to sleep: the tab you're on, tabs playing sound, in
 * picture-in-picture or using the camera, microphone or screen sharing,
 * pinned tabs (unless you say so) and sites you keep awake.
 */

import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  clearInterval: "resource://gre/modules/Timer.sys.mjs",
  webrtcUI: "resource:///modules/webrtcUI.sys.mjs",
});

export const SLEEP_PREFS = {
  after: "twotoned.tabs.sleepAfter", // minutes unused before a tab sleeps; 0 = never
  pinned: "twotoned.tabs.sleepPinned", // pinned tabs sleep too
  awake: "twotoned.tabs.awake", // JSON [site]: sites whose tabs never sleep
  fade: "browser.tabs.fadeOutExplicitlyUnloadedTabs", // Firefox's own: sleeping tabs look faded
};

const CHECK_EVERY_MS = 60 * 1000;

export const TwoTonedTabSleep = {
  _initialized: false,
  _timer: null,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._schedule();
    Services.prefs.addObserver(SLEEP_PREFS.after, () => this._schedule());
  },

  /** Minutes a tab may go unused before it sleeps, or 0 for never. */
  get after() {
    return Math.max(0, Services.prefs.getIntPref(SLEEP_PREFS.after, 60));
  },

  _schedule() {
    if (this._timer) {
      lazy.clearInterval(this._timer);
      this._timer = null;
    }
    if (this.after > 0) {
      this._timer = lazy.setInterval(() => this.sleepIdleTabs(), CHECK_EVERY_MS);
    }
  },

  // ---- Sites kept awake ----

  awakeSites() {
    try {
      let list = JSON.parse(Services.prefs.getStringPref(SLEEP_PREFS.awake, "[]"));
      return Array.isArray(list) ? list.filter(s => typeof s == "string") : [];
    } catch {
      return [];
    }
  },

  isAwake(site) {
    return !!site && this.awakeSites().includes(site);
  },

  setAwake(site, on) {
    if (!site) {
      return;
    }
    let list = this.awakeSites().filter(s => s != site);
    if (on) {
      list.push(site);
      list.sort();
    }
    Services.prefs.setStringPref(SLEEP_PREFS.awake, JSON.stringify(list));
  },

  // ---- Which tabs may sleep ----

  /** Why this tab stays awake, or null if it may sleep. */
  keptAwake(tab) {
    let browser = tab.linkedBrowser;
    if (tab.selected || tab.closing || !tab.linkedPanel || tab.hasAttribute("pending")) {
      return "not loaded or in use";
    }
    if (tab.splitview?.tabs?.some(t => t.selected)) {
      return "on screen in split view";
    }
    if (!browser?.isConnected || !browser.isRemoteBrowser) {
      return "browser page";
    }
    if (tab.pinned && !Services.prefs.getBoolPref(SLEEP_PREFS.pinned, false)) {
      return "pinned";
    }
    if (tab.soundPlaying || tab.hasAttribute("soundplaying")) {
      return "playing sound";
    }
    if (tab.pictureinpicture) {
      return "picture-in-picture";
    }
    try {
      if (
        lazy.webrtcUI.browserHasStreams(browser) ||
        browser.browsingContext?.currentWindowGlobal?.hasActivePeerConnections()
      ) {
        return "camera, microphone or screen sharing";
      }
    } catch {}
    if (this.isAwake(TwoTonedSites.siteForURI(browser.currentURI))) {
      return "site kept awake";
    }
    return null;
  },

  async _sleep(win, tab) {
    let gBrowser = win.gBrowser;
    await gBrowser.prepareDiscardBrowser(tab);
    // Checked again: the tab may have been selected while its state was saved.
    if (this.keptAwake(tab)) {
      return false;
    }
    // Not forced: Firefox leaves pages that would lose unsaved changes, and
    // tabs with an open dialog, as they are.
    return gBrowser.discardBrowser(tab, { renderDiscarded: true, skipOnClose: true });
  },

  _tabs(win) {
    return win.gBrowser?.tabs ?? [];
  },

  /** Puts tabs to sleep that haven't been used for the chosen time. Returns how many. */
  async sleepIdleTabs(now = Date.now()) {
    let minutes = this.after;
    if (!minutes) {
      return 0;
    }
    let cutoff = now - minutes * 60 * 1000;
    let count = 0;
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed) {
        continue;
      }
      for (let tab of [...this._tabs(win)]) {
        if (tab.lastAccessed < cutoff && !this.keptAwake(tab) && (await this._sleep(win, tab))) {
          count++;
        }
      }
    }
    return count;
  },

  /** Puts every other tab in this window to sleep now (same rules, no waiting). Returns how many. */
  async sleepOtherTabs(win) {
    let count = 0;
    for (let tab of [...this._tabs(win)]) {
      if (!this.keptAwake(tab) && (await this._sleep(win, tab))) {
        count++;
      }
    }
    return count;
  },
};

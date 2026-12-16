/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Force websites dark. When TwoToned is in dark mode, sites with their own dark
 * mode use it (normal windows tell sites you prefer dark). Pages that still come
 * out light are darkened by TwoToned (actors/TwoTonedDarkChild.sys.mjs).
 *
 * Private windows tell every site you prefer light, because the strongest
 * fingerprinting protection reports the same thing for everyone. TwoToned
 * darkens those pages itself instead, so the site isn't told.
 *
 * Off while fingerprinting protection is "Blend in": a darkened page can tell
 * it was changed, which sets you apart.
 *
 * A site can be shown in its original colors. In private windows that lasts
 * until TwoToned closes and nothing is written to disk.
 */

import { FINGERPRINTING_LEVEL_PREF, TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";

export const DARK_PREFS = {
  enabled: "twotoned.forceDark.enabled",
  off: "twotoned.forceDark.off", // sites shown in their own colors
  mode: "twotoned.theme.mode",
  brightness: "twotoned.forceDark.brightness", // percent, 50-150
  contrast: "twotoned.forceDark.contrast", // percent, 50-150
  dimMedia: "twotoned.forceDark.dimMedia", // dim photos and videos a little
};

function percent(pref) {
  return Math.min(Math.max(Services.prefs.getIntPref(pref, 100), 50), 150);
}

export const DARK_SHARED_KEY = "TwoToned:Dark";
const ACTOR = "TwoTonedDark";

function readList() {
  return Services.prefs
    .getStringPref(DARK_PREFS.off, "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

export const TwoTonedDark = {
  _initialized: false,
  _privateOff: new Set(),

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    for (let pref of [...Object.values(DARK_PREFS), FINGERPRINTING_LEVEL_PREF]) {
      Services.prefs.addObserver(pref, () => this._update());
    }
    this._publish();
  },

  /** Dark mode is on and websites should follow it. */
  get active() {
    return (
      Services.prefs.getBoolPref(DARK_PREFS.enabled, true) &&
      Services.prefs.getStringPref(DARK_PREFS.mode, "dark") != "light" &&
      !this.blendIn
    );
  },

  /** Fingerprinting protection is Blend in, which turns dark websites off. */
  get blendIn() {
    return TwoTonedSites.fingerprintingLevel == "blend";
  },

  isOff(site, isPrivate = false) {
    return isPrivate ? this._privateOff.has(site) : readList().includes(site);
  },

  setOff(site, off, isPrivate = false) {
    if (isPrivate) {
      if (off) {
        this._privateOff.add(site);
      } else {
        this._privateOff.delete(site);
      }
      this._update();
    } else {
      let list = readList().filter(s => s != site);
      if (off) {
        list.push(site);
      }
      // The pref observer calls _update().
      Services.prefs.setStringPref(DARK_PREFS.off, [...new Set(list)].sort().join(","));
    }
    Services.obs.notifyObservers(null, "twotoned-sites-changed");
  },

  listOff() {
    return readList();
  },

  _update() {
    this._publish();
    this._refreshPages();
  },

  /** Content processes read the settings from shared data. */
  _settings() {
    return {
      active: this.active,
      off: readList(),
      privateOff: [...this._privateOff],
      brightness: percent(DARK_PREFS.brightness),
      contrast: percent(DARK_PREFS.contrast),
      dimMedia: Services.prefs.getBoolPref(DARK_PREFS.dimMedia, false),
    };
  },

  _publish() {
    Services.ppmm.sharedData.set(DARK_SHARED_KEY, this._settings());
    Services.ppmm.sharedData.flush();
  },

  /** Asks every open page to darken or restore itself with the new settings. */
  _refreshPages() {
    // Sent with the message: shared data may reach the page's process later.
    let settings = this._settings();
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      for (let browser of win.gBrowser?.browsers ?? []) {
        let wgp = browser.browsingContext?.currentWindowGlobal;
        if (!wgp || !TwoTonedSites.siteForURI(browser.currentURI)) {
          continue;
        }
        try {
          wgp.getActor(ACTOR).sendAsyncMessage("TwoToned:DarkRefresh", settings);
        } catch {
          // The page isn't one the actor runs in.
        }
      }
    }
  },
};

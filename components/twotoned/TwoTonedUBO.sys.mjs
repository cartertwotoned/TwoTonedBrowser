/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Extra uBlock Origin filter lists, chosen in TwoToned Settings › Privacy.
 *
 * uBO's own admin settings (policies.json, managed storage) set the list
 * selection again at every launch, which would undo changes you make in uBO.
 * So TwoToned changes the selection the way uBO's Filter lists page does:
 * it opens one of uBO's own pages out of sight and sends uBO the same
 * messages its Apply button sends. That happens only when a switch changes,
 * and once after updating to a version that adds lists (SETUP_VERSION).
 * Lists you turn on or off in uBO yourself stay that way.
 *
 * List names are uBO's (assets/assets.json in its source).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  ExtensionParent: "resource://gre/modules/ExtensionParent.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const UBO_ID = "uBlock0@raymondhill.net";

export const UBO_PREFS = {
  homeNetwork: "twotoned.ubo.homeNetwork",
  cookieBanners: "twotoned.ubo.cookieBanners",
};
// Which setup this profile has had (not synced: each device applies its own).
const SETUP_PREF = "twotoned.ubo.setup";
const SETUP_VERSION = 1;

// Always on: removes tracking parameters (utm_*, fbclid, gclid...) from links.
const ALWAYS = ["adguard-spyware-url"];
export const UBO_LISTS = {
  // Stops public websites from reaching your router, printer or other devices.
  homeNetwork: ["block-lan"],
  // Hides cookie notices (EasyList's, and uBO's fixes for what hiding breaks).
  cookieBanners: ["fanboy-cookiemonster", "ublock-cookies-easylist"],
};

const PAGE = "3p-filters.html"; // uBO's Filter lists page
const LOAD_WAIT_MS = 20000;
const STARTUP_DELAY_MS = 15000;

/** The selection after adding and removing lists (pure, for tests). */
export function changeSelection(selected, add = [], remove = []) {
  let out = selected.filter(key => !remove.includes(key));
  for (let key of add) {
    if (!out.includes(key)) {
      out.push(key);
    }
  }
  return out;
}

export const TwoTonedUBO = {
  _initialized: false,
  _queue: Promise.resolve(),

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    for (let [key, pref] of Object.entries(UBO_PREFS)) {
      Services.prefs.addObserver(pref, () => this._switched(key));
    }
    if (Services.prefs.getIntPref(SETUP_PREF, 0) < SETUP_VERSION) {
      // After startup, so uBO has loaded its lists first.
      lazy.setTimeout(() => this.setup(), STARTUP_DELAY_MS);
    }
  },

  /** Lists to add and remove for the current switches. */
  wanted() {
    let add = [...ALWAYS];
    let remove = [];
    for (let [key, pref] of Object.entries(UBO_PREFS)) {
      (Services.prefs.getBoolPref(pref, true) ? add : remove).push(...UBO_LISTS[key]);
    }
    return { add, remove };
  },

  async setup() {
    let { add, remove } = this.wanted();
    if (await this._apply(add, remove)) {
      Services.prefs.setIntPref(SETUP_PREF, SETUP_VERSION);
    }
  },

  _switched(key) {
    let on = Services.prefs.getBoolPref(UBO_PREFS[key], true);
    let lists = UBO_LISTS[key];
    this._apply(on ? lists : [], on ? [] : lists);
  },

  /** Queued, so quick switch changes apply in order. Resolves to success. */
  _apply(add, remove) {
    let run = this._queue.then(() => this._applyNow(add, remove));
    this._queue = run.catch(() => {});
    return run.catch(e => {
      console.error("TwoToned: couldn't change uBlock Origin's lists", e);
      return false;
    });
  },

  async _applyNow(add, remove) {
    let addon = await lazy.AddonManager.getAddonByID(UBO_ID);
    let policy = WebExtensionPolicy.getByID(UBO_ID);
    if (!addon?.isActive || !policy?.extension) {
      return false; // not installed or turned off: tried again next launch
    }
    this._registerActor(policy.mozExtensionHostname);
    let page = new lazy.ExtensionParent.HiddenExtensionPage(policy.extension, "tab");
    try {
      let browser = await page.createBrowserElement();
      let url = `moz-extension://${policy.mozExtensionHostname}/${PAGE}`;
      browser.fixupAndLoadURIString(url, {
        triggeringPrincipal: policy.extension.principal,
      });
      let actor = await this._actorWhenLoaded(browser, url);
      return await actor.sendQuery("apply", { add, remove });
    } finally {
      page.shutdown();
    }
  },

  _registerActor(host) {
    if (this._actorHost == host) {
      return;
    }
    if (this._actorHost) {
      ChromeUtils.unregisterWindowActor("TwoTonedUBO");
    }
    ChromeUtils.registerWindowActor("TwoTonedUBO", {
      parent: { esModuleURI: "resource:///modules/twotoned/actors/TwoTonedUBOParent.sys.mjs" },
      child: { esModuleURI: "resource:///modules/twotoned/actors/TwoTonedUBOChild.sys.mjs" },
      // Only uBO's own pages, in the extension process.
      matches: [`moz-extension://${host}/*`],
      remoteTypes: ["extension"],
      allFrames: false,
    });
    this._actorHost = host;
  },

  async _actorWhenLoaded(browser, url) {
    for (let waited = 0; waited < LOAD_WAIT_MS; waited += 200) {
      let global = browser.browsingContext?.currentWindowGlobal;
      if (global?.documentURI?.spec == url) {
        return global.getActor("TwoTonedUBO");
      }
      await new Promise(resolve => lazy.setTimeout(resolve, 200));
    }
    throw new Error("uBlock Origin's page didn't load");
  },
};

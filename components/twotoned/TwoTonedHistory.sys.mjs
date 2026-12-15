/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * History only for trusted sites (Settings › Privacy, off by default).
 *
 * When it's on, a visit to a site you haven't trusted (TwoToned menu › Trust
 * this site) is taken out of history a moment after Firefox records it, so
 * it doesn't show in History, address bar suggestions or the new tab page.
 * Bookmarks and lists keep their pages. Open tabs, and Back and Forward in
 * them, aren't touched. Only visits from now on are affected: turning it on
 * doesn't delete earlier history.
 *
 * Firefox has no switch to skip recording a single site, so the visit is
 * written and then removed, half a second later. Addresses waiting to be
 * removed are saved (twotoned.history.pending), so a quit or crash in that
 * moment doesn't keep them: they're removed at the next start, along with
 * anything else from untrusted sites visited in the last day (but not
 * before the option was turned on). Not affected: the page cache, and Back
 * and Forward in open tabs. Sync can send a visit in the moment before it's
 * removed; the removal then syncs too.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  TwoTonedSites: "resource:///modules/twotoned/TwoTonedSites.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const HISTORY_TRUSTED_ONLY_PREF = "twotoned.history.trustedOnly";
// Internal: when it was turned on (ms), and addresses waiting to be removed.
const SINCE_PREF = "twotoned.history.trustedOnlySince";
const PENDING_PREF = "twotoned.history.pending";
const REMOVE_AFTER_MS = 500;
const SWEEP_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING = 500;

export const TwoTonedHistory = {
  _pending: new Set(),
  _timer: null,
  _listening: false,

  init() {
    this._listener = events => this._onVisits(events);
    Services.prefs.addObserver(HISTORY_TRUSTED_ONLY_PREF, () => this._update());
    Services.obs.addObserver(this, "quit-application-granted");
    this._update();
    if (this.enabled) {
      this._sweep().catch(e => console.error("TwoToned: history sweep failed", e));
    } else {
      Services.prefs.clearUserPref(PENDING_PREF);
    }
  },

  observe(subject, topic) {
    if (topic == "quit-application-granted" && this._pending.size) {
      // Start now; whatever doesn't finish is still in PENDING_PREF.
      this._flush();
    }
  },

  /** At startup: what was waiting at quit, plus the last day's untrusted visits. */
  async _sweep() {
    let urls = new Set(this._savedPending());
    let since = Math.max(Date.now() - SWEEP_MS, Number(Services.prefs.getStringPref(SINCE_PREF, "0")) || 0);
    let db = await lazy.PlacesUtils.promiseDBConnection();
    let rows = await db.executeCached(
      `SELECT DISTINCT h.url FROM moz_historyvisits v JOIN moz_places h ON h.id = v.place_id
       WHERE v.visit_date >= :since`,
      { since: since * 1000 }
    );
    for (let row of rows) {
      urls.add(row.getResultByName("url"));
    }
    for (let url of urls) {
      this._pending.add(url);
    }
    await this._flush();
  },

  _savedPending() {
    try {
      let list = JSON.parse(Services.prefs.getStringPref(PENDING_PREF, "[]"));
      return Array.isArray(list) ? list.filter(url => typeof url == "string") : [];
    } catch {
      return [];
    }
  },

  _savePending() {
    if (this._pending.size) {
      Services.prefs.setStringPref(PENDING_PREF, JSON.stringify([...this._pending].slice(-MAX_PENDING)));
    } else {
      Services.prefs.clearUserPref(PENDING_PREF);
    }
  },

  get enabled() {
    return Services.prefs.getBoolPref(HISTORY_TRUSTED_ONLY_PREF, false);
  },

  _update() {
    if (this.enabled == this._listening) {
      return;
    }
    this._listening = this.enabled;
    if (this._listening) {
      lazy.PlacesUtils.observers.addListener(["page-visited"], this._listener);
      if (!Services.prefs.prefHasUserValue(SINCE_PREF)) {
        Services.prefs.setStringPref(SINCE_PREF, String(Date.now()));
      }
    } else {
      lazy.PlacesUtils.observers.removeListener(["page-visited"], this._listener);
      this._pending.clear();
      Services.prefs.clearUserPref(PENDING_PREF);
      Services.prefs.clearUserPref(SINCE_PREF);
    }
  },

  /** Whether a visit to this address is kept: trusted sites, and anything that isn't a website. */
  keeps(url) {
    let uri;
    try {
      uri = Services.io.newURI(url);
    } catch {
      return true;
    }
    let site = lazy.TwoTonedSites.siteForURI(uri);
    return !site || lazy.TwoTonedSites.isTrusted(site);
  },

  _onVisits(events) {
    for (let event of events) {
      if (event.type == "page-visited" && !this.keeps(event.url)) {
        this._pending.add(event.url);
      }
    }
    this._savePending();
    if (this._pending.size && !this._timer) {
      // Batched, and after redirects and the page title have been recorded.
      this._timer = lazy.setTimeout(() => this._flush(), REMOVE_AFTER_MS);
    }
  },

  async _flush() {
    this._timer = null;
    let urls = [...this._pending].filter(url => !this.keeps(url));
    if (!urls.length || !this.enabled) {
      this._pending.clear();
      this._savePending();
      return;
    }
    try {
      await lazy.PlacesUtils.history.remove(urls);
      for (let url of urls) {
        this._pending.delete(url);
      }
      // Trusted ones (trusted in the meantime) are just dropped.
      this._pending = new Set([...this._pending].filter(url => !this.keeps(url)));
    } catch (e) {
      console.error("TwoToned: couldn't remove history of untrusted sites", e);
    }
    this._savePending();
  },
};

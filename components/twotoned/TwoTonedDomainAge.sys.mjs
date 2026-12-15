/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * New domain warnings: how long ago a site's address was registered. Scam
 * and phishing sites are usually days or weeks old when they're used.
 *
 * The date comes from the domain's registry over RDAP, the public
 * replacement for WHOIS. The registry sees the address being looked up (not
 * the page, and with no cookies), so this can be turned off in Settings.
 * Well-known sites are never looked up, and each address is looked up at
 * most once every 30 days. Results are kept on your computer under a hash of
 * the address, so the file doesn't list the sites you visited; results from
 * private windows are kept in memory only. Clearing history clears them.
 *
 * IANA's bootstrap file says which registry answers for each ending
 * (.com, .uk, ...). Endings without RDAP aren't checked.
 */

import { hash53 } from "resource:///modules/twotoned/TwoTonedSafety.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const DAY_MS = 24 * 60 * 60 * 1000;
export const NEW_DAYS = 30; // younger than this counts as new
const CACHE_DAYS = 30;
const RETRY_MS = 60 * 60 * 1000; // after a failed lookup
const BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";
const BOOTSTRAP_DAYS = 30;
const LOOKUP_TIMEOUT_MS = 8000;
const MAX_ENTRIES = 20000;
const SAVE_DELAY_MS = 5000;

async function fetchJSON(url, timeout = LOOKUP_TIMEOUT_MS) {
  let controller = new AbortController();
  let timer = lazy.setTimeout(() => controller.abort(), timeout);
  try {
    let response = await fetch(url, {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { Accept: "application/rdap+json, application/json" },
      signal: controller.signal,
    });
    return { status: response.status, json: response.ok ? await response.json() : null };
  } finally {
    lazy.clearTimeout(timer);
  }
}

/** The registration date in an RDAP domain answer, in ms, or null. */
export function registrationDate(json) {
  let event = json?.events?.find?.(e => e?.eventAction == "registration");
  let date = Date.parse(event?.eventDate);
  return Number.isFinite(date) ? date : null;
}

export const TwoTonedDomainAge = {
  _bootstrap: null, // ending -> RDAP base URL
  _bootstrapLoading: null,
  _cache: null, // hash -> { r: registered ms or null, c: checked ms }
  _cacheLoading: null,
  _private: new Map(), // same, private windows
  _failed: new Map(), // reg -> time of a failed lookup
  _inFlight: new Map(), // reg -> promise
  _saveTimer: null,

  get dir() {
    return PathUtils.join(PathUtils.profileDir, "twotoned-safety");
  },

  init() {
    Services.obs.addObserver(this, "browser:purge-session-history");
    Services.obs.addObserver(this, "last-pb-context-exited");
    this._loadCache();
  },

  observe(subject, topic) {
    if (topic == "last-pb-context-exited") {
      this._private.clear();
    } else if (topic == "browser:purge-session-history") {
      this._cache = new Map();
      this._private.clear();
      IOUtils.remove(PathUtils.join(this.dir, "domain-age.json"), { ignoreAbsent: true }).catch(
        console.error
      );
    }
  },

  /** Deletes saved lookups and the registry list (Settings › Saved data). Looked up again when needed. */
  async forget() {
    lazy.clearTimeout(this._saveTimer);
    this._saveTimer = null;
    this._cache = new Map();
    this._private.clear();
    this._bootstrap = null;
    this._bootstrapLoading = null;
    for (let name of ["domain-age.json", "rdap-bootstrap.json"]) {
      await IOUtils.remove(PathUtils.join(this.dir, name), { ignoreAbsent: true });
    }
  },

  _loadCache() {
    this._cacheLoading ??= IOUtils.readJSON(PathUtils.join(this.dir, "domain-age.json"))
      .then(saved => new Map(Object.entries(saved)))
      .catch(() => new Map())
      .then(map => {
        this._cache ??= map;
      });
    return this._cacheLoading;
  },

  _scheduleSave() {
    if (this._saveTimer) {
      return;
    }
    this._saveTimer = lazy.setTimeout(async () => {
      this._saveTimer = null;
      let now = Date.now();
      let entries = [...this._cache].filter(([, v]) => now - v.c < CACHE_DAYS * DAY_MS);
      if (entries.length > MAX_ENTRIES) {
        entries.sort((a, b) => b[1].c - a[1].c).length = MAX_ENTRIES;
      }
      this._cache = new Map(entries);
      try {
        await IOUtils.makeDirectory(this.dir, { ignoreExisting: true });
        await IOUtils.writeJSON(PathUtils.join(this.dir, "domain-age.json"), Object.fromEntries(entries), {
          tmpPath: PathUtils.join(this.dir, "domain-age.json.tmp"),
        });
      } catch (e) {
        console.error("TwoToned: couldn't save domain ages:", e);
      }
    }, SAVE_DELAY_MS);
  },

  async _loadBootstrap() {
    let file = PathUtils.join(this.dir, "rdap-bootstrap.json");
    let saved = null;
    try {
      saved = await IOUtils.readJSON(file);
    } catch {}
    if (!saved || !(Date.now() - saved.fetched < BOOTSTRAP_DAYS * DAY_MS)) {
      try {
        let { json } = await fetchJSON(BOOTSTRAP_URL, 30000);
        if (json?.services?.length) {
          saved = { fetched: Date.now(), services: json.services };
          await IOUtils.makeDirectory(this.dir, { ignoreExisting: true });
          await IOUtils.writeJSON(file, saved);
        }
      } catch (e) {
        console.error("TwoToned: couldn't download the RDAP bootstrap file:", e);
      }
    }
    let map = new Map();
    for (let [endings, urls] of saved?.services ?? []) {
      let url = urls?.find?.(u => typeof u == "string" && u.startsWith("https://"));
      if (url) {
        for (let ending of endings) {
          map.set(String(ending).toLowerCase(), url.endsWith("/") ? url : url + "/");
        }
      }
    }
    if (map.size) {
      this._bootstrap = map;
    } else {
      this._bootstrapLoading = null; // try again next time
    }
  },

  /** Starts loading the bootstrap file; false until it's ready. */
  _ready() {
    if (!this._bootstrap) {
      this._bootstrapLoading ??= this._loadBootstrap();
    }
    if (!this._cache) {
      this._loadCache();
    }
    return !!this._bootstrap && !!this._cache;
  },

  /** Whether the registry for this domain's ending answers RDAP. */
  canCheck(reg) {
    return !!this._bootstrap?.has(reg.slice(reg.lastIndexOf(".") + 1));
  },

  /**
   * What's known without asking: { registered } (ms, or null if the registry
   * doesn't say), or undefined if it hasn't been looked up.
   */
  cached(reg, isPrivate = false) {
    let key = String(hash53(reg));
    let entry = (isPrivate && this._private.get(key)) || this._cache?.get(key);
    if (!entry || !(Date.now() - entry.c < CACHE_DAYS * DAY_MS)) {
      return undefined;
    }
    return { registered: entry.r };
  },

  /** Days since registration if the domain is new, else null. */
  /** Younger than this many days counts as new (Settings › Safety). */
  get newDaysLimit() {
    let days = Services.prefs.getIntPref("twotoned.safety.newDays", NEW_DAYS);
    return Math.min(Math.max(days, 1), 365);
  },

  newDays(reg, isPrivate = false) {
    let registered = this.cached(reg, isPrivate)?.registered;
    if (!registered) {
      return null;
    }
    let days = Math.floor((Date.now() - registered) / DAY_MS);
    return days < this.newDaysLimit ? Math.max(days, 0) : null;
  },

  /** Whether lookUp() would ask the registry now. */
  needsLookup(reg, isPrivate = false) {
    // Private windows never ask (TwoTonedSafety.mayLookUp); burner tabs are
    // checked by the callers, which know the tab.
    if (isPrivate || !this._ready() || !this.canCheck(reg) || this.cached(reg, isPrivate)) {
      return false;
    }
    return !(Date.now() - (this._failed.get(reg) ?? 0) < RETRY_MS);
  },

  /** Asks the registry; resolves to { registered } or undefined on failure. */
  lookUp(reg, isPrivate = false) {
    let key = `${isPrivate ? "p" : ""}:${reg}`;
    if (this._inFlight.has(key)) {
      return this._inFlight.get(key);
    }
    let promise = (async () => {
      let base = this._bootstrap?.get(reg.slice(reg.lastIndexOf(".") + 1));
      if (!base) {
        return undefined;
      }
      let { status, json } = await fetchJSON(`${base}domain/${encodeURIComponent(reg)}`);
      // 404: the registry doesn't know it (a subdomain service, say); not new.
      if (!json && status != 404) {
        throw new Error(`HTTP ${status}`);
      }
      let entry = { r: registrationDate(json), c: Date.now() };
      let hash = String(hash53(reg));
      if (isPrivate) {
        this._private.set(hash, entry);
      } else {
        this._cache.set(hash, entry);
        this._scheduleSave();
      }
      return { registered: entry.r };
    })()
      .catch(e => {
        console.warn(`TwoToned: couldn't look up when a domain was registered:`, e.message);
        this._failed.set(reg, Date.now());
        return undefined;
      })
      .finally(() => this._inFlight.delete(key));
    this._inFlight.set(key, promise);
    return promise;
  },
};

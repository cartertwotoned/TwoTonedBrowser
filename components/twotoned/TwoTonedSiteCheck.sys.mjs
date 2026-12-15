/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Site checks with your own API keys. Off until you add a key in TwoToned
 * Settings › Safety: TwoToned ships with no keys.
 *
 * With a key, a site you open that isn't well known is checked with that
 * service before the page loads. The tab shows "Checking this site"
 * (about:twotoned-warning?check=1) until the answers come back. Only the
 * site's address (https://host/) is sent, never the page's path, query or
 * your cookies. Sites that pass aren't checked again for 30 days. Sites a
 * service reports warn every time: the verdict is kept for an hour, then
 * checked again.
 *
 * Results are kept under a hash of the address, like TwoTonedDomainAge;
 * private windows keep them in memory. Clearing history clears them.
 *
 * A Google key also turns on Firefox's built-in Safe Browsing
 * (_applySafeBrowsing), which TwoToned otherwise leaves off because it ships
 * with no Google key. That way is private: lists of hash prefixes are
 * downloaded and pages and downloads are checked on this computer. Google
 * only sees a short hash prefix, when a page or file might match. Firefox's
 * remote download check, which sends file details, stays off (arkenfox).
 */

import { SAFETY_PREFS, hash53, siteOf } from "resource:///modules/twotoned/TwoTonedSafety.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  TwoTonedLookalike: "resource:///modules/twotoned/TwoTonedLookalike.sys.mjs",
});

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const SAFE_DAYS = 30;
const UNSAFE_MS = HOUR_MS; // reported sites: check again after this
const PARTIAL_MS = DAY_MS; // passed, but some services couldn't answer
const UNCHECKED_MS = HOUR_MS; // no service could answer: let through for now
const REQUEST_TIMEOUT_MS = 10000;
const MAX_ENTRIES = 20000;
const SAVE_DELAY_MS = 5000;

export const SITECHECK_TOPIC = "twotoned-sitecheck-changed";
const KEY_PREF = id => `twotoned.sitecheck.key.${id}`;

// Firefox's Safe Browsing providers and their addresses, with KEY where the
// key goes (Firefox's defaults use %GOOGLE_SAFEBROWSING_API_KEY%, a key built
// into the app, which TwoToned doesn't have).
const SAFE_BROWSING = {
  google4: {
    updateURL:
      "https://safebrowsing.googleapis.com/v4/threatListUpdates:fetch?$ct=application/x-protobuf&key=KEY&$httpMethod=POST",
    gethashURL:
      "https://safebrowsing.googleapis.com/v4/fullHashes:find?$ct=application/x-protobuf&key=KEY&$httpMethod=POST",
  },
  google5: {
    updateURL: "https://safebrowsing.googleapis.com/v5/hashLists:batchGet?key=KEY",
    gethashURL: "https://safebrowsing.googleapis.com/v5/hashes:search?key=KEY",
  },
};
const SAFE_BROWSING_SWITCHES = {
  phishing: "browser.safebrowsing.phishing.enabled",
  malware: "browser.safebrowsing.malware.enabled",
  downloads: "browser.safebrowsing.downloads.enabled",
};

class CheckError extends Error {
  constructor(message, { badKey = false, quota = false } = {}) {
    super(message);
    this.badKey = badKey;
    this.quota = quota;
  }
}

async function request(url, options = {}) {
  let controller = new AbortController();
  let timer = lazy.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
      ...options,
    });
  } catch (e) {
    throw new CheckError(e.name == "AbortError" ? "didn't answer in time" : "couldn't be reached");
  } finally {
    lazy.clearTimeout(timer);
  }
}

function httpError(status) {
  if (status == 401 || status == 403) {
    return new CheckError("didn't accept the key", { badKey: true });
  }
  if (status == 429) {
    return new CheckError("key's limit reached for now", { quota: true });
  }
  return new CheckError(`answered with an error (HTTP ${status})`);
}

const GOOGLE_THREATS = {
  MALWARE: "malware",
  SOCIAL_ENGINEERING: "phishing",
  UNWANTED_SOFTWARE: "unwanted software",
  POTENTIALLY_HARMFUL_APPLICATION: "harmful apps",
};

/**
 * The services. check(host, key) resolves to { unsafe, detail } or throws a
 * CheckError. Instructions are shown in Settings.
 */
export const SERVICES = [
  {
    id: "google",
    name: "Google Safe Browsing",
    homepage: "https://developers.google.com/safe-browsing",
    keyPage: "https://console.cloud.google.com/apis/library/safebrowsing.googleapis.com",
    finds: "phishing, malware and unwanted software",
    terms: "Free for non-commercial use.",
    also:
      "A Google key also turns on Firefox's built-in Safe Browsing, which checks pages and downloads " +
      "on your computer against lists it downloads. Google only sees a short hash prefix when " +
      "something might match, never the address.",
    steps: [
      "Sign in to the Google Cloud console and create a project (any name).",
      "Open the Safe Browsing API page with the link below and click Enable.",
      "Go to APIs & Services › Credentials, click Create credentials › API key, and copy the key.",
      "Optional but recommended: edit the key and restrict it to the Safe Browsing API.",
    ],
    async check(host, key) {
      let response = await request(
        `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client: { clientId: "twotoned", clientVersion: "1" },
            threatInfo: {
              threatTypes: Object.keys(GOOGLE_THREATS),
              platformTypes: ["ANY_PLATFORM"],
              threatEntryTypes: ["URL"],
              threatEntries: [{ url: `https://${host}/` }, { url: `http://${host}/` }],
            },
          }),
        }
      );
      if (response.status == 400) {
        // Google answers 400 for a key that isn't valid.
        throw new CheckError("didn't accept the key", { badKey: true });
      }
      if (!response.ok) {
        throw httpError(response.status);
      }
      let json = await response.json();
      let threats = [...new Set((json.matches ?? []).map(m => GOOGLE_THREATS[m.threatType] ?? "threats"))];
      return { unsafe: threats.length > 0, detail: threats.join(" and ") };
    },
  },
  {
    id: "virustotal",
    name: "VirusTotal",
    homepage: "https://www.virustotal.com/",
    keyPage: "https://www.virustotal.com/gui/my-apikey",
    finds: "sites that two or more security vendors flag",
    terms:
      "Free for non-commercial use: 4 checks a minute and 500 a day. When they're used up, " +
      "TwoToned skips VirusTotal until it can check again.",
    perMinute: 4,
    perDay: 500,
    steps: [
      "Create a free account at virustotal.com and confirm your email.",
      "Click your profile picture, then API key (or use the link below), and copy the key.",
    ],
    async check(host, key) {
      let response = await request(`https://www.virustotal.com/api/v3/domains/${encodeURIComponent(host)}`, {
        headers: { "x-apikey": key, Accept: "application/json" },
      });
      if (response.status == 404) {
        return { unsafe: false, detail: "" }; // VirusTotal hasn't seen it
      }
      if (!response.ok) {
        throw httpError(response.status);
      }
      let json = await response.json();
      let stats = json?.data?.attributes?.last_analysis_stats ?? {};
      let malicious = Number(stats.malicious) || 0;
      return {
        unsafe: malicious >= 2,
        detail: malicious >= 2 ? `flagged by ${malicious} security vendors` : "",
      };
    },
  },
  {
    id: "urlhaus",
    name: "URLhaus (abuse.ch)",
    homepage: "https://urlhaus.abuse.ch/",
    keyPage: "https://auth.abuse.ch/",
    finds: "sites handing out malware right now",
    terms: "Free for non-commercial use.",
    steps: [
      "Sign in at auth.abuse.ch with the link below (it uses an account you already have, such as GitHub or Google).",
      "On your account page, generate an Auth-Key and copy it.",
    ],
    async check(host, key) {
      let response = await request("https://urlhaus-api.abuse.ch/v1/host/", {
        method: "POST",
        headers: { "Auth-Key": key, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ host }).toString(),
      });
      if (!response.ok) {
        throw httpError(response.status);
      }
      let json = await response.json();
      if (json.query_status == "ok") {
        let online = (json.urls ?? []).filter(u => u?.url_status == "online").length;
        return { unsafe: online > 0, detail: online ? "malware downloads on the site" : "" };
      }
      if (["no_results", "invalid_host"].includes(json.query_status)) {
        return { unsafe: false, detail: "" };
      }
      if (/key|auth|unknown_auth/i.test(json.query_status ?? "")) {
        throw new CheckError("didn't accept the key", { badKey: true });
      }
      throw new CheckError(`answered "${json.query_status}"`);
    },
  },
];

function normalizeHost(host) {
  host = (host ?? "").toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.includes(":") || /^[\d.]+$/.test(host)) {
    return null;
  }
  return host;
}

function hostOf(url) {
  try {
    let uri = Services.io.newURI(url);
    return ["http", "https"].includes(uri.scheme) ? normalizeHost(uri.asciiHost) : null;
  } catch {
    return null;
  }
}

export const TwoTonedSiteCheck = {
  _cache: null, // hash -> { v: "safe" | "unsafe" | "unchecked", c, e (expiry), r: [{ name, detail }] }
  _cacheLoading: null,
  _private: new Map(),
  _inFlight: new Map(),
  _usage: new Map(), // service id -> recent request times
  _saveTimer: null,
  _initialized: false,

  get dir() {
    return PathUtils.join(PathUtils.profileDir, "twotoned-safety");
  },

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "browser:purge-session-history");
    Services.obs.addObserver(this, "last-pb-context-exited");
    for (let service of SERVICES) {
      Services.prefs.addObserver(KEY_PREF(service.id), () => {
        this._enabled = null;
        this._notify();
      });
    }
    // The key and Safety switches decide; the Safe Browsing prefs themselves
    // are watched too, so anything else changing them (Sync, about:config)
    // is put back to what the key says.
    for (let pref of [
      KEY_PREF("google"),
      SAFETY_PREFS.enabled,
      SAFETY_PREFS.downloads,
      ...Object.values(SAFE_BROWSING_SWITCHES),
      ...Object.keys(SAFE_BROWSING).map(provider => `browser.safebrowsing.provider.${provider}.`),
    ]) {
      Services.prefs.addObserver(pref, () => this._applySafeBrowsing());
    }
    this._applySafeBrowsing();
    this._loadCache();
  },

  /**
   * Turns Firefox's Safe Browsing on with the user's Google key, or off
   * without one. It follows "Warn about dangerous sites" and "Hold risky
   * downloads" in Settings › Safety.
   */
  _applySafeBrowsing() {
    // Its own changes below would call it again.
    if (this._applying) {
      return;
    }
    this._applying = true;
    try {
      this._writeSafeBrowsing();
    } finally {
      this._applying = false;
    }
  },

  _writeSafeBrowsing() {
    let key = this.key("google");
    let on = !!key && Services.prefs.getBoolPref(SAFETY_PREFS.enabled, true);
    let prefs = Services.prefs;
    for (let [provider, urls] of Object.entries(SAFE_BROWSING)) {
      let base = `browser.safebrowsing.provider.${provider}.`;
      for (let [name, url] of Object.entries(urls)) {
        let wanted = url.replace("KEY", encodeURIComponent(key));
        if (on) {
          if (prefs.getStringPref(base + name, "") != wanted) {
            prefs.setStringPref(base + name, wanted);
          }
        } else if (prefs.prefHasUserValue(base + name)) {
          prefs.clearUserPref(base + name);
        }
      }
      if (on) {
        if (!prefs.getBoolPref(base + "excludeFromGoogleSafeBrowsingKeyCheck", false)) {
          prefs.setBoolPref(base + "excludeFromGoogleSafeBrowsingKeyCheck", true);
        }
      } else if (prefs.prefHasUserValue(base + "excludeFromGoogleSafeBrowsingKeyCheck")) {
        prefs.clearUserPref(base + "excludeFromGoogleSafeBrowsingKeyCheck");
      }
    }
    let downloads = on && prefs.getBoolPref(SAFETY_PREFS.downloads, true);
    for (let [kind, pref] of Object.entries(SAFE_BROWSING_SWITCHES)) {
      // Off is TwoToned's default (settings/twotoned.js), so clearing turns it off.
      if (kind == "downloads" ? downloads : on) {
        if (!prefs.getBoolPref(pref, false)) {
          prefs.setBoolPref(pref, true);
        }
      } else if (prefs.prefHasUserValue(pref)) {
        prefs.clearUserPref(pref);
      }
    }
  },

  /** Whether Firefox's Safe Browsing is on (with the user's Google key). */
  get safeBrowsing() {
    return Services.prefs.getBoolPref(SAFE_BROWSING_SWITCHES.phishing, false);
  },

  observe(subject, topic) {
    if (topic == "last-pb-context-exited") {
      this._private.clear();
    } else if (topic == "browser:purge-session-history") {
      this.forget();
    }
  },

  _notify() {
    Services.obs.notifyObservers(null, SITECHECK_TOPIC);
  },

  // ---- Keys ----

  key(id) {
    return Services.prefs.getStringPref(KEY_PREF(id), "").trim();
  },

  setKey(id, key) {
    Services.prefs.setStringPref(KEY_PREF(id), (key ?? "").trim());
  },

  /** Services with a key. */
  get active() {
    return SERVICES.filter(service => this.key(service.id));
  },

  // Asked on every request, so it's worked out once and again only when a key changes.
  _enabled: null,

  get enabled() {
    this._enabled ??= this.active.length > 0;
    return this._enabled;
  },

  /** For Settings: checks a key on example.com. Resolves to an error message or null. */
  async testKey(id, key) {
    let service = SERVICES.find(s => s.id == id);
    try {
      await service.check("example.com", key.trim());
      return null;
    } catch (e) {
      return `${service.name} ${e.message ?? "couldn't be reached"}.`;
    }
  },

  // ---- Cache ----

  _loadCache() {
    this._cacheLoading ??= IOUtils.readJSON(PathUtils.join(this.dir, "site-checks.json"))
      .then(saved => new Map(Object.entries(saved)))
      .catch(() => new Map())
      .then(map => {
        this._cache ??= map;
        this._notify();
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
      // Only passes are worth keeping across restarts.
      let entries = [...this._cache].filter(([, v]) => v.e > now && v.v == "safe");
      if (entries.length > MAX_ENTRIES) {
        entries.sort((a, b) => b[1].c - a[1].c).length = MAX_ENTRIES;
      }
      try {
        await IOUtils.makeDirectory(this.dir, { ignoreExisting: true });
        await IOUtils.writeJSON(PathUtils.join(this.dir, "site-checks.json"), Object.fromEntries(entries), {
          tmpPath: PathUtils.join(this.dir, "site-checks.json.tmp"),
        });
      } catch (e) {
        console.error("TwoToned: couldn't save site checks:", e);
      }
    }, SAVE_DELAY_MS);
  },

  /** For Settings: how many sites passed and are remembered. */
  get passedCount() {
    let now = Date.now();
    return [...(this._cache ?? new Map()).values()].filter(v => v.v == "safe" && v.e > now).length;
  },

  forget() {
    this._cache = new Map();
    this._private.clear();
    IOUtils.remove(PathUtils.join(this.dir, "site-checks.json"), { ignoreAbsent: true }).catch(console.error);
    this._notify();
  },

  _entry(host, isPrivate) {
    let key = String(hash53(host));
    let entry = (isPrivate && this._private.get(key)) || this._cache?.get(key);
    return entry && entry.e > Date.now() ? entry : null;
  },

  // ---- Checking ----

  /**
   * Whether a site is skipped: well-known sites (and their www.), IP
   * addresses and local names. Subdomains of well-known sites, such as
   * sites.google.com pages, are still checked.
   */
  _skip(host) {
    if (!host) {
      return true;
    }
    let site = siteOf(host);
    return (host == site || host == `www.${site}`) && lazy.TwoTonedLookalike.isWellKnown(host);
  },

  /** Whether the page's site should be checked before it opens. */
  needsCheck(url, isPrivate = false) {
    if (!this.enabled || !this._cache) {
      if (!this._cache) {
        this._loadCache();
      }
      return false;
    }
    let host = hostOf(url);
    try {
      if (this._skip(host)) {
        return false;
      }
    } catch {
      return false;
    }
    return !this._entry(host, isPrivate);
  },

  /** What a service reported about the site: [{ name, detail }], or null if nothing. */
  reported(url, isPrivate = false) {
    // Without keys nothing is ever reported, so skip reading the address.
    let host = this.enabled && hostOf(url);
    return host ? this.reportedHost(host, isPrivate) : null;
  },

  /** reported() for a host already known (normalized), as on every request. */
  reportedHost(host, isPrivate = false) {
    let entry = this.enabled && this._entry(host, isPrivate);
    return entry?.v == "unsafe" ? entry.r : null;
  },

  /** Whether the service can take another request now (free key limits). */
  _canUse(service) {
    if (!service.perMinute) {
      return true;
    }
    let now = Date.now();
    let times = (this._usage.get(service.id) ?? []).filter(t => now - t < DAY_MS);
    this._usage.set(service.id, times);
    let lastMinute = times.filter(t => now - t < MINUTE_MS).length;
    return lastMinute < service.perMinute && times.length < service.perDay;
  },

  _used(service) {
    if (service.perMinute) {
      this._usage.get(service.id)?.push(Date.now());
    }
  },

  /**
   * Checks the site with every service that has a key. onProgress(id,
   * state, message) is called as each answers: state is "checking", "safe",
   * "unsafe" or "failed". Resolves to the cache entry.
   */
  check(url, isPrivate = false, onProgress = () => {}) {
    let host = hostOf(url);
    if (!host) {
      return Promise.resolve(null);
    }
    let flightKey = `${isPrivate ? "p" : ""}:${host}`;
    let running = this._inFlight.get(flightKey);
    if (running) {
      running.listeners.push(onProgress);
      return running.promise;
    }
    let listeners = [onProgress];
    let progress = (...args) => listeners.forEach(listener => listener(...args));
    let promise = (async () => {
      let reports = [];
      let answered = 0;
      let failed = 0;
      await Promise.all(
        this.active.map(async service => {
          if (!this._canUse(service)) {
            failed++;
            progress(service.id, "failed", "limit reached for now");
            return;
          }
          progress(service.id, "checking");
          this._used(service);
          try {
            let result = await service.check(host, this.key(service.id));
            answered++;
            if (result.unsafe) {
              reports.push({ name: service.name, detail: result.detail });
            }
            progress(service.id, result.unsafe ? "unsafe" : "safe");
          } catch (e) {
            failed++;
            console.warn(`TwoToned: ${service.name} couldn't check a site:`, e.message);
            progress(service.id, "failed", e.message);
          }
        })
      );
      let now = Date.now();
      let entry;
      if (reports.length) {
        entry = { v: "unsafe", c: now, e: now + UNSAFE_MS, r: reports };
      } else if (answered) {
        entry = { v: "safe", c: now, e: now + (failed ? PARTIAL_MS : SAFE_DAYS * DAY_MS) };
      } else {
        entry = { v: "unchecked", c: now, e: now + UNCHECKED_MS };
      }
      let key = String(hash53(host));
      if (isPrivate) {
        this._private.set(key, entry);
      } else {
        await this._loadCache();
        this._cache.set(key, entry);
        if (entry.v == "safe") {
          this._scheduleSave();
        }
      }
      this._notify();
      return entry;
    })().finally(() => this._inFlight.delete(flightKey));
    this._inFlight.set(flightKey, { promise, listeners });
    return promise;
  },
};

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Dangerous site warnings. Sites are checked against public lists of
 * malware, phishing and scam domains that TwoToned downloads (the phishing
 * lists every hour, since phishing sites often last only hours) and keeps on
 * your computer. Nothing about the sites you visit is sent anywhere:
 * the check happens here, before the request leaves the browser.
 *
 * A page on a listed site is stopped and replaced by a warning
 * (about:twotoned-warning, content/warning.html). Anything else a page tries
 * to load from a listed site (scripts, frames, images) is blocked quietly.
 * "Open anyway" lets the site through for that tab until it moves to another
 * site, or, with the box ticked, for 30 days. Unsafe sites otherwise warn
 * every time.
 *
 * Lists are stored as sorted 53-bit hashes of their domains (about 7 MB in
 * memory for 800,000 domains). Downloading and hashing happens in TwoTonedSafetyWorker.js so the
 * browser doesn't pause.
 *
 * Pages are also checked, in this order, for an address that imitates a
 * well-known site (TwoTonedLookalike.sys.mjs, worked out here) and, if the
 * user turned it on, for a domain registered in the last 30 days
 * (TwoTonedDomainAge.sys.mjs, which asks the domain's registry; never from
 * private windows or burner tabs, which would tell the registry where they
 * go). Those warn with a plain "Continue", and
 * continuing is remembered for 30 days. They only stop pages, not what a
 * page loads.
 *
 * With the user's own API keys (TwoTonedSiteCheck.sys.mjs), a site that
 * isn't well known is checked with those services first: the tab shows
 * "Checking this site" until they answer. A site they report warns every
 * time and blocks what pages load from it, like a listed one.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  BURNER_MAX: "resource:///modules/twotoned/TwoTonedBurner.sys.mjs",
  BURNER_MIN: "resource:///modules/twotoned/TwoTonedBurner.sys.mjs",
  TwoTonedDomainAge: "resource:///modules/twotoned/TwoTonedDomainAge.sys.mjs",
  TwoTonedLookalike: "resource:///modules/twotoned/TwoTonedLookalike.sys.mjs",
  TwoTonedSiteCheck: "resource:///modules/twotoned/TwoTonedSiteCheck.sys.mjs",
  TwoTonedVPN: "resource:///modules/twotoned/TwoTonedVPN.sys.mjs",
});

export const SAFETY_PREFS = {
  enabled: "twotoned.safety.enabled",
  allowed: "twotoned.safety.allowed", // JSON: { domain: expiry (ms) }
  lookalike: "twotoned.safety.lookalike",
  newDomains: "twotoned.safety.newDomains",
  dismissed: "twotoned.safety.dismissed", // JSON: { domain: expiry }, lookalike and new sites
  downloads: "twotoned.safety.downloads", // hold risky downloads (TwoTonedDownloads.sys.mjs)
  downloadLevel: "twotoned.safety.downloadLevel", // "dangerous", "standard" or "strict"
  newDays: "twotoned.safety.newDays", // a site younger than this many days is new
};
export const SAFETY_TOPIC = "twotoned-safety-changed";
export const WARNING_URL = "about:twotoned-warning";

/**
 * subdomains: an entry covers its subdomains too. everyHours: how often to
 * check for a new copy (a check that finds no change downloads nothing).
 *
 * HaGeZi's feed gathers many malware, phishing and scam sources and filters
 * out popular sites; it lists whole domains. The two phishing lists are
 * rebuilt every few hours from phishing reports and name hosts, so a phishing
 * page on a shared host is listed as someone.weebly.com, not weebly.com.
 * Raw feeds such as Phishing.Database were tried and left out: they list
 * hosts like bit.ly, gravatar.com and Netflix's video servers, which would
 * break normal sites. Whatever a list says, well-known sites themselves are
 * never blocked (lookup()).
 */
export const LISTS = [
  {
    id: "hagezi-tif",
    name: "HaGeZi Threat Intelligence Feeds",
    homepage: "https://github.com/hagezi/dns-blocklists",
    url: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/tif-onlydomains.txt",
    subdomains: true,
    everyHours: 6,
  },
  {
    id: "phishing-filter",
    name: "Phishing Filter (OpenPhish, PhishTank, IPThreat)",
    homepage: "https://gitlab.com/malware-filter/phishing-filter",
    url: "https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt",
    subdomains: true,
    everyHours: 1,
  },
  {
    id: "phishing-army",
    name: "Phishing Army",
    homepage: "https://phishing.army/",
    url: "https://phishing.army/download/phishing_army_blocklist.txt",
    subdomains: true,
    everyHours: 1,
  },
];

/**
 * Shared hosts the lists sometimes name because a phishing email passed
 * through them, but that ordinary email and links rely on. They only send
 * you on to somewhere else, and that next address is checked like any other,
 * so a phishing link through them is still stopped where it lands. Each
 * entry covers the host and everything under it. Hosts that show people's
 * own pages (Mailchimp pages, HubSpot sites, Adobe's shared assets,
 * Flipsnack, S3 buckets) are left off on purpose: phishing pages live there, not just pass through.
 * scripts/check-list-overlap.py shows what the lists name under well-known
 * sites.
 */
const SHARED_HOSTS = [
  "rs6.net", // Constant Contact's email link redirector (r20.rs6.net, a.rs6.net)
  "awstrack.me", // Amazon SES click tracking (*.r.us-east-1.awstrack.me)
  "list-manage.com", // Mailchimp's link and unsubscribe redirector
  "sendgrid.net", // SendGrid click tracking (u123.ct.sendgrid.net)
  "hubspotlinks.com", // HubSpot email link redirector
  "cmail19.com", // Campaign Monitor click tracking
  "cmail20.com", // Campaign Monitor click tracking
  "createsend1.com", // Campaign Monitor click tracking
  "t.co", // X (Twitter) link shortener
  "lnkd.in", // LinkedIn link shortener
];

/** Whether a host is (or is under) one of SHARED_HOSTS. */
export function isSharedHost(host) {
  return SHARED_HOSTS.some(shared => host == shared || host.endsWith(`.${shared}`));
}

const HOUR_MS = 60 * 60 * 1000;
const RETRY_AFTER_MS = HOUR_MS;
const FIRST_CHECK_DELAY_MS = 15 * 1000;
const ALLOW_DAYS = 30;
const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;
const MIN_ENTRIES = 1000; // fewer means a broken download; keep the old list
// A new copy much smaller or bigger than the last is probably broken or
// tampered with, so the old list is kept. If the new size holds for this
// long, it's real and is taken.
const MAX_SHRINK = 0.5;
const MAX_GROWTH = 3;
const ODD_SIZE_TRUST_MS = 12 * HOUR_MS;
const NEW_DOMAIN_WAIT_MS = 2000; // how long a page waits for the registry

function readJSONPref(name) {
  try {
    let value = JSON.parse(Services.prefs.getStringPref(name, "{}"));
    return value && typeof value == "object" ? value : {};
  } catch {
    return {};
  }
}

function writeExpiringPref(name, map) {
  let now = Date.now();
  for (let [key, expiry] of Object.entries(map)) {
    if (!(expiry > now)) {
      delete map[key];
    }
  }
  Services.prefs.setStringPref(name, JSON.stringify(map));
}

/**
 * The registrable domain (example.co.uk) of an ASCII host, or the host. In
 * ASCII too: the eTLD service hands back Unicode (pаypal.com for
 * xn--pypal-4ve.com), which registries and the warning page can't use.
 */
export function siteOf(host) {
  try {
    let site = Services.eTLD.getBaseDomainFromHost(host);
    return Cc["@mozilla.org/network/idn-service;1"]
      .getService(Ci.nsIIDNService)
      .convertUTF8toACE(site);
  } catch {
    return host;
  }
}

/**
 * cyrb53 (by bryc, public domain): a fast 53-bit string hash. Keep in step
 * with TwoTonedSafetyWorker.js, which hashes the lists.
 */
/**
 * Whether a downloaded list of `count` entries may replace one of
 * `previous`: { accept, suspect }. A list suddenly under half or over three
 * times the size may be broken, so it's only taken once about the same size
 * has kept coming back for ODD_SIZE_TRUST_MS (suspect tracks that).
 */
export function sizeVerdict(previous, count, suspect, now = Date.now()) {
  let odd = previous && (count < previous * MAX_SHRINK || count > previous * MAX_GROWTH);
  if (!odd) {
    return { accept: true, suspect: undefined };
  }
  let same = suspect && Math.abs(count - suspect.count) <= suspect.count * 0.1;
  if (same && now - suspect.since >= ODD_SIZE_TRUST_MS) {
    return { accept: true, suspect: undefined };
  }
  return { accept: false, suspect: same ? suspect : { count, since: now } };
}

export function hash53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    let ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function contains(sorted, value) {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    let mid = (lo + hi) >>> 1;
    let v = sorted[mid];
    if (v == value) {
      return true;
    }
    if (v < value) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return false;
}

function normalizeHost(host) {
  host = (host ?? "").toLowerCase().replace(/\.$/, "");
  // IP addresses and single names (localhost, intranet) aren't on these lists.
  if (!host.includes(".") || host.includes(":") || /^[\d.]+$/.test(host)) {
    return null;
  }
  return host;
}

export const TwoTonedSafety = {
  _initialized: false,
  _sets: new Map(), // list id -> sorted Float64Array of hashes
  _meta: {}, // list id -> { updated, count, failed }
  _passes: new Map(), // browserId -> Set of sites let through in that tab
  _privateAllowed: new Map(), // domain -> expiry, private windows only
  _privateDismissed: new Map(), // site -> expiry, private windows only
  _updating: null,

  get dir() {
    return PathUtils.join(PathUtils.profileDir, "twotoned-safety");
  },

  get enabled() {
    return Services.prefs.getBoolPref(SAFETY_PREFS.enabled, true);
  },

  get lookalikeEnabled() {
    return Services.prefs.getBoolPref(SAFETY_PREFS.lookalike, true);
  },

  /** Off unless turned on in Settings: it asks registries about sites. */
  get newDomainsEnabled() {
    return Services.prefs.getBoolPref(SAFETY_PREFS.newDomains, false);
  },

  /**
   * Whether registries may be asked about sites opened here: not from
   * private windows or burner tabs.
   */
  mayLookUp(isPrivate, userContextId = 0) {
    let id = Number(userContextId);
    return !isPrivate && !(id >= lazy.BURNER_MIN && id < lazy.BURNER_MAX);
  },

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "http-on-modify-request");
    Services.obs.addObserver(this, "last-pb-context-exited");
    for (let pref of [
      SAFETY_PREFS.enabled,
      SAFETY_PREFS.lookalike,
      SAFETY_PREFS.newDomains,
      SAFETY_PREFS.downloads,
    ]) {
      Services.prefs.addObserver(pref, () => this._notify());
    }
    if (this.lookalikeEnabled) {
      lazy.TwoTonedLookalike.load();
    }
    lazy.TwoTonedDomainAge.init();
    lazy.TwoTonedSiteCheck.init();
    this._loadSaved()
      .catch(console.error)
      .finally(() => {
        lazy.setTimeout(() => this.maybeUpdate(), FIRST_CHECK_DELAY_MS);
        // Often, so hourly lists are checked close to on time; lists that
        // aren't due are skipped without any request.
        lazy.setInterval(() => this.maybeUpdate(), 10 * 60 * 1000);
      });
  },

  _notify() {
    Services.obs.notifyObservers(null, SAFETY_TOPIC);
  },

  // ---- Lists ----

  async _loadSaved() {
    try {
      this._meta = await IOUtils.readJSON(PathUtils.join(this.dir, "lists.json"));
    } catch {
      this._meta = {};
    }
    for (let list of LISTS) {
      try {
        let bytes = await IOUtils.read(PathUtils.join(this.dir, `${list.id}.bin`));
        this._sets.set(list.id, new Float64Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 8));
      } catch {
        // Not downloaded yet.
      }
    }
    this._notify();
  },

  /** Updates lists that are due (or all of them with force). */
  maybeUpdate(force = false) {
    if (this._updating) {
      return this._updating;
    }
    let now = Date.now();
    let due = LISTS.filter(list => {
      let meta = this._meta[list.id];
      if (force) {
        return true;
      }
      if (meta?.failed && now - meta.failed < RETRY_AFTER_MS) {
        return false;
      }
      let checked = Math.max(meta?.updated ?? 0, meta?.checked ?? 0);
      return !this._sets.has(list.id) || !(now - checked < list.everyHours * HOUR_MS);
    });
    if (!this.enabled || !due.length) {
      return Promise.resolve();
    }
    this._updating = (async () => {
      for (let list of due) {
        try {
          await this._updateList(list);
        } catch (e) {
          console.error(`TwoToned: couldn't update ${list.name}:`, e);
          this._meta[list.id] = { ...this._meta[list.id], failed: Date.now() };
        }
      }
      await IOUtils.makeDirectory(this.dir, { ignoreExisting: true });
      await IOUtils.writeJSON(PathUtils.join(this.dir, "lists.json"), this._meta);
    })().finally(() => {
      this._updating = null;
      this._notify();
    });
    this._notify();
    return this._updating;
  },

  get updating() {
    return !!this._updating;
  },

  /** Deletes the downloaded lists and downloads them again (Settings › Saved data). */
  async redownload() {
    await this._updating?.catch(() => {});
    for (let list of LISTS) {
      await IOUtils.remove(PathUtils.join(this.dir, `${list.id}.bin`), { ignoreAbsent: true });
    }
    await IOUtils.remove(PathUtils.join(this.dir, "lists.json"), { ignoreAbsent: true });
    this._sets.clear();
    this._meta = {};
    this._notify();
    return this.maybeUpdate(true);
  },

  async _updateList(list) {
    let meta = this._meta[list.id] ?? {};
    let headers = {};
    // Lets the server answer "not changed" (304) without sending the list.
    if (this._sets.has(list.id)) {
      if (meta.etag) {
        headers["If-None-Match"] = meta.etag;
      } else if (meta.lastModified) {
        headers["If-Modified-Since"] = meta.lastModified;
      }
    }
    let response = await fetch(list.url, { cache: "no-store", credentials: "omit", headers });
    if (response.status == 304) {
      this._meta[list.id] = { ...meta, checked: Date.now(), failed: undefined };
      return;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    let text = await response.text();
    if (text.length > MAX_DOWNLOAD_BYTES) {
      throw new Error("list too large");
    }
    let worker = new ChromeWorker("resource:///modules/twotoned/TwoTonedSafetyWorker.js");
    let hashes = await new Promise((resolve, reject) => {
      worker.onmessage = e => resolve(new Float64Array(e.data.buffer));
      worker.onerror = e => reject(new Error(e.message));
      worker.postMessage({ text });
    }).finally(() => worker.terminate());
    if (hashes.length < MIN_ENTRIES) {
      throw new Error(`only ${hashes.length} entries`);
    }
    let previous = this._sets.get(list.id)?.length;
    let verdict = sizeVerdict(previous, hashes.length, meta.suspect);
    if (!verdict.accept) {
      this._meta[list.id] = { ...meta, suspect: verdict.suspect };
      throw new Error(`${hashes.length} entries, was ${previous}: keeping the old list for now`);
    }
    await IOUtils.makeDirectory(this.dir, { ignoreExisting: true });
    await IOUtils.write(PathUtils.join(this.dir, `${list.id}.bin`), new Uint8Array(hashes.buffer), {
      tmpPath: PathUtils.join(this.dir, `${list.id}.bin.tmp`),
    });
    this._sets.set(list.id, hashes);
    this._meta[list.id] = {
      updated: Date.now(),
      count: hashes.length,
      etag: response.headers.get("ETag") ?? undefined,
      lastModified: response.headers.get("Last-Modified") ?? undefined,
    };
  },

  /** For Settings: [{ id, name, homepage, count, updated, failed }]. */
  listInfo() {
    return LISTS.map(list => ({
      id: list.id,
      name: list.name,
      homepage: list.homepage,
      loaded: this._sets.has(list.id),
      count: this._sets.get(list.id)?.length ?? 0,
      updated: this._meta[list.id]?.updated ?? null,
      checked: Math.max(this._meta[list.id]?.updated ?? 0, this._meta[list.id]?.checked ?? 0) || null,
      failed: this._meta[list.id]?.failed ?? null,
    }));
  },

  // ---- Checking ----

  /**
   * Whether a list entry names a well-known site itself (example.com or
   * www.example.com), which no list may block: a broken or tampered list
   * mustn't take out banks and big sites. Entries for their subdomains
   * (someone.weebly.com) still count.
   */
  _protected(domain) {
    let site = siteOf(domain);
    return (domain == site || domain == `www.${site}`) && lazy.TwoTonedLookalike.isWellKnown(domain);
  },

  /**
   * The list entry a host matches: { domain, list } or null. domain is what
   * the list names (the host or one of its parents).
   */
  lookup(host) {
    host = normalizeHost(host);
    if (!host || isSharedHost(host)) {
      return null;
    }
    let labels = host.split(".");
    for (let list of LISTS) {
      let set = this._sets.get(list.id);
      if (!set?.length) {
        continue;
      }
      // Never the top-level domain on its own.
      let last = list.subdomains ? labels.length - 2 : 0;
      for (let i = 0; i <= last; i++) {
        let candidate = i ? labels.slice(i).join(".") : host;
        if (contains(set, hash53(candidate)) && !this._protected(candidate)) {
          return { domain: candidate, list };
        }
      }
    }
    return null;
  },

  /**
   * Why a page shouldn't open without a warning, from what's already known
   * (no registry lookups), or null:
   *   { kind: "listed", host, site, domain, list }
   *   { kind: "reported", host, site, reports: [{ name, detail }] }
   *   { kind: "lookalike", host, site, target, how }
   *   { kind: "new", host, site, days }
   * host is ASCII; site is its registrable domain. With ignoreAllowances,
   * sites the user let through count too (for downloads, which are held
   * whatever the page was allowed).
   */
  assess(url, isPrivate = false, { ignoreAllowances = false } = {}) {
    let uri;
    try {
      uri = Services.io.newURI(url);
    } catch {
      return null;
    }
    if (!["http", "https"].includes(uri.scheme)) {
      return null;
    }
    let host = normalizeHost(uri.asciiHost);
    if (!host) {
      return null;
    }
    let site = siteOf(host);
    if (this.enabled) {
      let hit = this.lookup(host);
      if (hit && (ignoreAllowances || !this.isAllowed(hit.domain, isPrivate))) {
        return { kind: "listed", host, site, domain: hit.domain, list: hit.list };
      }
    }
    // Reported by a service the user added a key for: no 30-day allowance.
    let reports = lazy.TwoTonedSiteCheck.reported(url, isPrivate);
    if (reports) {
      return { kind: "reported", host, site, reports };
    }
    if (!ignoreAllowances && this.isDismissed(site, isPrivate)) {
      return null;
    }
    if (this.lookalikeEnabled) {
      let found = lazy.TwoTonedLookalike.check(host);
      if (found) {
        return { kind: "lookalike", host, site, ...found };
      }
    }
    if (this.newDomainsEnabled && !lazy.TwoTonedLookalike.isWellKnown(host)) {
      let days = lazy.TwoTonedDomainAge.newDays(site, isPrivate);
      if (days != null) {
        return { kind: "new", host, site, days };
      }
    }
    return null;
  },

  /** Whether the page's domain should be looked up before it opens. */
  needsAgeLookup(host, site, isPrivate, userContextId = 0) {
    return (
      this.newDomainsEnabled &&
      this.mayLookUp(isPrivate, userContextId) &&
      !this.isDismissed(site, isPrivate) &&
      !lazy.TwoTonedLookalike.isWellKnown(host) &&
      lazy.TwoTonedDomainAge.needsLookup(site, isPrivate)
    );
  },

  observe(subject, topic) {
    if (topic == "last-pb-context-exited") {
      this._privateAllowed.clear();
      this._privateDismissed.clear();
      return;
    }
    if (topic != "http-on-modify-request") {
      return;
    }
    let channel = subject.QueryInterface(Ci.nsIHttpChannel);
    let host;
    try {
      host = normalizeHost(channel.URI.asciiHost);
    } catch {
      return;
    }
    if (!host) {
      return;
    }
    let loadInfo = channel.loadInfo;
    let topLevel = loadInfo.externalContentPolicyType == Ci.nsIContentPolicy.TYPE_DOCUMENT;
    let context = loadInfo.targetBrowsingContext ?? loadInfo.browsingContext;
    let browserId = context?.top?.browserId ?? 0;
    let isPrivate = loadInfo.originAttributes.privateBrowsingId > 0;
    let site = siteOf(host);

    // VPN guard first, so not even a site check is sent without a VPN.
    if (topLevel) {
      let browser = context?.top?.embedderElement;
      if (
        lazy.TwoTonedVPN.holds({
          host,
          site,
          isPrivate,
          userContextId: loadInfo.originAttributes.userContextId,
          browserId,
          browser,
        })
      ) {
        channel.cancel(Cr.NS_BINDING_ABORTED);
        let url = channel.URI.spec;
        if (browser) {
          Services.tm.dispatchToMainThread(() => this._load(browser, lazy.TwoTonedVPN.warningFor(url)));
        }
        return;
      }
    }

    let passes = this._passes.get(browserId);
    if (topLevel && passes && !passes.has(site)) {
      // A tab's pass ends when it moves to another site.
      this._passes.delete(browserId);
      passes = null;
    }
    if (passes?.has(site)) {
      return;
    }

    if (!topLevel) {
      // Pages and frames may not load anything from listed sites.
      let hit = this.enabled && this.lookup(host);
      if (
        (hit && !this.isAllowed(hit.domain, isPrivate)) ||
        lazy.TwoTonedSiteCheck.reportedHost(host, isPrivate)
      ) {
        channel.cancel(Cr.NS_ERROR_BLOCKED_BY_POLICY);
      }
      return;
    }

    let url = channel.URI.spec;
    let browser = context?.top?.embedderElement;
    let stop = () => {
      channel.cancel(Cr.NS_BINDING_ABORTED);
      if (browser) {
        Services.tm.dispatchToMainThread(() => this._showWarning(browser, url));
      }
    };
    if (this.assess(url, isPrivate)) {
      stop();
      return;
    }
    if (lazy.TwoTonedSiteCheck.needsCheck(url, isPrivate)) {
      if (channel.requestMethod != "GET") {
        // A form being sent can't be sent again from the checking page, so
        // hold it here until the services answer.
        channel.suspend();
        lazy.TwoTonedSiteCheck.check(url, isPrivate).then(() => {
          if (this.assess(url, isPrivate)) {
            channel.cancel(Cr.NS_BINDING_ABORTED);
            channel.resume();
            if (browser) {
              this._showWarning(browser, url);
            }
          } else {
            channel.resume();
          }
        }, e => {
          console.error("TwoToned: site check failed:", e);
          channel.resume();
        });
        return;
      }
      // The checking page asks the services (and the registry, if needed),
      // then opens the page or shows the warning.
      channel.cancel(Cr.NS_BINDING_ABORTED);
      if (browser) {
        Services.tm.dispatchToMainThread(() => this._showWarning(browser, url, { check: true }));
      }
      return;
    }
    if (!this.needsAgeLookup(host, site, isPrivate, loadInfo.originAttributes.userContextId)) {
      return;
    }

    // Hold the page while the registry answers, but not for long: if it's
    // slow, the page opens and the warning replaces it if the answer comes
    // while the tab is still on the site.
    channel.suspend();
    let waiting = true;
    let release = () => {
      if (waiting) {
        waiting = false;
        channel.resume();
      }
    };
    let timer = lazy.setTimeout(release, NEW_DOMAIN_WAIT_MS);
    lazy.TwoTonedDomainAge.lookUp(site, isPrivate).then(() => {
      lazy.clearTimeout(timer);
      let reason = this.assess(url, isPrivate);
      if (waiting) {
        if (reason) {
          channel.cancel(Cr.NS_BINDING_ABORTED);
        }
        release();
        if (reason && browser) {
          this._showWarning(browser, url);
        }
      } else if (reason && browser && !this._passes.get(browserId)?.has(site)) {
        let current = browser.currentURI;
        if (["http", "https"].includes(current?.scheme) && siteOf(current.asciiHost) == site) {
          this._showWarning(browser, current.spec);
        }
      }
    });
  },

  _showWarning(browser, url, { check = false } = {}) {
    this._load(browser, `${WARNING_URL}?${check ? "check=1&" : ""}url=${encodeURIComponent(url)}`);
  },

  _load(browser, warning) {
    try {
      browser.fixupAndLoadURIString(warning, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    } catch (e) {
      console.error("TwoToned: couldn't show the warning:", e);
    }
  },

  // ---- Letting a site through ----

  isAllowed(domain, isPrivate = false) {
    let expiry = isPrivate
      ? this._privateAllowed.get(domain)
      : readJSONPref(SAFETY_PREFS.allowed)[domain];
    return expiry > Date.now();
  },

  /** Whether lookalike and new-domain warnings were turned off for a site. */
  isDismissed(site, isPrivate = false) {
    let expiry = isPrivate
      ? this._privateDismissed.get(site)
      : readJSONPref(SAFETY_PREFS.dismissed)[site];
    return expiry > Date.now();
  },

  /**
   * Lets a site through after a warning (reason from assess()): for this tab
   * until it moves to another site, and with remember set, everywhere for 30
   * days. Private windows keep that in memory only. Continuing past a
   * lookalike or new-domain warning is always remembered.
   */
  allow(reason, { browserId = 0, isPrivate = false, remember = false } = {}) {
    if (browserId) {
      if (!this._passes.has(browserId)) {
        this._passes.set(browserId, new Set());
      }
      this._passes.get(browserId).add(reason.site);
    }
    if (reason.kind == "reported") {
      return; // warns every time: this tab only
    }
    let listed = reason.kind == "listed";
    if (listed && !remember) {
      return;
    }
    let key = listed ? reason.domain : reason.site;
    let expiry = Date.now() + ALLOW_DAYS * 24 * HOUR_MS;
    if (isPrivate) {
      (listed ? this._privateAllowed : this._privateDismissed).set(key, expiry);
      return;
    }
    let pref = listed ? SAFETY_PREFS.allowed : SAFETY_PREFS.dismissed;
    writeExpiringPref(pref, { ...readJSONPref(pref), [key]: expiry });
    this._notify();
  },

  /**
   * For Settings: [{ domain, expiry, kind }], soonest first. kind is
   * "listed" (a dangerous site) or "dismissed" (lookalike or new).
   */
  listAllowed() {
    let now = Date.now();
    let entries = [];
    for (let [pref, kind] of [
      [SAFETY_PREFS.allowed, "listed"],
      [SAFETY_PREFS.dismissed, "dismissed"],
    ]) {
      for (let [domain, expiry] of Object.entries(readJSONPref(pref))) {
        if (expiry > now) {
          entries.push({ domain, expiry, kind });
        }
      }
    }
    return entries.sort((a, b) => a.expiry - b.expiry);
  },

  disallow(domain, kind = "listed") {
    let pref = kind == "listed" ? SAFETY_PREFS.allowed : SAFETY_PREFS.dismissed;
    let map = readJSONPref(pref);
    delete map[domain];
    writeExpiringPref(pref, map);
    this._notify();
  },
};

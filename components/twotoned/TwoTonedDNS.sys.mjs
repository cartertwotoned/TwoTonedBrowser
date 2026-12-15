/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The encrypted DNS provider, chosen in TwoToned Settings › Privacy.
 *
 * The choice (twotoned.dns.provider) syncs; a NextDNS ID or custom address
 * doesn't (it can be personal, or only work on one network). A device that
 * gets "nextdns" or "custom" through Sync without its own ID or address
 * uses Quad9 until one is added. Firefox's DNS prefs are set on the default
 * branch, so they're never saved and always follow this choice.
 *
 * Each preset has the resolver's fixed IP address (network.trr.bootstrapAddr),
 * so finding the resolver itself doesn't go through your network's DNS.
 * Addresses were checked against each provider on 2026-12-15 (Mullvad's
 * public DNS, once planned here, closed on 2026-11-02).
 *
 * Firefox turns encrypted DNS (and Encrypted Client Hello) off by itself when
 * the computer's parental controls restrict websites; parentalControls()
 * says so, for Settings to explain.
 */

export const DNS_PREFS = {
  provider: "twotoned.dns.provider",
  nextdns: "twotoned.dns.nextdns",
  custom: "twotoned.dns.custom",
};

export const PROVIDERS = {
  quad9: {
    name: "Quad9",
    url: "https://dns.quad9.net/dns-query",
    bootstrap: "9.9.9.9",
    about: "Non-profit, based in Switzerland. Doesn't keep your IP address, and blocks known malware and phishing domains.",
    policy: "https://quad9.net/privacy/policy/",
  },
  quad9Unfiltered: {
    name: "Quad9 without malware blocking",
    url: "https://dns10.quad9.net/dns-query",
    bootstrap: "9.9.9.10",
    about: "The same Quad9 service, without blocking anything.",
    policy: "https://quad9.net/privacy/policy/",
  },
  cloudflare: {
    name: "Cloudflare",
    url: "https://mozilla.cloudflare-dns.com/dns-query",
    bootstrap: "162.159.61.4",
    about:
      "The address Firefox uses, under Cloudflare's agreement with Mozilla: your IP address isn't kept and query logs are deleted within a day. Blocks nothing.",
    policy: "https://developers.cloudflare.com/1.1.1.1/privacy/cloudflare-resolver-firefox/",
  },
  nextdns: {
    name: "NextDNS",
    url: null, // from your configuration ID
    bootstrap: "",
    about: "Blocks what you choose in your NextDNS account, with its own logging settings. Needs your configuration ID.",
    policy: "https://nextdns.io/privacy",
  },
  custom: {
    name: "Custom",
    url: null, // from the address you enter
    bootstrap: "",
    about: "Any DNS over HTTPS service. It sees the names of the sites you visit.",
    policy: null,
  },
};

const DEFAULT = "quad9";

/** A DNS over HTTPS address TwoToned accepts: https, a host, nothing else odd. */
export function isValidDoHURL(text) {
  if (typeof text != "string" || /\s/.test(text) || text.length > 500) {
    return false;
  }
  let url = URL.parse(text);
  return !!url && url.protocol == "https:" && !!url.hostname && !url.username && !url.password && !url.hash;
}

/** A NextDNS configuration ID (six letters and digits, as NextDNS shows it). */
export function isValidNextDNSID(text) {
  return typeof text == "string" && /^[a-z0-9]{6}$/i.test(text.trim());
}

/** The address and fixed IP for a choice, or null if it's missing its ID or address. */
export function resolverFor(provider, { nextdns = "", custom = "" } = {}) {
  if (provider == "nextdns") {
    return isValidNextDNSID(nextdns) ? { url: `https://dns.nextdns.io/${nextdns.trim().toLowerCase()}`, bootstrap: "" } : null;
  }
  if (provider == "custom") {
    return isValidDoHURL(custom.trim()) ? { url: custom.trim(), bootstrap: "" } : null;
  }
  let preset = PROVIDERS[provider];
  return preset ? { url: preset.url, bootstrap: preset.bootstrap } : null;
}

export const TwoTonedDNS = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this.apply();
    for (let pref of Object.values(DNS_PREFS)) {
      Services.prefs.addObserver(pref, () => this.apply());
    }
  },

  get provider() {
    let provider = Services.prefs.getStringPref(DNS_PREFS.provider, DEFAULT);
    return provider in PROVIDERS ? provider : DEFAULT;
  },

  /** What's in use: { provider, url, fellBack } (fellBack: the choice is missing its ID or address). */
  current() {
    let provider = this.provider;
    let resolver = resolverFor(provider, {
      nextdns: Services.prefs.getStringPref(DNS_PREFS.nextdns, ""),
      custom: Services.prefs.getStringPref(DNS_PREFS.custom, ""),
    });
    if (!resolver) {
      return { provider: DEFAULT, url: PROVIDERS[DEFAULT].url, bootstrap: PROVIDERS[DEFAULT].bootstrap, fellBack: true };
    }
    return { provider, ...resolver, fellBack: false };
  },

  apply() {
    let { url, bootstrap } = this.current();
    let defaults = Services.prefs.getDefaultBranch("");
    defaults.setStringPref("network.trr.uri", url);
    defaults.setStringPref("network.trr.custom_uri", url);
    defaults.setStringPref("network.trr.bootstrapAddr", bootstrap);
    // A value set in Firefox's own settings would win over these; TwoToned's
    // choice is the one that counts.
    for (let name of ["network.trr.uri", "network.trr.custom_uri", "network.trr.bootstrapAddr"]) {
      if (Services.prefs.prefHasUserValue(name)) {
        Services.prefs.clearUserPref(name);
      }
    }
  },

  /** Whether the computer's parental controls have turned encrypted DNS and ECH off. */
  parentalControls() {
    try {
      return Cc["@mozilla.org/parental-controls-service;1"].getService(Ci.nsIParentalControlsService)
        .parentalControlsEnabled;
    } catch {
      return false;
    }
  },
};

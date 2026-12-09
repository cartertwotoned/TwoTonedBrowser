/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Lookalike addresses: a site whose address imitates a well-known one, such
 * as pаypal.com (with a Cyrillic а), paypa1.com, gooogle.com,
 * paypal-login.com or paypal.com.verify-account.net. The well-known sites
 * are the 10,000 most linked-to sites (data/top-sites.txt, from the
 * Majestic Million). Everything is worked out on your computer.
 *
 * Kept free of browser APIs apart from load(), so the matching can be tested
 * on its own: pass a split(host) function that returns { reg, label } (the
 * registrable domain and its first label).
 */

/** Characters that look like Latin letters in common fonts (from Unicode TR39). */
const CONFUSABLES = {
  // Cyrillic
  а: "a", б: "b", в: "b", г: "r", е: "e", ё: "e", з: "3", і: "i", ї: "i", ј: "j",
  к: "k", м: "m", н: "h", о: "o", п: "n", р: "p", с: "c", т: "t", у: "y", х: "x",
  ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", һ: "h", ӏ: "l", ь: "b", ү: "y", ɡ: "g",
  // Greek
  α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t",
  υ: "u", χ: "x", ω: "w", ϲ: "c",
  // Digits and symbols that pass for letters
  0: "o", 1: "l", 3: "e",
  // Latin letters often swapped for each other
  ı: "i", ł: "l", ŀ: "l", ɩ: "i", ʟ: "l",
};

/** Letter pairs that read as one letter. */
const PAIRS = [
  [/rn/g, "m"],
  [/vv/g, "w"],
];

/**
 * Brands phishers put into longer names (paypal-login.com,
 * microsoftsupport.net). Distinctive names only, so ordinary words don't
 * trigger it.
 */
export const BRANDS = [
  "paypal", "microsoft", "office365", "outlook", "hotmail", "onedrive", "sharepoint",
  "netflix", "facebook", "instagram", "whatsapp", "google", "gmail", "youtube",
  "icloud", "appleid", "itunes", "coinbase", "binance", "metamask", "trezor",
  "steamcommunity", "steampowered", "roblox", "discord", "telegram", "dropbox",
  "docusign", "wellsfargo", "bankofamerica", "americanexpress", "capitalone",
  "citibank", "barclays", "santander", "linkedin", "spotify", "amazon", "ebay",
  "walmart", "fedex", "usps", "dhl", "twitter", "tiktok", "snapchat", "venmo",
  "cashapp", "shopify", "airbnb", "github", "openai",
];

/**
 * Words phishing sites add to a brand (paypal-secure-login.com). A brand in
 * a name only counts with one of these, since brands and fans use names like
 * netflixtechblog.com and killedbygoogle.com.
 */
const PHISHING_WORDS = [
  "login", "logon", "signin", "sign-in", "secure", "security", "verify", "verification",
  "account", "accounts", "update", "support", "helpdesk", "wallet", "auth", "recovery",
  "recover", "billing", "payment", "confirm", "unlock", "unlocked", "suspended", "alert",
  "alerts", "customer", "refund", "claim", "reward", "rewards", "giveaway", "bonus",
  "password", "validate", "validation", "restore", "access", "official", "invoice",
  "delivery", "tracking", "parcel", "airdrop",
];

/** Whether a name has the brand as a word: paypal-login, paypallogin, mypaypal. */
function containsBrand(name, brand) {
  return name
    .split("-")
    .some(token => token.startsWith(brand) || token.endsWith(brand));
}

function hasPhishingWord(name, brand) {
  let rest = name.replace(brand, "-");
  return PHISHING_WORDS.some(word => rest.includes(word));
}

/** Endings only institutions can register. */
const RESTRICTED = /\.(edu|gov|mil|int)(\.[a-z]{2})?$/;

const MIN_TYPO_LENGTH = 6; // shorter names have too many real neighbors
const TYPO_RANK = 500; // typos are only checked against the most popular sites
const MIN_LETTERS_LENGTH = 5; // for look-alike letters within the Latin alphabet

export function skeleton(label) {
  let s = label.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  s = Array.from(s, ch => CONFUSABLES[ch] ?? ch).join("");
  for (let [pattern, replacement] of PAIRS) {
    s = s.replace(pattern, replacement);
  }
  return s;
}

/** The name with one letter left out (not the first: oodle, interest and edhat are real words). */
function deletions(s) {
  let out = [];
  for (let i = 1; i < s.length; i++) {
    out.push(s.slice(0, i) + s.slice(i + 1));
  }
  return out;
}

function swaps(s) {
  let out = [];
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i] != s[i + 1]) {
      out.push(s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2));
    }
  }
  return out;
}

/** Builds the lookup tables from domains in rank order. */
export function buildIndex(domains, split) {
  let index = {
    regs: new Set(),
    bySkeleton: new Map(), // skeleton of label -> reg
    byLabel: new Map(), // label -> reg
    popular: new Map(), // label -> reg, most popular sites only (typo checks)
    byDeletion: new Map(), // popular label minus one letter -> reg
  };
  let rank = 0;
  for (let domain of domains) {
    let parts = split(domain);
    if (!parts || index.regs.has(parts.reg)) {
      continue;
    }
    rank++;
    index.regs.add(parts.reg);
    let { label, reg } = parts;
    if (!index.byLabel.has(label)) {
      index.byLabel.set(label, reg);
    }
    let skel = skeleton(label);
    if (!index.bySkeleton.has(skel)) {
      index.bySkeleton.set(skel, reg);
    }
    if (rank <= TYPO_RANK && label.length >= MIN_TYPO_LENGTH) {
      if (!index.popular.has(label)) {
        index.popular.set(label, reg);
      }
      for (let variant of deletions(label)) {
        if (!index.byDeletion.has(variant)) {
          index.byDeletion.set(variant, reg);
        }
      }
    }
  }
  return index;
}

/**
 * The well-known site a host imitates: { target, how } or null.
 * host: in Unicode (pаypal.com), not punycode, so look-alike letters show.
 */
export function findLookalike(host, index, split) {
  let parts = split(host);
  if (!parts || index.regs.has(parts.reg) || RESTRICTED.test(parts.reg)) {
    return null;
  }
  let { label, reg } = parts;
  let found = (target, how) => (target && target != reg ? { target, how } : null);

  // paypal.com.verify-account.net: a well-known address at the front.
  let labels = host.split(".");
  for (let n = 2; n < labels.length - 1; n++) {
    let front = labels.slice(0, n).join(".");
    if (index.regs.has(front)) {
      return found(front, "prefix");
    }
  }

  // The same name under another ending, like google.de, is left alone.
  if (index.byLabel.has(label)) {
    return null;
  }

  // pаypal.com, paypa1.com, rnicrosoft.com: different letters, same look.
  // Short Latin names have too many real neighbors (on3.com, one.com).
  let skel = skeleton(label);
  let otherScript = /[^\x00-\x7f]/.test(label);
  if (otherScript || skel.length >= MIN_LETTERS_LENGTH) {
    let result = found(index.bySkeleton.get(skel), "letters");
    if (result) {
      return result;
    }
  }
  if (!/^[a-z0-9-]+$/.test(skel)) {
    return null;
  }

  // amazn, paypl: a letter missing from one of the most popular sites.
  let result = found(index.byDeletion.get(skel), "typo");
  // gooogle: a letter doubled.
  for (let i = 1; !result && i < skel.length; i++) {
    if (skel[i] == skel[i - 1]) {
      result = found(index.popular.get(skel.slice(0, i) + skel.slice(i + 1)), "typo");
    }
  }
  // amzaon: two letters swapped.
  for (let variant of result ? [] : swaps(skel)) {
    result = found(index.popular.get(variant), "typo");
    if (result) {
      break;
    }
  }
  if (result) {
    return result;
  }

  // paypal-login.com, microsoftsupport.net: a brand with a phishing word.
  for (let brand of BRANDS) {
    if (containsBrand(skel, brand) && hasPhishingWord(skel, brand)) {
      let target = index.byLabel.get(brand);
      if (target) {
        return found(target, "brand");
      }
    }
  }
  return null;
}

// ---- In the browser ----

const lazy = {};
ChromeUtils.defineLazyGetter?.(lazy, "idn", () =>
  Cc["@mozilla.org/network/idn-service;1"].getService(Ci.nsIIDNService)
);

/** Splits a host with Firefox's public suffix list. */
export function browserSplit(host) {
  try {
    let ascii = lazy.idn.convertUTF8toACE(host);
    let reg = Services.eTLD.getBaseDomainFromHost(ascii);
    let suffix = Services.eTLD.getPublicSuffixFromHost(ascii);
    let label = reg.slice(0, -(suffix.length + 1));
    if (!label || label.includes(".")) {
      return null;
    }
    return {
      reg: lazy.idn.convertACEtoUTF8(reg),
      label: lazy.idn.convertACEtoUTF8(label),
    };
  } catch {
    return null; // IP addresses, single names
  }
}

export const TwoTonedLookalike = {
  _index: null,
  _loading: null,

  /** Loads the bundled list of well-known sites (once). */
  load() {
    this._loading ??= (async () => {
      let text = await (await fetch("chrome://browser/content/twotoned/top-sites.txt")).text();
      let domains = text.split("\n").filter(line => line && line[0] != "#");
      this._index = buildIndex(domains, browserSplit);
    })().catch(e => {
      console.error("TwoToned: couldn't load the list of well-known sites:", e);
      this._loading = null;
    });
    return this._loading;
  },

  get ready() {
    return !!this._index;
  },

  /** Whether the site is one of the well-known ones. */
  isWellKnown(host) {
    if (!this._index) {
      this.load();
      return false;
    }
    let parts = browserSplit(host);
    return !!parts && this._index.regs.has(parts.reg);
  },

  /** { target, how } if the host imitates a well-known site, else null. */
  check(host) {
    if (!this._index) {
      this.load();
      return null;
    }
    try {
      // Unicode, so look-alike letters show (the display form may be punycode).
      host = lazy.idn.convertACEtoUTF8(host);
    } catch {}
    return findLookalike(host.toLowerCase(), this._index, browserSplit);
  },
};

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Which sites Claude may read.
 *
 * - Banking and email sites are blocked by default. They're recognised by
 *   address (the lists and patterns below), so the check never needs to look
 *   inside the page. You can make an exception for one address (its full host
 *   name, so allowing google.com for Docs never opens mail.google.com).
 * - Sites you block are never read.
 * - Other sites need your OK: sharing a tab is an OK for its site until
 *   TwoToned closes, and so is "Allow" when Claude asks. "Always allow" keeps
 *   it. Rules for ordinary sites apply to the whole site (its main domain).
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  TwoTonedSites: "resource:///modules/twotoned/TwoTonedSites.sys.mjs",
});

export const CLAUDE_SITE_PREFS = {
  allowed: "twotoned.claude.sites.allowed",
  blocked: "twotoned.claude.sites.blocked",
  sensitiveAllowed: "twotoned.claude.sites.sensitiveAllowed",
};

// Each entry covers its subdomains too.
const EMAIL = [
  "mail.google.com", "inbox.google.com", "outlook.com", "outlook.live.com", "outlook.office.com",
  "outlook.office365.com", "hotmail.com", "live.com", "mail.yahoo.com", "mail.aol.com", "icloud.com",
  "proton.me", "protonmail.com", "tuta.com", "tutanota.com", "fastmail.com", "mail.zoho.com", "zoho.eu",
  "gmx.com", "gmx.net", "gmx.de", "web.de", "mail.com", "hey.com", "posteo.de", "mailbox.org",
  "startmail.com", "mail.ru",
];
// Host names starting with these are treated as email too (mail.example.com).
const EMAIL_PREFIXES = ["mail.", "webmail.", "email.", "inbox.", "owa."];

const BANKING = [
  // Payments, money apps and brokers
  "paypal.com", "venmo.com", "cash.app", "zellepay.com", "wise.com", "revolut.com", "n26.com", "monzo.com",
  "chime.com", "sofi.com", "coinbase.com", "kraken.com", "binance.com", "gemini.com", "crypto.com",
  "robinhood.com", "schwab.com", "fidelity.com", "vanguard.com", "etrade.com", "wealthsimple.com",
  "interactivebrokers.com", "americanexpress.com", "discover.com", "capitalone.com", "klarna.com",
  "affirm.com", "afterpay.com", "stripe.com", "square.com", "squareup.com",
  // Banks whose address doesn't say "bank"
  "chase.com", "wellsfargo.com", "citi.com", "pnc.com", "td.com", "ally.com", "usaa.com", "truist.com",
  "regions.com", "key.com", "navyfederal.org", "santander.com", "santander.co.uk", "barclays.com",
  "barclays.co.uk", "hsbc.com", "hsbc.co.uk", "natwest.com", "rbs.co.uk", "halifax.co.uk",
  "nationwide.co.uk", "firstdirect.com", "rbc.com", "bmo.com", "cibc.com", "desjardins.com", "tangerine.ca",
  "simplii.com", "anz.com", "anz.com.au", "westpac.com.au", "nab.com.au", "asb.co.nz", "kiwibank.co.nz",
  "ing.com", "ing.de", "ing.nl", "abnamro.nl", "bnpparibas.com", "bnpparibas.fr", "societegenerale.fr",
  "credit-agricole.fr", "lcl.fr", "sparkasse.de", "dkb.de", "comdirect.de", "unicredit.it",
  "intesasanpaolo.com", "bbva.com", "bbva.es", "sabadell.com", "ubs.com", "credit-suisse.com",
  "nordea.com", "danskebank.dk", "seb.se", "swedbank.se", "handelsbanken.se", "itau.com.br",
  "nubank.com.br", "mercadopago.com", "icicibank.com", "hdfcbank.com", "sbi.co.in", "paytm.com",
];
// Main domains with one of these words in them are treated as banking
// (bankofamerica.com, usbank.com, examplecreditunion.org, *.bank).
const BANKING_WORDS = ["bank", "banking", "creditunion", "fcu"];

function readList(pref) {
  return Services.prefs
    .getStringPref(pref, "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

function writeList(pref, list) {
  Services.prefs.setStringPref(pref, [...new Set(list)].sort().join(","));
}

function matches(host, entry) {
  return host == entry || host.endsWith("." + entry);
}

export const TwoTonedClaudeSites = {
  /** Sites OK'd until TwoToned closes (by sharing a tab or "Allow"). */
  _session: new Set(),
  /** Sites the user said no to until TwoToned closes. */
  _denied: new Set(),

  site(uri) {
    return lazy.TwoTonedSites.siteForURI(uri);
  },

  /** "banking", "email" or null, from the address alone. */
  sensitiveKind(uri) {
    let host = (uri?.asciiHost ?? "").toLowerCase();
    if (!host) {
      return null;
    }
    if (EMAIL.some(e => matches(host, e)) || EMAIL_PREFIXES.some(p => host.startsWith(p))) {
      return "email";
    }
    if (BANKING.some(e => matches(host, e)) || host.endsWith(".bank")) {
      return "banking";
    }
    let site = this.site(uri) ?? host;
    let name = site.split(".")[0];
    if (BANKING_WORDS.some(word => name.includes(word))) {
      return "banking";
    }
    return null;
  },

  /**
   * What Claude may do with a page at this address:
   *   { state: "allowed" | "ask" | "denied" | "blocked" | "sensitive", site, kind }
   */
  check(uri) {
    let site = this.site(uri);
    if (!site) {
      return { state: "blocked", site: null };
    }
    let host = uri.asciiHost.toLowerCase();
    if (readList(CLAUDE_SITE_PREFS.blocked).includes(site)) {
      return { state: "blocked", site };
    }
    let kind = this.sensitiveKind(uri);
    if (kind) {
      return readList(CLAUDE_SITE_PREFS.sensitiveAllowed).includes(host)
        ? { state: "allowed", site, kind, host }
        : { state: "sensitive", site, kind, host };
    }
    if (this._session.has(site) || readList(CLAUDE_SITE_PREFS.allowed).includes(site)) {
      return { state: "allowed", site };
    }
    if (this._denied.has(site)) {
      return { state: "denied", site };
    }
    return { state: "ask", site };
  },

  isAlwaysAllowed(site) {
    return readList(CLAUDE_SITE_PREFS.allowed).includes(site);
  },

  isBlocked(site) {
    return readList(CLAUDE_SITE_PREFS.blocked).includes(site);
  },

  /** OK for this session (sharing a tab, or "Allow"). */
  allowForSession(site) {
    this._denied.delete(site);
    this._session.add(site);
  },

  denyForSession(site) {
    this._session.delete(site);
    this._denied.add(site);
  },

  setAlwaysAllowed(site, on) {
    let list = readList(CLAUDE_SITE_PREFS.allowed).filter(s => s != site);
    if (on) {
      list.push(site);
      this._denied.delete(site);
      this.setBlocked(site, false);
    }
    writeList(CLAUDE_SITE_PREFS.allowed, list);
  },

  setBlocked(site, on) {
    let list = readList(CLAUDE_SITE_PREFS.blocked).filter(s => s != site);
    if (on) {
      list.push(site);
      this._session.delete(site);
      writeList(CLAUDE_SITE_PREFS.allowed, readList(CLAUDE_SITE_PREFS.allowed).filter(s => s != site));
    }
    writeList(CLAUDE_SITE_PREFS.blocked, list);
  },

  /** An exception for one banking or email address (its full host name). */
  setSensitiveAllowed(host, on) {
    let list = readList(CLAUDE_SITE_PREFS.sensitiveAllowed).filter(h => h != host);
    if (on) {
      list.push(host);
    }
    writeList(CLAUDE_SITE_PREFS.sensitiveAllowed, list);
  },

  /** For Settings. */
  lists() {
    return {
      allowed: readList(CLAUDE_SITE_PREFS.allowed),
      blocked: readList(CLAUDE_SITE_PREFS.blocked),
      sensitiveAllowed: readList(CLAUDE_SITE_PREFS.sensitiveAllowed),
    };
  },

  /** Session OKs end when Claude is turned off. */
  clearSession() {
    this._session.clear();
    this._denied.clear();
  },
};

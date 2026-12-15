/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * VPN guard (Settings › Privacy, off by default). When it's on and no VPN is
 * connected, opening a site or searching shows a warning page first, before
 * anything is sent to the site (TwoTonedSafety stops the request and asks
 * here). Where it applies: only private windows and burner tabs, or
 * everywhere. Pages already open aren't touched.
 *
 * While it's off, nothing here runs: no checks, no warnings.
 *
 * How a VPN is spotted:
 * - Mac and Linux: the route the computer would use to reach a public
 *   address (9.9.9.9; nothing is sent there). A VPN carries it through its
 *   own interface (utun, ipsec, ppp, tun, tap, wg). Asking for one address,
 *   not the default route, also catches VPNs that add two half routes
 *   instead of replacing the default one.
 * - Windows: Firefox's own check of the network adapters (VPN_DETECTED):
 *   WireGuard, OpenVPN and other virtual adapters, PPP, and adapters named
 *   VPN. It can't tell whether a connected adapter carries all traffic.
 * - Not visible from the computer: a VPN on the router, and iCloud Private
 *   Relay (which isn't a VPN).
 *
 * The answer is kept and checked again when the network changes and every
 * 30 seconds, so pages don't wait for it.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BURNER_MAX: "resource:///modules/twotoned/TwoTonedBurner.sys.mjs",
  BURNER_MIN: "resource:///modules/twotoned/TwoTonedBurner.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  clearInterval: "resource://gre/modules/Timer.sys.mjs",
});

export const VPN_PREF = "twotoned.vpn.guard"; // "off", "private" or "all"
export const VPN_TOPIC = "twotoned-vpn-changed";
export const VPN_WARNING_URL = "about:twotoned-warning?vpn=1";

const RECHECK_MS = 30 * 1000;
const PROBE_ADDRESS = "9.9.9.9";
const VPN_INTERFACE = /^(utun|ipsec|ppp|tun|tap|wg|nordlynx|proton|mullvad)/i;
const NETWORK_TOPICS = [
  "network:link-status-changed",
  "network:link-type-changed",
  "network:offline-status-changed",
];

/** Addresses on this computer or the local network: never held. */
function isLocal(host) {
  return (
    host == "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host) ||
    host == "::1" ||
    host == "[::1]"
  );
}

export const TwoTonedVPN = {
  // null until the first check has answered.
  _state: null, // { connected: bool, via: "utun4" | "" , checkedAt }
  _checking: null,
  _timer: null,
  _watching: false,
  _passes: new Map(), // browserId -> site let through once in that tab
  _windowPasses: new WeakSet(), // browser windows where the user said continue

  init() {
    Services.prefs.addObserver(VPN_PREF, () => this._update());
    this._update();
  },

  get mode() {
    let mode = Services.prefs.getStringPref(VPN_PREF, "off");
    return ["private", "all"].includes(mode) ? mode : "off";
  },

  get state() {
    return this._state;
  },

  _update() {
    let on = this.mode != "off";
    if (on && !this._watching) {
      this._watching = true;
      for (let topic of NETWORK_TOPICS) {
        Services.obs.addObserver(this, topic);
      }
      this._timer = lazy.setInterval(() => this.check(), RECHECK_MS);
      this.check();
    } else if (!on && this._watching) {
      this._watching = false;
      for (let topic of NETWORK_TOPICS) {
        Services.obs.removeObserver(this, topic);
      }
      lazy.clearInterval(this._timer);
      this._timer = null;
      this._state = null;
      this._passes.clear();
    }
    Services.obs.notifyObservers(null, VPN_TOPIC);
  },

  observe() {
    // The network changed: check again (a VPN may have connected or dropped).
    this.check();
  },

  /** Checks now. Resolves to the new state. */
  check() {
    this._checking ??= this._detect()
      .catch(e => {
        console.error("TwoToned: VPN check failed", e);
        return { connected: false, via: "" };
      })
      .then(found => {
        this._checking = null;
        let changed = found.connected != this._state?.connected || found.via != this._state?.via;
        this._state = { ...found, checkedAt: Date.now() };
        if (changed) {
          Services.obs.notifyObservers(null, VPN_TOPIC);
        }
        return this._state;
      });
    return this._checking;
  },

  async _detect() {
    if (AppConstants.platform == "win") {
      let link = Cc["@mozilla.org/network/network-link-service;1"].getService(Ci.nsINetworkLinkService);
      let connected = !!(link.platformDNSIndications & Ci.nsINetworkLinkService.VPN_DETECTED);
      return { connected, via: connected ? "VPN adapter" : "" };
    }
    let via = "";
    if (AppConstants.platform == "macosx") {
      let out = await this._run("/sbin/route", ["-n", "get", PROBE_ADDRESS]);
      via = /^\s*interface:\s*(\S+)/m.exec(out)?.[1] ?? "";
    } else {
      let ip = await lazy.Subprocess.pathSearch("ip").catch(() => null);
      if (ip) {
        let out = await this._run(ip, ["route", "get", PROBE_ADDRESS]);
        via = /\bdev\s+(\S+)/.exec(out)?.[1] ?? "";
      }
    }
    let connected = VPN_INTERFACE.test(via);
    return { connected, via: connected ? via : "" };
  },

  async _run(command, args) {
    let proc = await lazy.Subprocess.call({ command, arguments: args, stderr: "pipe" });
    let out = "";
    let chunk;
    while ((chunk = await proc.stdout.readString())) {
      out += chunk;
    }
    await proc.wait();
    return out;
  },

  /** Whether the guard covers this tab: private windows and burner tabs, or every tab. */
  applies(isPrivate, userContextId = 0) {
    let mode = this.mode;
    if (mode == "all") {
      return true;
    }
    let id = Number(userContextId);
    return mode == "private" && (isPrivate || (id >= lazy.BURNER_MIN && id < lazy.BURNER_MAX));
  },

  /**
   * Whether a page about to load should be held: the guard is on for the
   * tab, it's a website, and no VPN is connected (or the first check hasn't
   * answered yet). Called for each page load, before anything is sent.
   */
  holds({ host, site, isPrivate, userContextId, browserId, browser }) {
    if (!this.applies(isPrivate, userContextId) || isLocal(host)) {
      return false;
    }
    if (this._state?.connected) {
      return false;
    }
    let win = browser?.ownerGlobal;
    if (win && this._windowPasses.has(win)) {
      return false;
    }
    let pass = this._passes.get(browserId);
    if (pass && pass == site) {
      return false;
    }
    this._passes.delete(browserId);
    return true;
  },

  /** Continue without a VPN: this tab, until it goes to another site. */
  allowOnce(browserId, site) {
    this._passes.set(browserId, site);
  },

  /** Continue without a VPN: everything in this window, until it closes. */
  allowWindow(win) {
    if (win) {
      this._windowPasses.add(win);
    }
  },

  /** The warning page in place of url. */
  warningFor(url) {
    return `${VPN_WARNING_URL}&url=${encodeURIComponent(url)}`;
  },
};

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * When a site's bot protection turns TwoToned away, says so and offers the
 * fix. Akamai's "Access Denied" page (used by many shops and banks) comes
 * back as a 403 from a server named AkamaiGHost; privacy protections can
 * look unusual to it, and so can opening many pages quickly. The bar offers
 * relaxing fingerprinting protection for that site (and, if it already is,
 * "Fix this page"), the same switches as the TwoToned menu.
 *
 * Only the response's status and Server header are read, on this computer.
 */

import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const BAR = "twotoned-bot-block";
// The response arrives before the tab shows the page, and a bar added then
// is cleared when it does; so it waits (up to WAIT_MS) for the page.
const WAIT_MS = 10000;
const POLL_MS = 200;

/** Whether a top-level response is a bot protection block page. */
export function isBotBlock(status, server) {
  return status == 403 && /^AkamaiGHost\b/i.test(server ?? "");
}

export const TwoTonedBotBlock = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "http-on-examine-response");
  },

  observe(subject) {
    if (!(subject instanceof Ci.nsIHttpChannel)) {
      return;
    }
    let loadInfo = subject.loadInfo;
    if (!loadInfo?.isTopLevelLoad) {
      return;
    }
    let server = "";
    try {
      server = subject.getResponseHeader("Server");
    } catch {
      return;
    }
    let status = 0;
    try {
      status = subject.responseStatus;
    } catch {
      return;
    }
    if (!isBotBlock(status, server)) {
      return;
    }
    let browser = loadInfo.browsingContext?.top?.embedderElement;
    let site = TwoTonedSites.siteForURI(subject.URI);
    if (browser && site) {
      this._whenShown(browser, subject.URI.spec, () => this._offer(browser, site));
    }
  },

  _whenShown(browser, url, callback, waited = 0) {
    if (waited > WAIT_MS) {
      return;
    }
    if (browser.currentURI?.spec == url && !browser.webProgress?.isLoadingDocument) {
      callback();
      return;
    }
    lazy.setTimeout(() => this._whenShown(browser, url, callback, waited + POLL_MS), POLL_MS);
  },

  _offer(browser, site) {
    let gBrowser = [...Services.wm.getEnumerator("navigator:browser")]
      .map(win => win.gBrowser)
      .find(tabs => tabs?.getTabForBrowser(browser));
    if (!gBrowser) {
      return;
    }
    let isPrivate = lazy.PrivateBrowsingUtils.isBrowserPrivate(browser);
    let relaxed = TwoTonedSites.isRelaxed(site, isPrivate);
    if (TwoTonedSites.isFixed(site) || (relaxed && isPrivate)) {
      // Nothing more TwoToned can turn off here.
      return;
    }
    let box = gBrowser.getNotificationBox(browser);
    if (box.getNotificationWithValue(BAR)) {
      return;
    }
    let reload = () => browser.reload();
    let button = relaxed
      ? {
          label: "Fix this page",
          callback: () => {
            TwoTonedSites.setFixed(site, true);
            reload();
          },
        }
      : {
          label: "Relax protection for this site",
          callback: () => {
            TwoTonedSites.setRelaxed(site, true, isPrivate);
            reload();
          },
        };
    box
      .appendNotification(
        BAR,
        {
          label:
            `${site}'s bot protection turned TwoToned away. Its privacy protections can look unusual to ` +
            "the site; opening many pages quickly can too, and that usually clears within a day.",
          priority: box.PRIORITY_INFO_MEDIUM,
        },
        [button]
      )
      .catch(console.error);
  },
};

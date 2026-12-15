/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Clipboard alerts: tells you when a site writes to your clipboard or changes
 * what you copied, and shows the start of what's on it now (the rest masked,
 * since it may be a password, with Show for the whole text; nothing at all
 * when it came from a password field). Optionally clears the clipboard
 * a while after you copy from a website (off by default; trusted sites are
 * skipped unless you turn it on for them).
 */

import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const CLIPBOARD_PREFS = {
  alerts: "twotoned.clipboard.alerts",
  clearAfter: "twotoned.clipboard.clearAfterSeconds",
};

const NOTIFICATION_ID = "twotoned-clipboard";
const PREVIEW_LENGTH = 120;

export function readClipboardText() {
  try {
    let trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
    trans.init(null);
    trans.addDataFlavor("text/plain");
    Services.clipboard.getData(trans, Services.clipboard.kGlobalClipboard);
    let data = {};
    trans.getTransferData("text/plain", data);
    return data.value?.QueryInterface(Ci.nsISupportsString).data ?? "";
  } catch {
    return "";
  }
}

const MASK_SHOWN = 4; // characters shown before the mask

function preview(text) {
  let oneLine = text.replace(/\r?\n/g, " ⏎ ").replace(/\s+/g, " ").trim();
  return oneLine.length > PREVIEW_LENGTH ? oneLine.slice(0, PREVIEW_LENGTH) + "…" : oneLine;
}

/** The first few characters, the rest as dots, and the length. */
export function masked(text) {
  let oneLine = text.replace(/\s+/g, " ").trim();
  let chars = [...oneLine];
  // At most a quarter of it, so little of a short password shows.
  let shown = chars.slice(0, Math.min(MASK_SHOWN, Math.floor(chars.length / 4))).join("");
  let count = chars.length == 1 ? "1 character" : `${chars.length} characters`;
  return `“${shown}${"•".repeat(Math.min(8, chars.length - [...shown].length))}” (${count})`;
}

/** Clears the clipboard some time after a copy, if it still holds that copy. */
const AutoClear = {
  timer: null,
  schedule(site) {
    if (!site || !TwoTonedSites.clearsClipboard(site)) {
      return;
    }
    let seconds = Services.prefs.getIntPref(CLIPBOARD_PREFS.clearAfter, 0);
    if (seconds <= 0) {
      return;
    }
    lazy.clearTimeout(this.timer);
    // Read after the copy has landed.
    lazy.setTimeout(() => {
      let copied = readClipboardText();
      if (!copied) {
        return;
      }
      lazy.clearTimeout(this.timer);
      this.timer = lazy.setTimeout(() => {
        // Don't clear something copied since, in another app or here.
        if (readClipboardText() == copied) {
          Services.clipboard.emptyClipboard(Services.clipboard.kGlobalClipboard);
        }
      }, seconds * 1000);
    }, 300);
  },
};

export class TwoTonedClipboardParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    if (name != "TwoToned:Clipboard") {
      return;
    }
    let site = TwoTonedSites.siteForURI(this.manager.documentURI);
    AutoClear.schedule(site);
    if (data.kind == "copy" || !Services.prefs.getBoolPref(CLIPBOARD_PREFS.alerts, true)) {
      return;
    }
    let browser = this.browsingContext.top.embedderElement;
    if (!site || !browser || TwoTonedSites.isClipboardQuiet(site)) {
      return;
    }
    let hidden = !!data.fromPassword;
    if (data.kind == "changed") {
      this._alert(browser, site, data.kind, data.text, { hidden });
    } else {
      // The write finishes asynchronously; read what landed.
      lazy.setTimeout(() => this._alert(browser, site, data.kind, readClipboardText(), { hidden }), 300);
    }
  }

  async _alert(browser, site, kind, text, { hidden = false, reveal = false } = {}) {
    let box = browser.getTabBrowser?.()?.getNotificationBox(browser);
    if (!box) {
      return;
    }
    box.getNotificationWithValue(NOTIFICATION_ID)?.close();
    let shown;
    if (hidden) {
      shown = " (from a password field, so it isn't shown).";
    } else if (!text) {
      shown = ".";
    } else {
      shown = reveal ? `: “${preview(text)}”` : `: ${masked(text)}`;
    }
    let label =
      kind == "changed"
        ? `${site} changed what you copied. Your clipboard now has${shown}`
        : `${site} copied to your clipboard${shown}`;
    let buttons = [];
    if (text && !hidden && !reveal) {
      buttons.push({
        label: "Show",
        callback: () => {
          lazy.setTimeout(() => this._alert(browser, site, kind, text, { reveal: true }), 0);
        },
      });
    }
    buttons.push(
      {
        label: "Clear clipboard",
        callback: () => {
          Services.clipboard.emptyClipboard(Services.clipboard.kGlobalClipboard);
        },
      }
    );
    if (!lazy.PrivateBrowsingUtils.isBrowserPrivate(browser)) {
      buttons.push({
        label: "Stop alerts for this site",
        callback: () => TwoTonedSites.setClipboardQuiet(site, true),
      });
    }
    await box.appendNotification(
      NOTIFICATION_ID,
      {
        label,
        priority: kind == "changed" ? box.PRIORITY_WARNING_MEDIUM : box.PRIORITY_INFO_MEDIUM,
      },
      buttons
    );
  }
}

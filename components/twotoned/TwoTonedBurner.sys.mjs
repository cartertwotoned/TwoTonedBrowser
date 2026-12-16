/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Burner tabs: throwaway tabs with their own cookie jar that keep no history
 * and are forgotten when closed.
 *
 * Each burner gets a fresh container (userContextId) from a range kept for
 * burners, with no entry in Firefox's container list. Firefox opens links
 * from a container tab in the same container (a link in a new tab or window,
 * a pop-up, target=_blank), so everything opened from a burner shares its jar
 * and is a burner too. Same-tab navigation stays in the tab.
 *
 * patches/0008-burner-tabs.patch makes tabs in the burner range keep no
 * history, leaves them out of the saved session and the closed-tabs list, and
 * skips search and form history. When the last tab of a burner closes, its
 * cookies, storage and cache are deleted. Burners that were open when
 * TwoToned last quit are deleted at the next start.
 *
 * Opening untrusted sites in burners (Settings › Tabs, off by default):
 * contextForNavigation() is asked, through TwoTonedAccounts and
 * patches/0009, which container a page from another site should load in.
 * For a site that isn't trusted, has no accounts and isn't a sign-in or
 * payment page (SIGN_IN_HOSTS), it answers with a new burner, and Firefox
 * opens the page in a new tab in it. patches/0023-auto-burner.patch keeps
 * redirects, form posts, pop-ups that talk to their opener, and pages
 * moving within their own site where they are, and with "Links from other
 * sites" also typed addresses and bookmarks.
 */

import { SHORTCUTS, TwoTonedShortcuts } from "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs";
import {
  DEFAULTS as ACCENT_DEFAULTS,
  PREFS as ACCENT_PREFS,
  sanitizeColor,
} from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  TwoTonedAccounts: "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs",
  TwoTonedLock: "resource:///modules/twotoned/TwoTonedLock.sys.mjs",
  TwoTonedSites: "resource:///modules/twotoned/TwoTonedSites.sys.mjs",
});

// Keep in step with patches/0008-burner-tabs.patch.
export const BURNER_MIN = 0x70000000;
export const BURNER_MAX = 0x7f000000; // exclusive

/** Burner containers in use, so their data can be deleted after a crash. */
const PENDING_PREF = "twotoned.burner.pending";
const ATTR = "twotoned-burner";
export const BURNER_PREFS = {
  color: "twotoned.burner.color", // "" matches TwoToned's colors
  newTabs: "twotoned.burner.newTabs", // new tabs (Cmd+T, +) are burners
  // Untrusted sites open in burners: "off", "links" (links from other
  // sites) or "all" (also typed addresses, bookmarks and search results).
  // Keep in step with patches/0023-auto-burner.patch.
  untrusted: "twotoned.burner.untrusted",
};
export const UNTRUSTED_MODES = ["off", "links", "all"];

/**
 * Sign-in and payment pages that never move into a burner: moving them in
 * the middle of a sign-in or a payment would break it. A host matches
 * itself and its subdomains; a path, if given, must start the page's path
 * (www.facebook.com/v matches the versioned sign-in pages, /v19.0/dialog/oauth).
 * Bank checks (3-D Secure) are form posts or frames, which never move anyway.
 */
export const SIGN_IN_HOSTS = [
  // Sign in with Google, Microsoft, Apple, Facebook, GitHub and others
  "accounts.google.com",
  "accounts.youtube.com",
  "login.microsoftonline.com",
  "login.microsoft.com",
  "login.live.com",
  "account.live.com",
  "appleid.apple.com",
  "idmsa.apple.com",
  "www.facebook.com/dialog/oauth",
  "www.facebook.com/v",
  "github.com/login",
  "github.com/session",
  "gitlab.com/oauth",
  "gitlab.com/users/sign_in",
  "discord.com/oauth2",
  "discord.com/login",
  "x.com/i/oauth2",
  "api.x.com/oauth",
  "api.twitter.com/oauth",
  "www.linkedin.com/oauth",
  "login.yahoo.com",
  "api.login.yahoo.com",
  "id.atlassian.com",
  "auth.atlassian.com",
  "slack.com/oauth",
  "slack.com/openid",
  "www.amazon.com/ap",
  "na.account.amazon.com",
  "id.twitch.tv",
  "accounts.spotify.com",
  "login.salesforce.com",
  // Sign-in services that sites use for their own logins
  "auth0.com",
  "okta.com",
  "oktapreview.com",
  "onelogin.com",
  "duosecurity.com",
  "clerk.accounts.dev",
  "accounts.dev",
  "login.gov",
  "b2clogin.com",
  "cognito.amazoncognito.com",
  "amazoncognito.com",
  "auth.services.adobe.com",
  "steamcommunity.com/openid",
  // Payments
  "paypal.com",
  "paypalobjects.com",
  "checkout.stripe.com",
  "connect.stripe.com",
  "hooks.stripe.com",
  "pay.google.com",
  "payments.google.com",
  "pay.amazon.com",
  "payments.amazon.com",
  "klarna.com",
  "afterpay.com",
  "clearpay.co.uk",
  "affirm.com",
  "checkout.shopify.com",
  "shop.app",
  "squareup.com/login",
  "checkout.square.site",
  "venmo.com",
  "cash.app",
  "wise.com/login",
  "link.com",
];

/** Whether a page is a sign-in or payment page from SIGN_IN_HOSTS. */
export function isSignInPage(uri) {
  let host, path;
  try {
    host = uri.asciiHost.toLowerCase();
    path = uri.filePath.toLowerCase();
  } catch {
    return false;
  }
  return SIGN_IN_HOSTS.some(entry => {
    let slash = entry.indexOf("/");
    let entryHost = slash < 0 ? entry : entry.slice(0, slash);
    let entryPath = slash < 0 ? "" : entry.slice(slash);
    return (
      (host == entryHost || host.endsWith("." + entryHost)) &&
      path.startsWith(entryPath)
    );
  });
}
const MENU_ID = "twotoned-context-openlinkinburner";
const APPMENU_ID = "twotoned-appmenu-burner";
const STYLE_URI =
  "data:text/css;charset=utf-8," +
  encodeURIComponent(`
  .tabbrowser-tab[${ATTR}] .tab-background {
    outline: 1.5px dashed var(--twotoned-burner-color, #8b4fc9) !important;
    outline-offset: -1.5px;
  }
  .tabbrowser-tab[${ATTR}] .tab-label-container::before {
    content: "Burner · ";
    color: var(--twotoned-burner-color, #8b4fc9);
    font-weight: 600;
  }
  .tabbrowser-tab[${ATTR}] .tab-label-container {
    display: flex;
  }
`);

export const TwoTonedBurner = {
  _initialized: false,
  _windows: new WeakSet(),

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._clearLeftovers();
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    for (let pref of [BURNER_PREFS.color, ACCENT_PREFS.color, ACCENT_PREFS.secondary, ACCENT_PREFS.twoTone]) {
      Services.prefs.addObserver(pref, this);
    }
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._setUpWindow(win);
      }
    }
  },

  observe(subject, topic) {
    if (topic == "browser-delayed-startup-finished") {
      this._setUpWindow(subject);
    } else if (topic == "nsPref:changed") {
      for (let win of Services.wm.getEnumerator("navigator:browser")) {
        this._applyColor(win);
      }
    }
  },

  isBurnerContext(userContextId) {
    let id = Number(userContextId);
    return id >= BURNER_MIN && id < BURNER_MAX;
  },

  isBurnerTab(tab) {
    return this.isBurnerContext(tab?.userContextId);
  },

  /** Opens a new burner tab in a normal window and selects it. */
  open(win, url = null) {
    if (lazy.TwoTonedLock.burnersLocked) {
      // App lock covers burner tabs: unlock first, then open it.
      lazy.TwoTonedLock.unlock(win).then(ok => ok && this.open(win, url));
      return null;
    }
    if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      // Private windows already forget everything; open a burner in a normal one.
      win = Services.wm.getMostRecentNonPBBrowserWindow?.() ?? null;
      if (!win) {
        return null;
      }
    }
    let userContextId = this._newContext();
    let tab = win.gBrowser.addTab(url ?? win.BROWSER_NEW_TAB_URL ?? "about:newtab", {
      userContextId,
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    win.gBrowser.selectedTab = tab;
    if (!url) {
      win.gURLBar?.select();
    }
    return tab;
  },

  /** "off", "links" or "all": when untrusted sites open in burners. */
  get untrustedMode() {
    let mode = Services.prefs.getStringPref(BURNER_PREFS.untrusted, "off");
    return UNTRUSTED_MODES.includes(mode) ? mode : "off";
  },

  /**
   * The container a page from another site should load in when untrusted
   * sites open in burners: a new burner, or null to leave it where it is.
   * Only pages outside any container move, never one already in a burner,
   * an account or a container of your own. patches/0023 decides which loads
   * are asked (links only, or typed addresses too) and keeps redirects, form
   * posts and pop-ups where they are.
   */
  contextForNavigation(uri, baselineUserContextId) {
    if (baselineUserContextId != 0 || this.untrustedMode == "off" || lazy.TwoTonedLock.burnersLocked) {
      return null;
    }
    let site = lazy.TwoTonedAccounts.siteOf(uri);
    if (
      !site ||
      lazy.TwoTonedSites.isTrusted(site) ||
      lazy.TwoTonedAccounts.listAll().some(entry => entry.site == site && entry.accounts?.length) ||
      isSignInPage(uri)
    ) {
      return null;
    }
    // Recorded when its tab opens (_markTab); a load that doesn't go ahead
    // leaves nothing to delete.
    let inUse = new Set(this._pending());
    let id;
    do {
      id = BURNER_MIN + Math.floor(Math.random() * (BURNER_MAX - BURNER_MIN));
    } while (inUse.has(id));
    return id;
  },

  /** A container number that no open tab is using. */
  _newContext() {
    let inUse = new Set(this._pending());
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      for (let tab of win.gBrowser?.tabs ?? []) {
        inUse.add(tab.userContextId);
      }
    }
    let id;
    do {
      id = BURNER_MIN + Math.floor(Math.random() * (BURNER_MAX - BURNER_MIN));
    } while (inUse.has(id));
    this._setPending([...inUse].filter(i => this.isBurnerContext(i)).concat(id));
    return id;
  },

  _pending() {
    return Services.prefs
      .getStringPref(PENDING_PREF, "")
      .split(",")
      .map(Number)
      .filter(id => this.isBurnerContext(id));
  },

  _setPending(ids) {
    Services.prefs.setStringPref(PENDING_PREF, [...new Set(ids)].join(","));
  },

  /** Deletes a burner's cookies, storage and cache. */
  _forget(userContextId) {
    Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId });
    this._setPending(this._pending().filter(id => id != userContextId));
  },

  /** Burners from the last run, closed by quitting or a crash. */
  _clearLeftovers() {
    for (let id of this._pending()) {
      this._forget(id);
    }
  },

  /** Forgets every burner that no longer has an open tab. */
  _forgetClosed() {
    let open = new Set();
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed) {
        continue;
      }
      for (let tab of win.gBrowser?.tabs ?? []) {
        if (!tab.closing && this.isBurnerTab(tab)) {
          open.add(tab.userContextId);
        }
      }
    }
    for (let id of this._pending()) {
      if (!open.has(id)) {
        this._forget(id);
      }
    }
  },

  _markTab(tab) {
    if (!this.isBurnerTab(tab)) {
      tab.removeAttribute(ATTR);
      return;
    }
    tab.setAttribute(ATTR, "true");
    // The patch sets this when the tab's browser is made; make sure.
    let browser = tab.linkedBrowser;
    browser?.setAttribute("disableglobalhistory", "true");
    try {
      if (browser?.browsingContext) {
        browser.browsingContext.useGlobalHistory = false;
      }
    } catch {}
    if (!this._pending().includes(tab.userContextId)) {
      this._setPending([...this._pending(), tab.userContextId]);
    }
  },

  get newTabsAreBurners() {
    return Services.prefs.getBoolPref(BURNER_PREFS.newTabs, false);
  },

  /** The outline and label color: the one picked in Settings, else TwoToned's second color. */
  get color() {
    let picked = Services.prefs.getStringPref(BURNER_PREFS.color, "");
    if (picked) {
      return sanitizeColor(picked, ACCENT_DEFAULTS.secondary);
    }
    return Services.prefs.getBoolPref(ACCENT_PREFS.twoTone, true)
      ? sanitizeColor(Services.prefs.getStringPref(ACCENT_PREFS.secondary, ""), ACCENT_DEFAULTS.secondary)
      : sanitizeColor(Services.prefs.getStringPref(ACCENT_PREFS.color, ""), ACCENT_DEFAULTS.color);
  },

  _applyColor(win) {
    win.document.documentElement.style.setProperty("--twotoned-burner-color", this.color);
  },

  _setUpWindow(win) {
    if (this._windows.has(win) || !win.gBrowser) {
      return;
    }
    this._windows.add(win);
    let doc = win.document;
    win.windowUtils.loadSheetUsingURIString(STYLE_URI, win.windowUtils.AUTHOR_SHEET);
    this._applyColor(win);

    for (let tab of win.gBrowser.tabs) {
      this._markTab(tab);
    }
    win.gBrowser.tabContainer.addEventListener("TabOpen", e => this._markTab(e.target));
    win.gBrowser.tabContainer.addEventListener("TabClose", () =>
      lazy.setTimeout(() => this._forgetClosed(), 0)
    );
    win.addEventListener("unload", () => lazy.setTimeout(() => this._forgetClosed(), 0));

    if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      return;
    }

    // New tabs as burners, when chosen in Settings. The + button, Cmd+T and
    // File › New Tab all go through BrowserCommands.openTab.
    let openTab = win.BrowserCommands?.openTab?.bind(win.BrowserCommands);
    if (openTab) {
      win.BrowserCommands.openTab = (options = {}) =>
        this.newTabsAreBurners && !options.url ? this.open(win) : openTab(options);
    }

    // Shortcut: Cmd+Option+B on Mac, Ctrl+Alt+B elsewhere, unless changed in Settings.
    TwoTonedShortcuts.register(win, "burner", w => this.open(w));

    // App menu: "New burner tab" after "New private window".
    let cache = doc.getElementById("appMenu-viewCache");
    let after = cache?.content?.getElementById?.("appMenu-new-private-window-button2");
    if (after && !cache.content.getElementById(APPMENU_ID)) {
      let item = doc.createXULElement("toolbarbutton");
      item.id = APPMENU_ID;
      item.className = "subviewbutton";
      item.setAttribute("label", "New burner tab");
      item.setAttribute("key", SHORTCUTS.burner.keyId);
      item.addEventListener("command", () => this.open(win));
      after.after(item);
    }

    this._setUpContextMenu(win);
    this._setUpNewTabMenu(win);
  },

  /**
   * Right-click (or long press) on the + button: just "New tab" and "New
   * burner tab", in place of Firefox's container list. Runs after Firefox
   * fills the menu, since popupshowing bubbles up to the window.
   */
  _setUpNewTabMenu(win) {
    let doc = win.document;
    win.addEventListener("popupshowing", event => {
      let popup = event.target;
      if (!popup.classList?.contains("new-tab-popup") && popup.id != "new-tab-button-popup") {
        return;
      }
      if (event.defaultPrevented) {
        return;
      }
      let item = (label, id, command) => {
        let el = doc.createXULElement("menuitem");
        el.setAttribute("label", label);
        if (id) {
          el.setAttribute("key", id);
        }
        el.addEventListener("command", e => {
          e.stopPropagation();
          command();
        });
        return el;
      };
      popup.replaceChildren(
        item("New tab", null, () =>
          // Firefox's own new tab, even when new tabs are set to burners.
          win.openTrustedLinkIn(win.BROWSER_NEW_TAB_URL, "tab", { userContextId: 0 })
        ),
        item("New burner tab", SHORTCUTS.burner.keyId, () => this.open(win))
      );
    });
  },

  /**
   * Link menu: "Open Link in New Burner Tab" everywhere; inside a burner, the
   * container items are labeled for burners and a new window is a burner too.
   */
  _setUpContextMenu(win) {
    let doc = win.document;
    let menu = doc.getElementById("contentAreaContextMenu");
    let anchor = doc.getElementById("context-openlinkincontainertab");
    if (!menu || !anchor) {
      return;
    }
    let item = doc.createXULElement("menuitem");
    item.id = MENU_ID;
    item.className = "context-menu-open-link";
    item.setAttribute("label", "Open Link in New Burner Tab");
    item.addEventListener("command", () => {
      let cm = win.gContextMenu;
      if (cm?.linkURL && lazy.TwoTonedLock.burnersLocked) {
        let url = cm.linkURL;
        lazy.TwoTonedLock.unlock(win).then(ok => ok && this.open(win, url));
        return;
      }
      if (cm?.linkURL) {
        let userContextId = this._newContext();
        win.openLinkIn(cm.linkURL, "tab", {
          ...cm._openLinkInParameters({ userContextId }),
          inBackground: Services.prefs.getBoolPref("browser.tabs.loadInBackground", true),
        });
      }
    });
    anchor.after(item);

    menu.addEventListener("popupshowing", event => {
      if (event.target != menu) {
        return;
      }
      let cm = win.gContextMenu;
      let inBurner = this.isBurnerContext(cm?.contentData?.userContextId);
      let onLink = !!cm && (cm.onSaveableLink || cm.onPlainTextLink);
      item.hidden = !onLink || inBurner;
      if (!inBurner || !cm) {
        return;
      }
      // Firefox labels this item with the container's name, which burners don't have.
      anchor.removeAttribute("data-l10n-id");
      anchor.setAttribute("label", "Open Link in New Burner Tab");
      // A new window from a burner is a burner too.
      let userContextId = cm.contentData.userContextId;
      cm.openLink = function () {
        this.window.openLinkIn(
          this.linkURL,
          "window",
          this._openLinkInParameters({ userContextId })
        );
      };
    });
  },
};

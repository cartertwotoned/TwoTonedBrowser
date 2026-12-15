/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * A cleaner Firefox: hides the parts of Firefox's own interface TwoToned
 * doesn't use (the hamburger menu, whose useful items live in the TwoToned
 * menu, Mozilla's help and feedback links, promos), sets TwoToned's own new
 * tab page, and asks once about being the default browser.
 *
 * Done with prefs, policies and a stylesheet rather than patches, so new
 * Firefox versions don't break it. Most of the prefs are in settings/twotoned.js.
 */

import { TwoTonedShortcuts } from "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AboutNewTab: "resource:///modules/AboutNewTab.sys.mjs",
  ContextualIdentityService: "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  PlacesBrowserStartup: "moz-src:///browser/components/places/PlacesBrowserStartup.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  ShellService: "moz-src:///browser/components/shell/ShellService.sys.mjs",
  TwoTonedAccounts: "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs",
  TwoTonedBurner: "resource:///modules/twotoned/TwoTonedBurner.sys.mjs",
  TwoTonedDark: "resource:///modules/twotoned/TwoTonedDark.sys.mjs",
  TwoTonedPopOut: "resource:///modules/twotoned/TwoTonedPopOut.sys.mjs",
  TwoTonedSites: "resource:///modules/twotoned/TwoTonedSites.sys.mjs",
  TwoTonedTabSleep: "resource:///modules/twotoned/TwoTonedTabSleep.sys.mjs",
  TwoTonedLock: "resource:///modules/twotoned/TwoTonedLock.sys.mjs",
});

/** What to say after putting tabs to sleep. */
export function sleptMessage(count) {
  return count == 0
    ? "No other tabs could sleep"
    : count == 1
      ? "Put 1 tab to sleep"
      : `Put ${count} tabs to sleep`;
}

export const NEWTAB_URL = "chrome://browser/content/twotoned/newtab.html";
const STYLESHEET = "chrome://browser/content/twotoned/ui.css";

const FIREFOX_BAR_PREF = "browser.toolbars.bookmarks.visibility";
const BAR_MODES = ["newtab", "always", "never"];

export const UI_PREFS = {
  version: "twotoned.ui.version",
  defaultAsked: "twotoned.defaultBrowser.asked",
  welcomed: "twotoned.welcome.shown",
  newTab: "twotoned.newtab.enabled",
  bookmarksBar: "twotoned.bookmarksBar.show",
  extensionsButton: "extensions.unifiedExtensions.button.always_visible",
  mozillaBookmarks: "twotoned.bookmarks.mozillaRemoved",
};

// The links in the "Mozilla Firefox" folder of a new profile's Bookmarks menu
// (browser/base/content/default-bookmarks.html).
const MOZILLA_BOOKMARKS = [
  "https://support.mozilla.org/products/firefox",
  "https://support.mozilla.org/kb/customize-firefox-controls-buttons-and-toolbars?utm_source=firefox-browser&utm_medium=default-bookmarks&utm_campaign=customize",
  "https://www.mozilla.org/contribute/",
  "https://www.mozilla.org/about/",
];

// One-time changes to the toolbar layout. Bump and add a step to change it
// again for people who already have TwoToned.
const UI_VERSION = 2;
const UBLOCK_WIDGET = "ublock0_raymondhill_net-browser-action";

// Firefox's Help menu items that lead to Mozilla's sites or services. Hidden in
// the Mac menu bar and in the TwoToned menu's Help view (which copies it).
const HIDDEN_HELP_ITEMS = [
  "menu_openHelp", // support.mozilla.org
  "help_reportBrokenSite", // sends reports to Mozilla
  "feedbackPage", // Mozilla's ideas site
  "helpSwitchDevice", // Mozilla's "switch device" page
  "menu_HelpPopup_reportPhishingtoolmenu", // reports to Google Safe Browsing
  "menu_HelpPopup_reportPhishingErrortoolmenu",
  "menu_referralsPage",
];

export const TwoTonedUI = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._applyNewTab();
    Services.prefs.addObserver(UI_PREFS.newTab, () => this._applyNewTab());
    this._applyBookmarksBar();
    Services.prefs.addObserver(UI_PREFS.bookmarksBar, () => this._applyBookmarksBar());
    Services.prefs.addObserver(FIREFOX_BAR_PREF, () => this._onFirefoxBarChange());
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._setUpWindow(win);
      }
    }
  },

  observe(subject, topic) {
    if (topic == "browser-delayed-startup-finished") {
      this._setUpWindow(subject);
    }
  },

  get newTabEnabled() {
    return Services.prefs.getBoolPref(UI_PREFS.newTab, true);
  },

  _applyNewTab() {
    if (this.newTabEnabled) {
      lazy.AboutNewTab.newTabURL = NEWTAB_URL;
    } else if (lazy.AboutNewTab.newTabURL == NEWTAB_URL) {
      // Firefox's own new tab page is off (arkenfox), so this is a blank page.
      lazy.AboutNewTab.newTabURL = "about:blank";
    }
  },

  get bookmarksBar() {
    let mode = Services.prefs.getStringPref(UI_PREFS.bookmarksBar, "newtab");
    return BAR_MODES.includes(mode) ? mode : "newtab";
  },

  /**
   * Where the bookmarks toolbar shows (Settings › Tabs), made Firefox's
   * default so it holds: on new tabs, on every page, or never. It stays
   * hidden while it has no bookmarks either way (ui.css).
   */
  _applyBookmarksBar() {
    this._applyingBar = true;
    try {
      let mode = this.bookmarksBar;
      let defaults = Services.prefs.getDefaultBranch("");
      if (defaults.getCharPref(FIREFOX_BAR_PREF, "") != mode) {
        defaults.setCharPref(FIREFOX_BAR_PREF, mode);
      }
      if (Services.prefs.prefHasUserValue(FIREFOX_BAR_PREF)) {
        Services.prefs.clearUserPref(FIREFOX_BAR_PREF);
      }
    } finally {
      this._applyingBar = false;
    }
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        win.updateBookmarkToolbarVisibility?.();
      }
    }
  },

  /** Firefox's own toolbar menu changed it: that becomes the setting. */
  _onFirefoxBarChange() {
    if (this._applyingBar) {
      return;
    }
    let value = Services.prefs.getCharPref(FIREFOX_BAR_PREF, "");
    if (Services.prefs.prefHasUserValue(FIREFOX_BAR_PREF) && BAR_MODES.includes(value) && value != this.bookmarksBar) {
      Services.prefs.setStringPref(UI_PREFS.bookmarksBar, value); // applies it
    } else if (value != this.bookmarksBar || Services.prefs.prefHasUserValue(FIREFOX_BAR_PREF)) {
      this._applyBookmarksBar();
    }
  },

  _setUpWindow(win) {
    win.windowUtils.loadSheetUsingURIString(STYLESHEET, win.windowUtils.AUTHOR_SHEET);
    this._migrate();
    this._removeMozillaBookmarks();
    this._watchToolbarBookmarks(win);
    this._hideHelpItems(win);
    this._welcomeOnce(win);
    this._askDefaultBrowserOnce(win);
    TwoTonedShortcuts.setUpFirefoxKeys(win);
    this._registerShortcuts(win);
  },

  /**
   * Marks the bookmarks toolbar in each window when its folder is empty, so
   * ui.css can hide it. Counted from the bookmarks, kept up to date as they
   * change.
   */
  _watchToolbarBookmarks(win) {
    this._toolbarWindows ??= new Set();
    this._toolbarWindows.add(win);
    win.addEventListener("unload", () => this._toolbarWindows.delete(win), { once: true });
    if (!this._toolbarListener) {
      this._toolbarListener = events => {
        let { toolbarGuid } = lazy.PlacesUtils.bookmarks;
        if (events.some(e => e.parentGuid == toolbarGuid || e.oldParentGuid == toolbarGuid || e.type == "bookmark-removed")) {
          this._markToolbars();
        }
      };
      lazy.PlacesUtils.observers.addListener(
        ["bookmark-added", "bookmark-removed", "bookmark-moved"],
        this._toolbarListener
      );
    }
    this._markToolbars();
  },

  async _markToolbars() {
    let empty = false;
    try {
      let folder = await lazy.PlacesUtils.promiseBookmarksTree(lazy.PlacesUtils.bookmarks.toolbarGuid);
      empty = !folder?.children?.length;
    } catch (e) {
      console.error("TwoToned: couldn't count bookmarks toolbar items", e);
    }
    for (let win of this._toolbarWindows ?? []) {
      win.document.getElementById("PersonalToolbar")?.toggleAttribute("twotoned-no-bookmarks", empty);
    }
  },

  /** A short note under the toolbar saying what a shortcut just did. */
  toast(win, text) {
    let doc = win.document;
    let toast = doc.getElementById("twotoned-toast");
    if (!toast) {
      toast = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
      toast.id = "twotoned-toast";
      toast.setAttribute("role", "status");
      doc.body.append(toast);
    }
    toast.textContent = text;
    toast.removeAttribute("hidden-out");
    win.clearTimeout(toast._timer);
    toast._timer = win.setTimeout(() => toast.setAttribute("hidden-out", "true"), 1800);
  },

  /**
   * TwoToned's shortcuts that have no feature of their own to live in. They
   * start unset (Settings › Shortcuts).
   */
  _registerShortcuts(win) {
    let isPrivate = lazy.PrivateBrowsingUtils.isWindowPrivate(win);
    let say = text => this.toast(win, text);
    // This site's switches, as in the TwoToned menu: only on websites, and not in burner tabs.
    let onSite = (action, { privateToo = false } = {}) => () => {
      let tab = win.gBrowser.selectedTab;
      let site = lazy.TwoTonedSites.siteForURI(tab.linkedBrowser.currentURI);
      if (!site || lazy.TwoTonedBurner.isBurnerTab(tab)) {
        say("Site settings are available when you're on a website.");
        return;
      }
      if (isPrivate && !privateToo) {
        say("That isn't available in private windows.");
        return;
      }
      action(site, tab);
    };
    let reload = tab => win.gBrowser.reloadTab(tab);
    let actions = {
      menu: () => {
        let node = lazy.CustomizableUI.getWidget("twotoned-menu-button")?.forWindow(win)?.node;
        if (node?.checkVisibility()) {
          node.click();
        } else {
          say("Add the TwoToned button to the toolbar to open its menu.");
        }
      },
      settings: () =>
        win.switchToTabHavingURI("about:twotoned", true, {
          triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
        }),
      trust: onSite(site => {
        let on = !lazy.TwoTonedSites.isTrusted(site);
        lazy.TwoTonedSites.setTrusted(site, on);
        say(on ? `${site} is trusted` : `${site} is no longer trusted`);
      }),
      relax: onSite(
        (site, tab) => {
          if (!isPrivate && lazy.TwoTonedSites.isFixed(site)) {
            say(`Protections are already reduced on ${site}`);
            return;
          }
          let on = !lazy.TwoTonedSites.isRelaxed(site, isPrivate);
          lazy.TwoTonedSites.setRelaxed(site, on, isPrivate);
          say(on ? `Fingerprinting protection relaxed on ${site}` : `Full fingerprinting protection on ${site}`);
          reload(tab);
        },
        { privateToo: true }
      ),
      fix: onSite((site, tab) => {
        let on = !lazy.TwoTonedSites.isFixed(site);
        lazy.TwoTonedSites.setFixed(site, on);
        say(on ? `Protections reduced on ${site}` : `Protections back on for ${site}`);
        reload(tab);
      }),
      darkSite: onSite(
        site => {
          if (!lazy.TwoTonedDark.active) {
            say("Websites aren't being made dark right now.");
            return;
          }
          let off = !lazy.TwoTonedDark.isOff(site, isPrivate);
          lazy.TwoTonedDark.setOff(site, off, isPrivate);
          say(off ? `${site} in its own colors` : `${site} made dark`);
        },
        { privateToo: true }
      ),
      newAccount: onSite((site, tab) => {
        lazy.TwoTonedAccounts.switchTab(tab, lazy.TwoTonedAccounts.add(site));
      }),
      nextAccount: onSite((site, tab) => {
        let accounts = lazy.TwoTonedAccounts.list(site);
        if (accounts.length < 2) {
          say(`You have one account on ${site}`);
          return;
        }
        let index = accounts.findIndex(a => a.id == lazy.TwoTonedAccounts.current(tab));
        let next = accounts[(index + 1) % accounts.length];
        lazy.TwoTonedAccounts.switchTab(tab, next.id);
        say(`${site}: ${next.name}`);
      }),
      mode: () => {
        let light = Services.prefs.getStringPref("twotoned.theme.mode", "dark") == "light";
        Services.prefs.setStringPref("twotoned.theme.mode", light ? "dark" : "light");
      },
      darkWebsites: () => {
        let on = !Services.prefs.getBoolPref("twotoned.forceDark.enabled", true);
        Services.prefs.setBoolPref("twotoned.forceDark.enabled", on);
        say(on ? "Websites are made dark" : "Websites in their own colors");
      },
      popOut: () => {
        if (!lazy.TwoTonedPopOut.toggle(win)) {
          say("There's no video on this page to pop out.");
        }
      },
      sleepOthers: async () => say(sleptMessage(await lazy.TwoTonedTabSleep.sleepOtherTabs(win))),
      lockNow: () => {
        if (!lazy.TwoTonedLock.lockNow()) {
          say("App lock is off. Turn it on in TwoToned Settings.");
        }
      },
    };
    for (let [name, command] of Object.entries(actions)) {
      TwoTonedShortcuts.register(win, name, command);
    }
  },

  /** Toolbar changes for profiles made before them (new profiles get them from prefs and policies). */
  _migrate() {
    let version = Services.prefs.getIntPref(UI_PREFS.version, 0);
    if (version >= UI_VERSION) {
      return;
    }
    let CUI = lazy.CustomizableUI;
    if (version < 1) {
      // Sign-in lives in TwoToned Settings; tabs are already in the sidebar and the search box.
      for (let id of ["fxa-toolbar-menu-button", "alltabs-button"]) {
        if (CUI.getPlacementOfWidget(id)?.area == CUI.AREA_NAVBAR) {
          CUI.removeWidgetFromArea(id);
        }
      }
      // uBlock works without its button; it stays one click away in Extensions.
      if (CUI.getPlacementOfWidget(UBLOCK_WIDGET)?.area == CUI.AREA_NAVBAR) {
        try {
          CUI.addWidgetToArea(UBLOCK_WIDGET, CUI.AREA_ADDONS);
        } catch (e) {
          console.error("TwoToned: couldn't unpin uBlock", e);
        }
      }
    }
    if (version < 2) {
      this._removeDefaultContainers();
    }
    Services.prefs.setIntPref(UI_PREFS.version, UI_VERSION);
  },

  /**
   * Removes Firefox's four sample containers (Personal, Work, Banking,
   * Shopping), unless renamed or used by an open tab. Containers stay
   * enabled: burner tabs and site accounts are built on them.
   */
  _removeDefaultContainers() {
    // Firefox stores these without a name (the label comes from its
    // translations), so they're told apart by their icon and color.
    const DEFAULTS = ["fingerprint/blue", "briefcase/orange", "dollar/green", "cart/pink"];
    try {
      let CIS = lazy.ContextualIdentityService;
      let inUse = new Set();
      for (let win of Services.wm.getEnumerator("navigator:browser")) {
        for (let tab of win.gBrowser?.tabs ?? []) {
          inUse.add(tab.userContextId);
        }
      }
      for (let identity of CIS.getPublicIdentities()) {
        let sample = !identity.name && DEFAULTS.includes(identity.icon + "/" + identity.color);
        if (sample && !inUse.has(identity.userContextId)) {
          CIS.remove(identity.userContextId);
        }
      }
    } catch (e) {
      console.error("TwoToned: couldn't remove the sample containers", e);
    }
  },

  /**
   * Takes out the "Mozilla Firefox" folder Firefox puts in the Bookmarks menu
   * of a new profile, once per profile. Only its four links to Mozilla are
   * removed, and the folder only if nothing of the user's is left in it.
   */
  async _removeMozillaBookmarks() {
    if (Services.prefs.getBoolPref(UI_PREFS.mozillaBookmarks, false) || this._removingBookmarks) {
      return;
    }
    this._removingBookmarks = true;
    try {
      // A new profile gets them after the first window opens, so wait for that.
      if (!lazy.PlacesBrowserStartup._placesBrowserInitComplete) {
        await new Promise(resolve => {
          let done = () => {
            Services.obs.removeObserver(done, "places-browser-init-complete");
            resolve();
          };
          Services.obs.addObserver(done, "places-browser-init-complete");
        });
      }
      let { bookmarks } = lazy.PlacesUtils;
      let menu = await lazy.PlacesUtils.promiseBookmarksTree(bookmarks.menuGuid);
      for (let folder of menu.children ?? []) {
        if (folder.type != lazy.PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER) {
          continue;
        }
        let children = folder.children ?? [];
        let mozilla = children.filter(child => MOZILLA_BOOKMARKS.includes(child.uri));
        if (!mozilla.length) {
          continue;
        }
        if (mozilla.length == children.length) {
          await bookmarks.remove(folder.guid);
        } else {
          for (let child of mozilla) {
            await bookmarks.remove(child.guid);
          }
        }
      }
      Services.prefs.setBoolPref(UI_PREFS.mozillaBookmarks, true);
    } catch (e) {
      console.error("TwoToned: couldn't remove Firefox's default bookmarks", e);
    } finally {
      this._removingBookmarks = false;
    }
  },

  _hideHelpItems(win) {
    let doc = win.document;
    let popup = doc.getElementById("menu_HelpPopup");
    if (!popup) {
      return;
    }
    let hide = () => {
      for (let id of HIDDEN_HELP_ITEMS) {
        let item = doc.getElementById(id);
        if (item && !item.hidden) {
          item.hidden = true;
        }
      }
    };
    hide();
    // Firefox shows the "deceptive site" items again while it builds the menu,
    // and the Help view copies the menu straight after. Hide them right there.
    let safeBrowsing = win.gSafeBrowsing;
    if (safeBrowsing?.setReportPhishingMenu) {
      let original = safeBrowsing.setReportPhishingMenu;
      safeBrowsing.setReportPhishingMenu = function (...args) {
        let result = original.apply(this, args);
        hide();
        return result;
      };
    }
    // And for anything else that shows one again later.
    new win.MutationObserver(hide).observe(popup, {
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
  },

  /**
   * Once, in the first window of a new profile: the welcome tour
   * (about:twotoned-welcome). People who had TwoToned before it existed
   * aren't shown it.
   */
  _welcomeOnce(win) {
    if (Services.prefs.getBoolPref(UI_PREFS.welcomed, false)) {
      return;
    }
    Services.prefs.setBoolPref(UI_PREFS.welcomed, true);
    if (Services.prefs.getBoolPref(UI_PREFS.defaultAsked, false) || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      return;
    }
    win.delayedStartupPromise.then(() => {
      if (win.closed) {
        return;
      }
      let tab = win.gBrowser.addTrustedTab("about:twotoned-welcome");
      win.gBrowser.selectedTab = tab;
    });
  },

  /** Once, in the first window after installing: offer to be the default browser. */
  _askDefaultBrowserOnce(win) {
    if (Services.prefs.getBoolPref(UI_PREFS.defaultAsked, false)) {
      return;
    }
    Services.prefs.setBoolPref(UI_PREFS.defaultAsked, true);
    let isDefault = true;
    try {
      isDefault = lazy.ShellService.isDefaultBrowser(false, false);
    } catch (e) {
      return;
    }
    if (isDefault || !Services.policies.isAllowed("setDefaultBrowser")) {
      return;
    }
    let box = win.gNotificationBox;
    let notification = box.appendNotification(
      "twotoned-default-browser",
      {
        label: "Make TwoToned your default browser? Links from other apps will open here.",
        priority: box.PRIORITY_INFO_LOW,
      },
      [
        { label: "Make default", callback: () => lazy.ShellService.setAsDefault() },
        { label: "Not now", callback: () => {} },
      ]
    );
    Promise.resolve(notification).catch(console.error);
  },
};

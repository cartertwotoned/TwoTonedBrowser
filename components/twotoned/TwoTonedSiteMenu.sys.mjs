/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The TwoToned menu: a panel from the TwoToned toolbar button with the current
 * site's switches, TwoToned's own items, and the useful items from Firefox's
 * hamburger menu (which TwoTonedUI hides). Order and visibility come from
 * Settings › TwoToned menu.
 */

import { TwoTonedAccounts } from "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs";
import { TwoTonedBurner } from "resource:///modules/twotoned/TwoTonedBurner.sys.mjs";
import { TwoTonedMaxSafety } from "resource:///modules/twotoned/TwoTonedMaxSafety.sys.mjs";
import { TwoTonedDark } from "resource:///modules/twotoned/TwoTonedDark.sys.mjs";
import { TwoTonedNotes, NOTES_KEY_ID } from "resource:///modules/twotoned/TwoTonedNotes.sys.mjs";
import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  LoginHelper: "resource://gre/modules/LoginHelper.sys.mjs",
  PanelMultiView: "moz-src:///browser/components/customizableui/PanelMultiView.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  TwoTonedClaude: "resource:///modules/twotoned/TwoTonedClaude.sys.mjs",
  TwoTonedLists: "resource:///modules/twotoned/TwoTonedLists.sys.mjs",
  TwoTonedPopOut: "resource:///modules/twotoned/TwoTonedPopOut.sys.mjs",
  TwoTonedTabSleep: "resource:///modules/twotoned/TwoTonedTabSleep.sys.mjs",
  TwoTonedUI: "resource:///modules/twotoned/TwoTonedUI.sys.mjs",
  sleptMessage: "resource:///modules/twotoned/TwoTonedUI.sys.mjs",
});

export const MENU_BUTTON_ID = "twotoned-menu-button";
const VIEW_ID = "twotoned-site-panel";
const SETTINGS_URL = "about:twotoned";
const HTML_NS = "http://www.w3.org/1999/xhtml";

export const MENU_PREFS = {
  order: "twotoned.menu.order", // comma-separated ids; ones missing go in their default place
  hidden: "twotoned.menu.hidden", // comma-separated ids
};

/**
 * Everything in the TwoToned menu, in its default order. Firefox's hamburger
 * menu is hidden (TwoTonedUI), so its useful items are here too. A separator
 * goes wherever the group changes. Settings › TwoToned menu reorders and hides them.
 */
export const MENU_ITEMS = [
  { id: "site", group: "twotoned", label: "This site's settings" },
  { id: "notes", group: "twotoned", label: "Site notes" },
  { id: "lists", group: "twotoned", label: "Lists" },
  { id: "burner", group: "twotoned", label: "New burner tab" },
  { id: "claude", group: "twotoned", label: "Claude" },
  { id: "settings", group: "twotoned", label: "TwoToned settings" },
  { id: "newTab", group: "window", label: "New tab", key: "key_newNavigatorTab", command: "cmd_newNavigatorTab" },
  { id: "newWindow", group: "window", label: "New window", key: "key_newNavigator", command: "cmd_newNavigator" },
  { id: "newPrivate", group: "window", label: "New private window", key: "key_privatebrowsing", command: "Tools:PrivateBrowsing" },
  { id: "sleepOthers", group: "window", label: "Put other tabs to sleep" },
  { id: "history", group: "library", label: "History", nav: true },
  { id: "bookmarks", group: "library", label: "Bookmarks", nav: true },
  { id: "downloads", group: "library", label: "Downloads", key: "key_openDownloads", command: "Tools:Downloads" },
  { id: "passwords", group: "library", label: "Passwords" },
  { id: "extensions", group: "library", label: "Extensions", command: "cmd_openUnifiedExtensionsPanel" },
  { id: "addons", group: "library", label: "Add-ons and themes", key: "key_openAddons", command: "Tools:Addons" },
  { id: "print", group: "page", label: "Print…", key: "printKb", command: "cmd_print" },
  { id: "save", group: "page", label: "Save page as…", key: "key_savePage", command: "Browser:SavePage" },
  { id: "find", group: "page", label: "Find in page…", key: "key_find", command: "cmd_find" },
  { id: "translate", group: "page", label: "Translate page…", command: "cmd_translate" },
  { id: "popOut", group: "page", label: "Pop out video" },
  { id: "zoom", group: "page", label: "Zoom" },
  { id: "firefoxSettings", group: "app", label: "Firefox settings" },
  { id: "moreTools", group: "app", label: "More tools", nav: true },
  { id: "help", group: "app", label: "Help", nav: true },
];

/** The menu's items in the user's order, with a hidden flag. */
export function menuItems() {
  let saved = Services.prefs.getStringPref(MENU_PREFS.order, "").split(",").filter(Boolean);
  let hidden = new Set(Services.prefs.getStringPref(MENU_PREFS.hidden, "").split(",").filter(Boolean));
  let byId = new Map(MENU_ITEMS.map(item => [item.id, item]));
  let order = saved.filter(id => byId.has(id));
  // Items added in later versions (or missing from the saved order) go after
  // the item before them in the default order.
  MENU_ITEMS.forEach((item, index) => {
    if (!order.includes(item.id)) {
      let before = MENU_ITEMS.slice(0, index).reverse().find(prev => order.includes(prev.id));
      order.splice(before ? order.indexOf(before.id) + 1 : 0, 0, item.id);
    }
  });
  return order.map(id => ({ ...byId.get(id), hidden: hidden.has(id) }));
}

function openSettings(win, hash = "") {
  win.switchToTabHavingURI(SETTINGS_URL + hash, true, {
    ignoreFragment: "whenComparingAndReplace",
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  });
}

export const TwoTonedSiteMenu = {
  createWidget() {
    lazy.CustomizableUI.createWidget({
      id: MENU_BUTTON_ID,
      type: "view",
      viewId: VIEW_ID,
      label: "TwoToned",
      tooltiptext: "TwoToned menu",
      defaultArea: lazy.CustomizableUI.AREA_NAVBAR,
      removable: true,
      onBeforeCreated: doc => this._ensureView(doc),
      onViewShowing: event => this._render(event.target),
    });
  },

  /** Adds an empty panelview to the window's view cache; it's filled each time it opens. */
  _ensureView(doc) {
    let cache = doc.getElementById("appMenu-viewCache");
    if (!cache || doc.getElementById(VIEW_ID) || cache.content.getElementById?.(VIEW_ID)) {
      return;
    }
    let view = doc.createXULElement("panelview");
    view.id = VIEW_ID;
    view.className = "PanelUI-subView";
    let body = doc.createXULElement("vbox");
    body.className = "panel-subview-body";
    view.append(body);
    cache.content.append(view);
  },

  /** The "Add this page to a list" subview, filled when it opens. */
  _ensureListsView(doc) {
    let id = "twotoned-lists-add-view";
    let view = doc.getElementById(id);
    if (!view) {
      view = doc.createXULElement("panelview");
      view.id = id;
      view.className = "PanelUI-subView";
      view.setAttribute("title", "Add to a list");
      let body = doc.createXULElement("vbox");
      body.className = "panel-subview-body";
      view.append(body);
      doc.getElementById(VIEW_ID).closest("panelmultiview").append(view);
    }
    return view;
  },

  _render(view) {
    let doc = view.ownerDocument;
    let win = doc.defaultView;
    let body = view.querySelector(".panel-subview-body");
    body.replaceChildren();
    body.style.padding = "8px 12px";
    body.style.minWidth = "320px";
    body.style.gap = "10px";

    let lastGroup = null;
    for (let item of menuItems()) {
      if (item.hidden) {
        continue;
      }
      let nodes = this._renderItem(body, item);
      if (!nodes.length) {
        continue;
      }
      if (lastGroup && item.group != lastGroup) {
        body.append(doc.createXULElement("toolbarseparator"));
      }
      body.append(...nodes);
      lastGroup = item.group;
    }
    if (!body.childElementCount) {
      // Everything hidden: still give a way back to the setting.
      body.append(...this._renderItem(body, MENU_ITEMS.find(i => i.id == "settings")));
    }
  },

  /** The nodes for one menu item (none when it doesn't apply here). */
  _renderItem(body, item) {
    let doc = body.ownerDocument;
    let win = doc.defaultView;
    let browser = win.gBrowser.selectedBrowser;
    let isPrivate = lazy.PrivateBrowsingUtils.isWindowPrivate(win);
    let close = () => lazy.PanelMultiView.hidePopup(body.closest("panel"));
    let button = (label, onCommand, { key, command, nav } = {}) => {
      let el = doc.createXULElement("toolbarbutton");
      el.className = "subviewbutton";
      el.id = `twotoned-menu-${item.id}`;
      el.setAttribute("label", label);
      if (key && doc.getElementById(key)) {
        el.setAttribute("key", key);
      }
      if (nav) {
        el.classList.add("subviewbutton-nav");
        el.setAttribute("closemenu", "none");
      }
      if (command) {
        el.setAttribute("command", command);
      } else {
        el.addEventListener("command", () => onCommand(el));
      }
      return el;
    };

    switch (item.id) {
      case "site":
        return this._renderSiteBlock(doc, browser, isPrivate);
      case "notes": {
        let notesSite = TwoTonedNotes.siteFor(browser.currentURI);
        let label = TwoTonedNotes.isOpen(win)
          ? "Hide notes"
          : notesSite && TwoTonedNotes.has(notesSite)
            ? `Notes for ${notesSite} (has a note)`
            : notesSite
              ? `Notes for ${notesSite}`
              : "Notes";
        let el = button(label, () => {
          close();
          TwoTonedNotes.toggle(win);
        });
        el.setAttribute("key", NOTES_KEY_ID);
        return [el];
      }
      case "lists": {
        let items = [
          button("Lists", () => {
            close();
            lazy.TwoTonedLists.openPage(win);
          }),
        ];
        let url = browser.currentURI.spec;
        if (!isPrivate && /^https?:/.test(url)) {
          let add = button(
            "Add this page to a list",
            el => {
              let listsView = this._ensureListsView(doc);
              let target = () => ({ url, title: win.gBrowser.selectedTab.label });
              lazy.TwoTonedLists.fillAddMenu(listsView.querySelector(".panel-subview-body"), target, {
                button: true,
                onDone: close,
              }).then(() => win.PanelUI.showSubView(listsView.id, el));
            },
            { nav: true }
          );
          add.id = "twotoned-menu-lists-add";
          items.push(add);
        }
        return items;
      }
      case "burner": {
        if (isPrivate) {
          return [];
        }
        let el = button(item.label, () => {
          close();
          TwoTonedBurner.open(win);
        });
        el.setAttribute("key", "twotoned-key-burner");
        return [el];
      }
      case "claude": {
        let claude = lazy.TwoTonedClaude;
        if (isPrivate) {
          return [];
        }
        if (!claude.isOn) {
          return [
            button("Turn on Claude for this session", async () => {
              close();
              if (!(await claude.turnOn())) {
                openSettings(win, "#claude");
              }
            }),
          ];
        }
        let tab = win.gBrowser.selectedTab;
        if (claude.isShared(tab)) {
          return [button("Stop sharing this tab with Claude", () => (close(), claude.unshare(tab)))];
        }
        let problem = claude.canShare(tab) ? claude.shareProblem(tab) : "";
        let el = button(problem || "Share this tab with Claude", () => (close(), claude.share(tab)));
        el.disabled = !claude.canShare(tab) || !!problem;
        return [el];
      }
      case "settings":
        return [
          button(item.label, () => {
            close();
            openSettings(win);
          }),
        ];
      case "history":
        return [button(item.label, el => win.PanelUI.showSubView("PanelUI-history", el), item)];
      case "bookmarks":
        return [button(item.label, el => win.BookmarkingUI.showSubView(el), item)];
      case "moreTools":
        return [button(item.label, el => win.PanelUI.showSubView("appmenu-moreTools", el), item)];
      case "help":
        return [button(item.label, el => win.PanelUI.showSubView("PanelUI-helpView", el), item)];
      case "passwords":
        return [
          button(item.label, () => {
            close();
            lazy.LoginHelper.openPasswordManager(win, { entryPoint: "Mainmenu" });
          }),
        ];
      case "firefoxSettings":
        return [
          button(item.label, () => {
            close();
            win.openPreferences();
          }),
        ];
      case "translate": {
        let command = doc.getElementById("cmd_translate");
        if (!command || command.hasAttribute("disabled") || command.hidden) {
          return [];
        }
        return [button(item.label, null, item)];
      }
      case "popOut": {
        // Only when the page has a video, or one is popped out.
        let out = lazy.TwoTonedPopOut.isPoppedOut(win);
        if (!out && !lazy.TwoTonedPopOut.hasVideo(win)) {
          return [];
        }
        let el = button(out ? "Pop video back in" : item.label, () => {
          close();
          lazy.TwoTonedPopOut.toggle(win);
        });
        el.setAttribute("key", "twotoned-key-popOut");
        return [el];
      }
      case "sleepOthers": {
        let el = button(item.label, async () => {
          close();
          let count = await lazy.TwoTonedTabSleep.sleepOtherTabs(win);
          lazy.TwoTonedUI.toast(win, lazy.sleptMessage(count));
        });
        el.setAttribute("key", "twotoned-key-sleepOthers");
        return [el];
      }
      case "zoom":
        return [this._zoomRow(doc, close)];
      default:
        return [button(item.label, null, item)];
    }
  },

  /** Zoom out, the zoom level (resets it), zoom in, full screen. */
  _zoomRow(doc, close) {
    let win = doc.defaultView;
    let row = doc.createXULElement("toolbaritem");
    row.id = "twotoned-zoom-row";
    row.className = "subviewbutton toolbaritem-combined-buttons";
    row.setAttribute("closemenu", "none");
    let label = doc.createXULElement("label");
    label.className = "toolbarbutton-text";
    label.setAttribute("value", "Zoom");
    row.append(label);
    let reset;
    let update = () => {
      reset.setAttribute("label", `${Math.round(win.ZoomManager.zoom * 100)}%`);
    };
    let make = (id, command, tooltip, iconic = true) => {
      let el = doc.createXULElement("toolbarbutton");
      el.id = id;
      el.className = iconic ? "subviewbutton subviewbutton-iconic" : "subviewbutton";
      el.setAttribute("closemenu", "none");
      el.setAttribute("tooltiptext", tooltip);
      el.addEventListener("command", () => {
        command();
        win.setTimeout(update, 50);
      });
      row.append(el);
      return el;
    };
    make("twotoned-zoom-reduce", () => win.FullZoom.reduce(), "Zoom out");
    reset = make("twotoned-zoom-reset", () => win.FullZoom.reset(), "Reset zoom", false);
    make("twotoned-zoom-enlarge", () => win.FullZoom.enlarge(), "Zoom in");
    make(
      "twotoned-fullscreen",
      () => {
        close();
        win.setTimeout(() => win.BrowserCommands.fullScreen(), 0);
      },
      "Full screen"
    );
    update();
    return row;
  },

  /** The site's name, a note about it, and its switches. */
  _renderSiteBlock(doc, browser, isPrivate) {
    let win = doc.defaultView;
    let site = TwoTonedSites.siteForURI(browser.currentURI);
    let body = doc.createXULElement("vbox");
    body.style.gap = "10px";

    let heading = doc.createElementNS(HTML_NS, "h2");
    heading.style.cssText = "margin: 4px 0 0; font-size: 1.1em; font-weight: 650;";
    let note = doc.createElementNS(HTML_NS, "p");
    note.style.cssText = "margin: 0 0 4px; opacity: 0.75; font-size: 0.9em;";
    body.append(heading, note);

    let tab = win.gBrowser.selectedTab;
    if (TwoTonedBurner.isBurnerTab(tab)) {
      heading.textContent = site ?? "Burner tab";
      note.textContent =
        "This is a burner tab. Links you open from it are burners too. Nothing is kept: its cookies and data are deleted when its last tab closes, and it isn't saved in your history.";
      if (site && !isPrivate) {
        this._renderBurnerTrust(body, browser, site);
      }
    } else if (!site) {
      heading.textContent = "TwoToned";
      note.textContent = "Site settings are available when you're on a website.";
    } else {
      heading.textContent = site;
      this._renderSite(body, browser, site, isPrivate, note);
    }
    let privateOrBurner = isPrivate || TwoTonedBurner.isBurnerTab(tab);
    let trusted = site ? TwoTonedSites.isTrusted(site) : null;
    if (TwoTonedMaxSafety.appliesTo({ privateOrBurner, trusted })) {
      let safety = doc.createElementNS(HTML_NS, "p");
      safety.id = "twotoned-menu-max-safety";
      safety.style.cssText = "margin: 0; opacity: 0.75; font-size: 0.9em;";
      safety.textContent = "Maximum safety is on: pages may be slower, and some won't work. ";
      let change = doc.createElementNS(HTML_NS, "a");
      change.textContent = "Change";
      change.href = "#";
      change.addEventListener("click", event => {
        event.preventDefault();
        win.openTrustedLinkIn("about:twotoned#safety", "tab");
        lazy.PanelMultiView.hidePopup(body.closest("panel"));
      });
      safety.append(change);
      body.append(safety);
    }
    return [body];
  },

  /**
   * In a burner: "Trust this site" moves the page out of the burner into a
   * normal tab, signed out, where its logins are kept from now on.
   */
  _renderBurnerTrust(body, browser, site) {
    let doc = body.ownerDocument;
    let win = doc.defaultView;
    let row = doc.createElementNS(HTML_NS, "div");
    row.style.cssText = "display: flex; flex-direction: column; gap: 4px;";
    let button = doc.createElementNS(HTML_NS, "button");
    button.id = "twotoned-menu-burner-trust";
    button.textContent = "Trust this site and open it normally";
    let hint = doc.createElementNS(HTML_NS, "p");
    hint.style.cssText = "margin: 0; opacity: 0.75; font-size: 0.9em;";
    hint.textContent =
      "Opens this page in a normal tab, where you'll need to sign in again. From then on the site keeps its logins and doesn't open in burner tabs.";
    button.addEventListener("click", () => {
      TwoTonedSites.setTrusted(site, true);
      let tab = win.gBrowser.getTabForBrowser(browser);
      let url = browser.currentURI.spec;
      let normal = win.gBrowser.addTab(url, {
        userContextId: 0,
        index: tab ? tab._tPos + 1 : undefined,
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
      win.gBrowser.selectedTab = normal;
      if (tab) {
        win.gBrowser.removeTab(tab);
      }
      let panel = body.closest("panel");
      if (panel) {
        lazy.PanelMultiView.hidePopup(panel);
      }
    });
    row.append(button, hint);
    body.append(row);
  },

  _renderSite(body, browser, site, isPrivate, note) {
    let doc = body.ownerDocument;
    let win = doc.defaultView;
    let reload = () => win.gBrowser.reloadTab(win.gBrowser.getTabForBrowser(browser));
    let toggle = (label, description, pressed, onChange) => {
      let el = doc.createElementNS(HTML_NS, "moz-toggle");
      el.setAttribute("label", label);
      el.setAttribute("description", description);
      el.pressed = pressed;
      el.addEventListener("toggle", () => onChange(el.pressed));
      body.append(el);
      return el;
    };

    if (isPrivate) {
      note.textContent =
        "Private windows use TwoToned's strongest protection, and nothing here is kept after you close TwoToned.";
      toggle(
        "Relax fingerprinting protection",
        "For this site in private windows, until TwoToned closes. Reloads the page.",
        TwoTonedSites.isRelaxed(site, true),
        on => {
          TwoTonedSites.setRelaxed(site, on, true);
          reload();
        }
      );
      this._darkToggle(toggle, site, true);
      return;
    }

    let fixed = TwoTonedSites.isFixed(site);
    note.textContent = fixed
      ? "Protections are reduced on this site."
      : "Tracking protection, fingerprinting protection and link cleaning are on.";

    this._renderAccounts(body, win.gBrowser.getTabForBrowser(browser), site);
    toggle(
      "Trusted site",
      "Keeps this site's logins, cookies and camera, mic and location permissions.",
      TwoTonedSites.isTrusted(site),
      on => TwoTonedSites.setTrusted(site, on)
    );
    let relax = toggle(
      "Relax fingerprinting protection",
      "Try this if the site looks or works wrong. Reloads the page.",
      fixed || TwoTonedSites.isRelaxed(site),
      on => {
        TwoTonedSites.setRelaxed(site, on);
        reload();
      }
    );
    relax.disabled = fixed;
    toggle(
      "Fix this page",
      "Still broken? Turns off tracking protection, fingerprinting protection and link cleaning for this site. Reloads the page.",
      fixed,
      on => {
        TwoTonedSites.setFixed(site, on);
        lazy.PanelMultiView.hidePopup(body.closest("panel"));
        reload();
      }
    );
    this._darkToggle(toggle, site, false);
    if (lazy.TwoTonedTabSleep.after > 0) {
      toggle(
        "Keep awake",
        "This site's tabs never go to sleep, for things like music or chat.",
        lazy.TwoTonedTabSleep.isAwake(site),
        on => lazy.TwoTonedTabSleep.setAwake(site, on)
      );
    }
  },

  /** Which account this tab uses for the site, with a way to switch or add one. */
  _renderAccounts(body, tab, site) {
    let doc = body.ownerDocument;
    let accounts = TwoTonedAccounts.list(site);
    let current = TwoTonedAccounts.current(tab);
    let label = doc.createElementNS(HTML_NS, "p");
    label.style.cssText = "margin: 4px 0 0; font-weight: 600;";
    label.textContent = "Account for this tab";
    body.append(label);
    let close = () => lazy.PanelMultiView.hidePopup(body.closest("panel"));
    if (accounts.length > 1) {
      for (let account of accounts) {
        let item = doc.createXULElement("toolbarbutton");
        item.className = "subviewbutton";
        item.setAttribute("type", "checkbox");
        item.setAttribute("label", account.name);
        if (account.id == current) {
          item.setAttribute("checked", "true");
        }
        item.setAttribute("tooltiptext", "Right-click to rename");
        item.addEventListener("command", () => {
          close();
          TwoTonedAccounts.switchTab(tab, account.id);
        });
        item.addEventListener("contextmenu", event => {
          event.preventDefault();
          close();
          this._renameAccount(doc.defaultView, site, account);
        });
        body.append(item);
      }
    }
    let add = doc.createXULElement("toolbarbutton");
    add.className = "subviewbutton";
    add.setAttribute(
      "label",
      accounts.length > 1 ? "Add another account" : "Use another account on this site"
    );
    add.addEventListener("command", () => {
      close();
      TwoTonedAccounts.switchTab(tab, TwoTonedAccounts.add(site));
    });
    body.append(add);
    let hint = doc.createElementNS(HTML_NS, "p");
    hint.style.cssText = "margin: 0 0 6px; opacity: 0.75; font-size: 0.9em;";
    hint.textContent =
      accounts.length > 1
        ? "Switching changes only this tab. New tabs use the account you used last. Right-click an account to rename it." +
          (TwoTonedSites.isTrusted(site) ? "" : " Trust this site to stay logged in after TwoToned closes.")
        : "Opens this page in a separate, signed-out jar, so you can log in as someone else.";
    body.append(hint, doc.createXULElement("toolbarseparator"));
  },

  /** Asks for a new name for one of the site's accounts. */
  _renameAccount(win, site, account) {
    let value = { value: account.name };
    let ok = Services.prompt.prompt(
      win,
      "Rename account",
      `Name for this account on ${site}:`,
      value,
      null,
      {}
    );
    if (ok && (value.value.trim() || account.id == 0)) {
      TwoTonedAccounts.rename(site, account.id, value.value);
    }
  },

  /** "Dark website": only while TwoToned is in dark mode with websites made dark. */
  _darkToggle(toggle, site, isPrivate) {
    if (!TwoTonedDark.active) {
      return;
    }
    toggle(
      "Dark website",
      isPrivate
        ? "Turn off to see this site in its own colors in private windows, until TwoToned closes."
        : "Turn off to see this site in its own colors.",
      !TwoTonedDark.isOff(site, isPrivate),
      on => TwoTonedDark.setOff(site, !on, isPrivate)
    );
  },
};

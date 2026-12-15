/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Lists: named lists of sites, like a wishlist, kept without having them open.
 *
 * Each list opens as a tab group and stays linked to it: tabs you add to the
 * group, close or move to another page are saved to the list. "Put away"
 * saves and closes the group; the list stays. Any tab group can be saved as
 * a new list from its menu, and any page or link added to a list from the
 * TwoToned menu or the right-click menu.
 *
 * Storage, so lists sync: each list is a bookmarks folder inside a hidden
 * "TwoToned Lists" folder (fixed GUID, in Firefox's mobile bookmarks root,
 * which desktop Firefox only shows when it holds phone bookmarks). Firefox
 * Sync carries bookmarks at any size. TwoToned keeps the folder out of
 * Bookmarks views and stops the star lighting up for pages in a list; the
 * address bar still suggests them, like bookmarks. Notes and colors are in
 * twotoned.lists.meta (synced), keyed by bookmark GUID, which Sync keeps.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const LISTS_ROOT_GUID = "twotonedlist";
export const LISTS_TOPIC = "twotoned-lists-changed";
export const LISTS_URL = "about:twotoned-lists";
export const LISTS_SIDEBAR_URL = "chrome://browser/content/twotoned/lists.html?sidebar";
export const NOTE_MAX = 500;
export const COLORS = ["blue", "purple", "cyan", "green", "yellow", "orange", "pink", "red", "gray"];

const META_PREF = "twotoned.lists.meta"; // JSON {guid: {note?, color?}}
const MOBILE_PREF = "browser.bookmarks.showMobileBookmarks";
const LIST_KEY = "twotoned-list"; // per tab (SessionStore): the list its group belongs to
const ITEM_KEY = "twotoned-list-item"; // per tab: the bookmark it shows
const SAVE_DELAY_MS = 800;
const SIDEBAR_COMMAND = "twotoned-lists-sidebar";
const SIDEBAR_NAME = "twotoned-lists";

function isWeb(url) {
  return /^https?:\/\//i.test(url ?? "");
}

function cleanNote(text) {
  return String(text ?? "").trim().slice(0, NOTE_MAX);
}

function cleanName(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "New list";
}

/** A tab's address, including tabs that haven't loaded since a restart. */
function tabURL(tab) {
  let spec = tab.linkedBrowser?.currentURI?.spec;
  if (spec && spec != "about:blank") {
    return spec;
  }
  try {
    let state = JSON.parse(lazy.SessionStore.getTabState(tab));
    return state.entries?.[(state.index ?? state.entries.length) - 1]?.url ?? spec;
  } catch {
    return spec;
  }
}

export const TwoTonedLists = {
  _initialized: false,
  /** Every bookmark GUID inside the lists (items and list folders), for the star. */
  _guids: new Set(),
  _saveTimers: new Map(),
  _ready: null,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._onPlaces = this._onPlaces.bind(this);
    lazy.PlacesUtils.observers.addListener(
      ["bookmark-added", "bookmark-removed", "bookmark-moved", "bookmark-title-changed", "bookmark-url-changed"],
      this._onPlaces
    );
    Services.prefs.addObserver(MOBILE_PREF, () => this._updateMobileVisible());
    Services.prefs.addObserver(META_PREF, () => this._notify());
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._initWindow(win);
        this._whenReady();
      }
    }
  },

  observe(subject, topic) {
    if (topic == "browser-delayed-startup-finished") {
      this._initWindow(subject);
      this._whenReady();
    }
  },

  /**
   * Creates the hidden folder once bookmarks are available (after the first
   * window, not at TwoToned's early start), and tries again if that failed.
   */
  _whenReady() {
    if (!this._ready) {
      this._ready = this._ensureRoot()
        .then(() => this._refreshGuids())
        .then(() => this._updateMobileVisible())
        .catch(e => {
          console.error("TwoToned: could not set up Lists", e);
          this._ready = null;
          throw e;
        });
    }
    return this._ready;
  },

  _notify() {
    Services.obs.notifyObservers(null, LISTS_TOPIC);
  },

  // ---- Storage ----

  /**
   * The hidden folder, created if it's missing: on a new profile Firefox
   * imports its default bookmarks after startup, which replaces everything.
   */
  async _ensureRoot() {
    let { bookmarks } = lazy.PlacesUtils;
    if (await bookmarks.fetch(LISTS_ROOT_GUID)) {
      return;
    }
    await bookmarks.insert({
      guid: LISTS_ROOT_GUID,
      parentGuid: bookmarks.mobileGuid,
      type: bookmarks.TYPE_FOLDER,
      title: "TwoToned Lists",
    });
  },

  async _tree() {
    await this._whenReady();
    await this._ensureRoot();
    let tree = await lazy.PlacesUtils.promiseBookmarksTree(LISTS_ROOT_GUID);
    return tree?.children ?? [];
  },

  async _refreshGuids() {
    let guids = new Set();
    for (let list of await lazy.PlacesUtils.promiseBookmarksTree(LISTS_ROOT_GUID).then(t => t?.children ?? [])) {
      guids.add(list.guid);
      for (let item of list.children ?? []) {
        guids.add(item.guid);
      }
    }
    this._guids = guids;
  },

  _onPlaces(events) {
    let ours = events.some(
      e => e.parentGuid == LISTS_ROOT_GUID || e.guid == LISTS_ROOT_GUID || this._guids.has(e.parentGuid) ||
        this._guids.has(e.guid) || e.oldParentGuid == LISTS_ROOT_GUID || this._guids.has(e.oldParentGuid)
    );
    let mobile = events.some(e => e.parentGuid == lazy.PlacesUtils.bookmarks.mobileGuid);
    if (!ours && !mobile) {
      return;
    }
    this._refreshGuids()
      .then(() => {
        for (let win of Services.wm.getEnumerator("navigator:browser")) {
          win.BookmarkingUI?.updateStarState?.();
        }
        this._notify();
      })
      .catch(console.error);
    if (mobile) {
      this._updateMobileVisible();
    }
  },

  /** Desktop shows "Mobile bookmarks" only if it holds something besides the lists. */
  async _updateMobileVisible() {
    let tree = await lazy.PlacesUtils.promiseBookmarksTree(lazy.PlacesUtils.bookmarks.mobileGuid).catch(() => null);
    let show = (tree?.children ?? []).some(child => child.guid != LISTS_ROOT_GUID);
    if (Services.prefs.getBoolPref(MOBILE_PREF, false) != show) {
      Services.prefs.setBoolPref(MOBILE_PREF, show);
    }
  },

  isListItem(guid) {
    return this._guids.has(guid);
  },

  _meta() {
    try {
      let meta = JSON.parse(Services.prefs.getStringPref(META_PREF, "") || "{}");
      return meta && typeof meta == "object" && !Array.isArray(meta) ? meta : {};
    } catch {
      return {};
    }
  },

  _setMeta(guid, changes) {
    let meta = this._meta();
    let entry = { ...(meta[guid] ?? {}), ...changes };
    for (let [key, value] of Object.entries(entry)) {
      if (!value) {
        delete entry[key];
      }
    }
    if (Object.keys(entry).length) {
      meta[guid] = entry;
    } else {
      delete meta[guid];
    }
    Services.prefs.setStringPref(META_PREF, JSON.stringify(meta));
  },

  _forgetMeta(guids) {
    let meta = this._meta();
    let changed = false;
    for (let guid of guids) {
      if (meta[guid]) {
        delete meta[guid];
        changed = true;
      }
    }
    if (changed) {
      Services.prefs.setStringPref(META_PREF, JSON.stringify(meta));
    }
  },

  /** All lists: [{guid, name, note, color, open, items: [{guid, url, title, note}]}]. */
  async lists() {
    let meta = this._meta();
    let open = new Set(this._openGroups().map(({ listGuid }) => listGuid));
    return (await this._tree())
      .filter(node => node.type == lazy.PlacesUtils.TYPE_X_MOZ_PLACE_CONTAINER)
      .map(node => ({
        guid: node.guid,
        name: node.title || "Untitled list",
        note: meta[node.guid]?.note ?? "",
        color: COLORS.includes(meta[node.guid]?.color) ? meta[node.guid].color : "blue",
        open: open.has(node.guid),
        items: (node.children ?? [])
          .filter(child => child.uri)
          .map(child => ({
            guid: child.guid,
            url: child.uri,
            title: child.title || child.uri,
            note: meta[child.guid]?.note ?? "",
          })),
      }));
  },

  /**
   * A list as plain text to send to someone: its name, then one line per site,
   * "- Title: address" (or just the address when it has no title of its own).
   */
  asText(list) {
    let lines = list.items.map(item =>
      item.title && item.title != item.url ? `- ${item.title.replace(/\s+/g, " ").trim()}: ${item.url}` : `- ${item.url}`
    );
    return [list.name, ...lines].join("\n") + "\n";
  },

  async createList(name, items = [], { color } = {}) {
    await this._whenReady();
    await this._ensureRoot();
    let { bookmarks } = lazy.PlacesUtils;
    let folder = await bookmarks.insert({
      parentGuid: LISTS_ROOT_GUID,
      type: bookmarks.TYPE_FOLDER,
      title: cleanName(name),
    });
    if (COLORS.includes(color)) {
      this._setMeta(folder.guid, { color });
    }
    let added = [];
    for (let item of items) {
      if (isWeb(item.url)) {
        added.push(await bookmarks.insert({ parentGuid: folder.guid, url: item.url, title: item.title || item.url }));
      }
    }
    await this._refreshGuids();
    return { guid: folder.guid, items: added };
  },

  async renameList(guid, name) {
    await lazy.PlacesUtils.bookmarks.update({ guid, title: cleanName(name) });
    for (let { group, listGuid } of this._openGroups()) {
      if (listGuid == guid) {
        group.label = cleanName(name);
      }
    }
  },

  setColor(guid, color) {
    this._setMeta(guid, { color: COLORS.includes(color) ? color : "" });
    for (let { group, listGuid } of this._openGroups()) {
      if (listGuid == guid && COLORS.includes(color)) {
        group.color = color;
      }
    }
  },

  setNote(guid, text) {
    this._setMeta(guid, { note: cleanNote(text) });
  },

  async deleteList(guid) {
    let list = (await this.lists()).find(l => l.guid == guid);
    if (!list) {
      return;
    }
    // Open groups of this list stay open, as plain tab groups.
    for (let { group, listGuid } of this._openGroups()) {
      if (listGuid == guid) {
        this._unlink(group);
      }
    }
    await lazy.PlacesUtils.bookmarks.remove(guid);
    this._forgetMeta([guid, ...list.items.map(i => i.guid)]);
  },

  /** Adds a page to a list (skipped if it's already there). Returns false if not a web page. */
  async addItem(listGuid, url, title) {
    if (!isWeb(url)) {
      return false;
    }
    let list = (await this.lists()).find(l => l.guid == listGuid);
    if (!list) {
      return false;
    }
    if (!list.items.some(item => item.url == url)) {
      await lazy.PlacesUtils.bookmarks.insert({ parentGuid: listGuid, url, title: title || url });
    }
    return true;
  },

  async removeItem(guid) {
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      for (let tab of win.gBrowser?.tabs ?? []) {
        if (lazy.SessionStore.getCustomTabValue(tab, ITEM_KEY) == guid) {
          lazy.SessionStore.deleteCustomTabValue(tab, ITEM_KEY);
        }
      }
    }
    await lazy.PlacesUtils.bookmarks.remove(guid);
    this._forgetMeta([guid]);
  },

  async moveItem(guid, listGuid, index) {
    await lazy.PlacesUtils.bookmarks.update({ guid, parentGuid: listGuid, index });
  },

  // ---- Tab groups ----

  _listOf(group) {
    for (let tab of group?.tabs ?? []) {
      let value = lazy.SessionStore.getCustomTabValue(tab, LIST_KEY);
      if (value) {
        return value;
      }
    }
    return "";
  },

  _unlink(group) {
    for (let tab of group.tabs) {
      lazy.SessionStore.deleteCustomTabValue(tab, LIST_KEY);
      lazy.SessionStore.deleteCustomTabValue(tab, ITEM_KEY);
    }
  },

  /** Open tab groups that belong to a list: [{win, group, listGuid}]. */
  _openGroups() {
    let found = [];
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed || !win.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
        continue;
      }
      for (let group of win.gBrowser.tabGroups ?? []) {
        let listGuid = this._listOf(group);
        if (listGuid && this._guids.has(listGuid)) {
          found.push({ win, group, listGuid });
        }
      }
    }
    return found;
  },

  /** Opens a list as a tab group, or goes to it if it's already open. */
  async openList(win, guid) {
    let existing = this._openGroups().find(g => g.listGuid == guid);
    if (existing) {
      existing.win.focus();
      existing.group.collapsed = false;
      existing.win.gBrowser.selectedTab = existing.group.tabs[0];
      return existing.group;
    }
    if (!win?.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      win = Services.wm.getMostRecentNonPBWindow("navigator:browser");
    }
    let list = (await this.lists()).find(l => l.guid == guid);
    if (!list || !win) {
      return null;
    }
    let gBrowser = win.gBrowser;
    let triggeringPrincipal = Services.scriptSecurityManager.getSystemPrincipal();
    let tabs = [];
    for (let item of list.items) {
      let tab = gBrowser.addTab(item.url, {
        triggeringPrincipal,
        inBackground: true,
        skipAnimation: true,
        createLazyBrowser: tabs.length > 0,
        lazyTabTitle: item.title,
      });
      lazy.SessionStore.setCustomTabValue(tab, LIST_KEY, guid);
      lazy.SessionStore.setCustomTabValue(tab, ITEM_KEY, item.guid);
      tabs.push(tab);
    }
    if (!tabs.length) {
      // An empty list opens with a new tab, so there's a group to add to.
      let tab = gBrowser.addTrustedTab(win.BROWSER_NEW_TAB_URL, { inBackground: true, skipAnimation: true });
      lazy.SessionStore.setCustomTabValue(tab, LIST_KEY, guid);
      tabs.push(tab);
    }
    let group = gBrowser.addTabGroup(tabs, { label: list.name, color: list.color });
    gBrowser.selectedTab = tabs[0];
    this._notify();
    return group;
  },

  /** Saves a tab group: to its list if it has one, otherwise as a new list. Returns the list GUID. */
  async saveGroup(group) {
    let listGuid = this._listOf(group);
    if (listGuid && this._guids.has(listGuid)) {
      await this._syncGroup(group, listGuid);
      return listGuid;
    }
    let tabs = group.tabs.filter(tab => isWeb(tabURL(tab)));
    let { guid, items } = await this.createList(
      group.label || "New list",
      tabs.map(tab => ({ url: tabURL(tab), title: tab.label })),
      { color: group.color }
    );
    for (let tab of group.tabs) {
      lazy.SessionStore.setCustomTabValue(tab, LIST_KEY, guid);
    }
    tabs.forEach((tab, i) => lazy.SessionStore.setCustomTabValue(tab, ITEM_KEY, items[i].guid));
    this._notify();
    return guid;
  },

  /** Saves the group to its list, then closes its tabs. */
  async putAway(group) {
    await this.saveGroup(group);
    let win = group.ownerDocument.defaultView;
    this._cancelSave(group);
    // Closing the tabs after saving changes nothing: a removed group isn't saved.
    await win.gBrowser.removeTabGroup(group, { isUserTriggered: true });
    this._notify();
  },

  /** Makes the list match the group's tabs: new tabs added, closed ones removed, moved pages updated. */
  async _syncGroup(group, listGuid) {
    if (!group.isConnected) {
      return;
    }
    let { bookmarks } = lazy.PlacesUtils;
    let list = (await this.lists()).find(l => l.guid == listGuid);
    if (!list) {
      return;
    }
    let byGuid = new Map(list.items.map(item => [item.guid, item]));
    let keep = [];
    for (let tab of group.tabs) {
      let url = tabURL(tab);
      if (!isWeb(url)) {
        continue;
      }
      let itemGuid = lazy.SessionStore.getCustomTabValue(tab, ITEM_KEY);
      let item = byGuid.get(itemGuid);
      if (item && !keep.includes(itemGuid)) {
        if (item.url != url || (tab.label && item.title != tab.label && !tab.hasAttribute("pending"))) {
          await bookmarks.update({ guid: itemGuid, url, title: tab.label || item.title });
        }
        keep.push(itemGuid);
      } else {
        let added = await bookmarks.insert({ parentGuid: listGuid, url, title: tab.label || url });
        lazy.SessionStore.setCustomTabValue(tab, LIST_KEY, listGuid);
        lazy.SessionStore.setCustomTabValue(tab, ITEM_KEY, added.guid);
        keep.push(added.guid);
      }
    }
    let removed = list.items.filter(item => !keep.includes(item.guid)).map(item => item.guid);
    if (removed.length) {
      await bookmarks.remove(removed.map(guid => ({ guid })));
      this._forgetMeta(removed);
    }
    if (keep.length) {
      await bookmarks.reorder(listGuid, keep);
    }
  },

  _scheduleSave(group) {
    if (!group || !this._listOf(group)) {
      return;
    }
    this._cancelSave(group);
    this._saveTimers.set(
      group,
      lazy.setTimeout(() => {
        this._saveTimers.delete(group);
        let listGuid = this._listOf(group);
        // A deleted group (tabs closed one by one, then the group) changes nothing.
        if (listGuid && group.isConnected && group.tabs.length) {
          this._syncGroup(group, listGuid).catch(console.error);
        }
      }, SAVE_DELAY_MS)
    );
  },

  _cancelSave(group) {
    let timer = this._saveTimers.get(group);
    if (timer) {
      lazy.clearTimeout(timer);
      this._saveTimers.delete(group);
    }
  },

  // ---- Windows ----

  _initWindow(win) {
    if (win._twotonedLists || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      return;
    }
    win._twotonedLists = true;
    let gBrowser = win.gBrowser;

    // The star: pages that are only in a list don't count as bookmarked.
    let ui = win.BookmarkingUI;
    if (ui?._updateStar && !ui._twotonedWrapped) {
      let original = ui._updateStar;
      ui._updateStar = function () {
        for (let guid of [...this._itemGuids]) {
          if (TwoTonedLists.isListItem(guid)) {
            this._itemGuids.delete(guid);
          }
        }
        return original.apply(this, arguments);
      };
      ui._twotonedWrapped = true;
    }

    // Keep linked groups saved. TabGrouped and TabUngrouped fire on the
    // group itself. Closing a window doesn't close its tabs one by one, so
    // lists aren't emptied then.
    let groupOf = tab => tab?.group;
    win.addEventListener("TabGrouped", e => this._scheduleSave(e.target));
    win.addEventListener("TabUngrouped", e => this._scheduleSave(e.target));
    win.addEventListener("TabClose", e => this._scheduleSave(groupOf(e.target)));
    win.addEventListener("TabMove", e => this._scheduleSave(groupOf(e.target)));
    gBrowser.addTabsProgressListener({
      onLocationChange: (browser, webProgress) => {
        if (webProgress?.isTopLevel) {
          this._scheduleSave(groupOf(gBrowser.getTabForBrowser(browser)));
        }
      },
    });
    win.addEventListener("TabGroupRemoved", e => this._cancelSave(e.target));

    this._addGroupMenuItems(win);
    this._addContextMenu(win);
    this._addSidebar(win);
  },

  /** "Save to Lists" / "Put away" in the tab group menu. */
  _addGroupMenuItems(win) {
    let doc = win.document;
    let menu = win.gBrowser.tabGroupMenu;
    let panel = menu?.panel;
    if (!panel) {
      return;
    }
    panel.addEventListener("popupshowing", event => {
      if (event.target != panel) {
        return;
      }
      let actions = panel.querySelector(".tab-group-edit-actions");
      if (!actions) {
        return;
      }
      let make = (id, onCommand) => {
        let button = doc.getElementById(id);
        if (!button) {
          button = doc.createXULElement("toolbarbutton");
          button.id = id;
          button.className = "subviewbutton";
          button.setAttribute("tabindex", "0");
          button.addEventListener("command", () => {
            let group = menu.activeGroup;
            panel.hidePopup();
            if (group) {
              onCommand(group).catch(console.error);
            }
          });
          let firefoxSave = doc.getElementById("tabGroupEditor_saveAndCloseGroup");
          actions.insertBefore(button, firefoxSave ?? actions.firstChild);
        }
        return button;
      };
      let save = make("twotoned-tabgroup-save", group => this.saveGroup(group));
      let away = make("twotoned-tabgroup-putaway", group => this.putAway(group));
      let linked = !!this._listOf(menu.activeGroup) && this._guids.has(this._listOf(menu.activeGroup));
      save.setAttribute("label", linked ? "Saved to Lists" : "Save to Lists");
      save.disabled = linked;
      away.setAttribute("label", "Put away in Lists");
      away.hidden = false;
    });
  },

  /** "Add page/link to list" in the page's right-click menu. */
  _addContextMenu(win) {
    let doc = win.document;
    let context = doc.getElementById("contentAreaContextMenu");
    if (!context || doc.getElementById("twotoned-context-lists")) {
      return;
    }
    let menu = doc.createXULElement("menu");
    menu.id = "twotoned-context-lists";
    let popup = doc.createXULElement("menupopup");
    menu.append(popup);
    let anchor = doc.getElementById("context-bookmarkpage") ?? doc.getElementById("context-sep-navigation");
    context.insertBefore(menu, anchor?.nextSibling ?? null);
    context.addEventListener("popupshowing", event => {
      if (event.target != context) {
        return;
      }
      let info = win.gContextMenu;
      let onLink = info?.onLink && isWeb(info.linkURL);
      let url = onLink ? info.linkURL : win.gBrowser.currentURI.spec;
      menu.hidden = !isWeb(url) || lazy.PrivateBrowsingUtils.isWindowPrivate(win);
      menu.setAttribute("label", onLink ? "Add link to list" : "Add page to list");
      menu._target = {
        url,
        title: onLink ? info.linkTextStr || info.linkURL : win.gBrowser.selectedTab.label,
      };
    });
    popup.addEventListener("popupshowing", event => {
      if (event.target == popup) {
        this.fillAddMenu(popup, () => menu._target);
      }
    });
  },

  /** Fills a menupopup or panel body with "add to this list" items. */
  async fillAddMenu(container, target, { button = false, onDone } = {}) {
    let doc = container.ownerDocument;
    let lists = await this.lists();
    let make = (label, onCommand) => {
      let el = doc.createXULElement(button ? "toolbarbutton" : "menuitem");
      if (button) {
        el.className = "subviewbutton";
      }
      el.setAttribute("label", label);
      el.addEventListener("command", () => {
        onCommand().then(onDone, console.error);
      });
      return el;
    };
    let items = lists.map(list => {
      let { url } = target();
      let has = list.items.some(item => item.url == url);
      let el = make(has ? `${list.name} (already there)` : list.name, async () => {
        let { url: u, title } = target();
        await this.addItem(list.guid, u, title);
      });
      el.disabled = has;
      return el;
    });
    let separator = doc.createXULElement(button ? "toolbarseparator" : "menuseparator");
    let create = make("New list…", async () => {
      let name = { value: "" };
      let win = doc.defaultView;
      if (!Services.prompt.prompt(win, "New list", "Name of the new list:", name, null, {})) {
        return;
      }
      let { url, title } = target();
      await this.createList(name.value, [{ url, title }]);
    });
    container.replaceChildren(...items, ...(items.length ? [separator] : []), create);
  },

  // ---- Sidebar ----

  /** A Lists icon in Firefox's sidebar (registered the way extension panels are). */
  _addSidebar(win) {
    let controller = win.SidebarController;
    if (!controller?.registerExtension || controller.sidebars.has(SIDEBAR_COMMAND)) {
      return;
    }
    try {
      controller.registerExtension(SIDEBAR_COMMAND, {
        title: "Lists",
        iconUrl: "chrome://browser/content/twotoned/lists.svg",
        menuId: "twotoned-lists-sidebar-menuitem",
        extensionId: SIDEBAR_NAME,
      });
      let sidebar = controller.sidebars.get(SIDEBAR_COMMAND);
      sidebar.url = LISTS_SIDEBAR_URL;
      sidebar.classAttribute = "menuitem-iconic";
      controller.refreshTools?.();
    } catch (e) {
      console.error("TwoToned: could not add Lists to the sidebar", e);
    }
  },

  /** Opens the Lists page, or goes to it if it's open. */
  openPage(win) {
    win.switchToTabHavingURI(LISTS_URL, true, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  },
};

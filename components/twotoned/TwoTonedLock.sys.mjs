/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * App lock: covers browser windows until you unlock with Touch ID or your Mac
 * password (Windows Hello or your Windows PIN on Windows), using the same
 * system prompt Firefox shows before revealing saved passwords.
 *
 * Modes (twotoned.lock.mode):
 *   "off"     never locks (the default)
 *   "always"  every window: locked when TwoToned starts, after you've been
 *             away, when the computer sleeps, and with "Lock now"
 *   "private" private windows and burner tabs: opening one asks first
 *             (until you next lock), and open ones lock after you've been
 *             away, when the computer sleeps, and with "Lock now". A
 *             burner tab's window is covered only while it's the tab shown,
 *             and burner tab titles are hidden.
 *
 * "Away" is the system's idle time: no mouse or keyboard use anywhere on the
 * computer for twotoned.lock.after minutes (0 = don't lock when away).
 *
 * A locked window shows a cover over everything, including the tabs; the
 * rest of the window can't be clicked, typed into or reached with shortcuts,
 * the Mac menu bar's menus are turned off, and the window's title doesn't
 * show the page's. Pages keep running underneath (a video keeps playing;
 * popped-out videos are closed). One unlock opens every locked window.
 *
 * This keeps people at your computer out of your browsing. It doesn't
 * encrypt anything: your profile on disk is as readable as it was.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PictureInPicture:
    "moz-src:///toolkit/components/pictureinpicture/PictureInPicture.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

export const LOCK_PREFS = {
  mode: "twotoned.lock.mode", // "off", "always" or "private"
  after: "twotoned.lock.after", // minutes away before locking; 0 = never
  sleep: "twotoned.lock.onSleep", // lock when the computer sleeps
};
export const LOCK_TOPIC = "twotoned-lock-changed";

const COVER_ID = "twotoned-lock";
const STYLESHEET = "chrome://browser/content/twotoned/lock.css";
const LOGO = "chrome://browser/content/twotoned/browser-logo.svg";
const HTML_NS = "http://www.w3.org/1999/xhtml";
// Shortcuts that still work while locked: quit, hide and minimize. Every
// other key is stopped before the window sees it.
const ALLOWED_KEYS = new Set(["q", "h", "m"]);

export const TwoTonedLock = {
  _initialized: false,
  // What's locked right now: normal windows, private windows, burner tabs.
  _locked: { normal: false, private: false, burner: false },
  _idleTime: 0,
  _unlocking: null,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    // Locked from the start, so the first window opens covered, and the
    // first private window or burner tab asks.
    this._locked.normal = this.mode == "always";
    this._locked.private = this._locked.burner = this.mode != "off";
    Services.obs.addObserver(this, "browser-window-before-show");
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    Services.obs.addObserver(this, "sleep_notification");
    Services.prefs.addObserver(LOCK_PREFS.mode, this);
    Services.prefs.addObserver(LOCK_PREFS.after, this);
    this._watchIdle();
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      this._setUpWindow(win);
      if (win.gBrowserInit?.delayedStartupFinished) {
        this._wrapTitle(win);
      }
    }
  },

  get mode() {
    let mode = Services.prefs.getStringPref(LOCK_PREFS.mode, "off");
    return ["always", "private"].includes(mode) ? mode : "off";
  },

  get after() {
    return Math.max(0, Services.prefs.getIntPref(LOCK_PREFS.after, 5));
  },

  /** True when the system can ask for Touch ID, a password or Windows Hello. */
  get available() {
    return ["Darwin", "WINNT"].includes(Services.appinfo.OS);
  },

  _kind(win) {
    return lazy.PrivateBrowsingUtils.isWindowPrivate(win) ? "private" : "normal";
  },

  isLocked(win) {
    return this._locked[this._kind(win)];
  },

  /** Burner tabs ask before opening and are covered ("private" mode). */
  get burnersLocked() {
    return this.mode == "private" && this._locked.burner;
  },

  _showsBurner(win) {
    return this.burnersLocked && !!win.gBrowser?.selectedTab?.hasAttribute("twotoned-burner");
  },

  /** Covers or uncovers the window for what it shows now. */
  _refresh(win) {
    win.document.documentElement.toggleAttribute("twotoned-burners-locked", this.burnersLocked);
    if (this.isLocked(win)) {
      this._cover(win, this._kind(win));
    } else if (this._showsBurner(win)) {
      this._cover(win, "burner");
    } else {
      this._uncover(win);
    }
  },

  /** Locks the windows the current mode covers. Returns false when the lock is off. */
  lockNow() {
    let mode = this.mode;
    if (mode == "off") {
      return false;
    }
    if (mode == "always") {
      this._locked.normal = true;
    }
    this._locked.private = this._locked.burner = true;
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      this._refresh(win);
    }
    this._closePopOuts();
    Services.obs.notifyObservers(null, LOCK_TOPIC);
    return true;
  },

  /**
   * Asks for Touch ID, the computer's password or Windows Hello, then
   * uncovers every locked window. Resolves to whether it unlocked.
   */
  unlock(win) {
    if (this._unlocking) {
      return this._unlocking;
    }
    this._unlocking = this._askOS(win)
      .then(ok => {
        if (ok) {
          this._locked.normal = this._locked.private = this._locked.burner = false;
          for (let w of Services.wm.getEnumerator("navigator:browser")) {
            this._refresh(w);
          }
          Services.obs.notifyObservers(null, LOCK_TOPIC);
        }
        return ok;
      })
      .finally(() => {
        this._unlocking = null;
      });
    return this._unlocking;
  },

  /** The system prompt. Tests replace this. */
  async _askOS(win) {
    let mac = Services.appinfo.OS == "Darwin";
    // macOS words it as "TwoToned is trying to <prompt>."
    let prompt = mac ? "unlock your browser windows" : "Unlock your TwoToned windows";
    try {
      let result = await Cc["@mozilla.org/security/osreauthenticator;1"]
        .getService(Ci.nsIOSReauthenticator)
        .asyncReauthenticateUser(prompt, "TwoToned", win);
      return !!result?.[0];
    } catch (e) {
      // Windows rejects when the prompt is cancelled.
      return false;
    }
  },

  observe(subject, topic, data) {
    switch (topic) {
      case "browser-window-before-show":
        this._setUpWindow(subject);
        break;
      case "browser-delayed-startup-finished":
        this._wrapTitle(subject);
        subject.gBrowser.tabContainer.addEventListener("TabSelect", () => this._refresh(subject));
        this._refresh(subject);
        break;
      case "sleep_notification":
        if (Services.prefs.getBoolPref(LOCK_PREFS.sleep, true)) {
          this.lockNow();
        }
        break;
      case "idle":
        this.lockNow();
        break;
      case "nsPref:changed":
        if (data == LOCK_PREFS.after || data == LOCK_PREFS.mode) {
          this._watchIdle();
        }
        Services.obs.notifyObservers(null, LOCK_TOPIC);
        break;
    }
  },

  _watchIdle() {
    let idle = Cc["@mozilla.org/widget/useridleservice;1"].getService(Ci.nsIUserIdleService);
    if (this._idleTime) {
      idle.removeIdleObserver(this, this._idleTime);
      this._idleTime = 0;
    }
    let minutes = this.after;
    if (minutes && this.mode != "off") {
      this._idleTime = minutes * 60;
      idle.addIdleObserver(this, this._idleTime);
    }
  },

  _setUpWindow(win) {
    if (win._twotonedLock) {
      return;
    }
    win._twotonedLock = true;
    win.windowUtils.loadSheetUsingURIString(STYLESHEET, win.windowUtils.AUTHOR_SHEET);
    // Shortcuts would still reach a covered window: stop them first.
    win.addEventListener(
      "keydown",
      event => {
        if (!win.document.getElementById(COVER_ID)) {
          return;
        }
        let accel = Services.appinfo.OS == "Darwin" ? event.metaKey : event.ctrlKey;
        if (accel && ALLOWED_KEYS.has(event.key.toLowerCase())) {
          return;
        }
        if (event.target.closest?.(`#${COVER_ID}`) && !accel && ["Enter", " ", "Tab"].includes(event.key)) {
          return; // the Unlock button
        }
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true
    );
    win.addEventListener("activate", () => {
      // Coming back to a locked window (or TwoToned starting locked): ask
      // straight away, once per lock. Not when it locks while you're away.
      let cover = win.document.getElementById(COVER_ID);
      if (cover && !cover.dataset.asked) {
        cover.dataset.asked = "true";
        this.unlock(win);
      }
    });
    if (this.isLocked(win)) {
      this._cover(win, this._kind(win));
    }
  },

  /** The window's title shows "TwoToned" instead of the page's while locked. */
  _wrapTitle(win) {
    let gBrowser = win.gBrowser;
    if (!gBrowser || gBrowser._twotonedLockTitle) {
      return;
    }
    gBrowser._twotonedLockTitle = true;
    let update = gBrowser.updateTitlebar.bind(gBrowser);
    gBrowser.updateTitlebar = (...args) => {
      if (win.document.getElementById(COVER_ID)) {
        win.document.title = "TwoToned (locked)";
        return;
      }
      update(...args);
    };
    if (win.document.getElementById(COVER_ID)) {
      gBrowser.updateTitlebar();
    }
  },

  /** reason: "normal", "private" or "burner" (the burner tab shown). */
  _cover(win, reason) {
    let doc = win.document;
    let existing = doc.getElementById(COVER_ID);
    if (existing?.dataset.reason == reason || !doc.body) {
      return;
    }
    if (existing) {
      this._uncover(win);
    }
    let el = (tag, props = {}) => Object.assign(doc.createElementNS(HTML_NS, tag), props);
    let cover = el("div", { id: COVER_ID });
    cover.dataset.reason = reason;
    cover.setAttribute("role", "dialog");
    cover.setAttribute("aria-modal", "true");
    cover.setAttribute("aria-labelledby", COVER_ID + "-heading");
    let logo = el("img", { className: "twotoned-lock-logo", src: LOGO, alt: "" });
    let heading = el("h1", { id: COVER_ID + "-heading", textContent: "TwoToned is locked" });
    let mac = Services.appinfo.OS == "Darwin";
    let hint = el("p", {
      className: "twotoned-lock-hint",
      textContent: {
        normal: "Your windows are locked.",
        private: "Private windows are locked.",
        burner: "Burner tabs are locked.",
      }[reason],
    });
    let button = el("button", {
      className: "twotoned-lock-button",
      textContent: mac ? "Unlock with Touch ID or password" : "Unlock with Windows Hello",
    });
    let status = el("p", { className: "twotoned-lock-status" });
    status.setAttribute("role", "status");
    button.addEventListener("click", async () => {
      button.disabled = true;
      let ok = await this.unlock(win);
      if (!ok && win.document.getElementById(COVER_ID)) {
        status.textContent = "Not unlocked. Try again.";
        button.disabled = false;
        button.focus();
      }
    });
    cover.append(logo, heading, hint, button);
    if (reason == "burner") {
      // The rest of the window isn't locked: go back to a normal tab.
      let back = el("button", { className: "twotoned-lock-back", textContent: "Go to another tab" });
      back.addEventListener("click", () => {
        let tabs = win.gBrowser.visibleTabs.filter(t => !t.hasAttribute("twotoned-burner"));
        tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
        if (tabs.length) {
          win.gBrowser.selectedTab = tabs[0];
        } else {
          win.BrowserCommands.openTab({ url: win.BROWSER_NEW_TAB_URL });
        }
      });
      cover.append(back);
    }
    cover.append(status);

    // Everything else in the window can't be clicked, focused or read out.
    let inert = [];
    for (let child of doc.body.children) {
      if (!child.inert) {
        child.inert = true;
        inert.push(child);
      }
    }
    win._twotonedLockInert = inert;
    // The Mac menu bar: History and Window would list your pages.
    let menus = [];
    for (let menu of doc.querySelectorAll("#main-menubar > menu")) {
      if (!menu.disabled) {
        menu.disabled = true;
        menus.push(menu);
      }
    }
    win._twotonedLockMenus = menus;
    doc.body.append(cover);
    win.gBrowser?.updateTitlebar?.();
    if (Services.focus.activeWindow == win) {
      button.focus();
    }
  },

  _uncover(win) {
    let doc = win.document;
    let cover = doc.getElementById(COVER_ID);
    if (!cover) {
      return;
    }
    cover.remove();
    for (let child of win._twotonedLockInert ?? []) {
      child.inert = false;
    }
    for (let menu of win._twotonedLockMenus ?? []) {
      menu.disabled = false;
    }
    win._twotonedLockInert = win._twotonedLockMenus = null;
    win.gBrowser?.updateTitlebar?.();
    win.gBrowser?.selectedBrowser?.focus();
  },

  _closePopOuts() {
    try {
      for (let pip of Services.wm.getEnumerator("Toolkit:PictureInPicture")) {
        lazy.PictureInPicture.closePipWindow(pip);
      }
    } catch (e) {
      console.error("TwoToned: couldn't close a pop-out video when locking", e);
    }
  },
};

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Password guidance: TwoToned Settings › Passwords and a welcome step.
 *
 * A separate password manager is recommended; the built-in one is fine with
 * a Primary Password. Choosing "separate" stops Firefox offering to save
 * passwords. Exporting and removing saved passwords happen on Firefox's own
 * Passwords page (about:logins), which asks for the computer password first,
 * warns that the exported file isn't encrypted, and confirms before removing.
 *
 * The choice syncs. A one-time reminder appears if passwords are saved with
 * no Primary Password (twotoned.passwords.reminded, not synced).
 *
 * Viewing, copying or exporting saved passwords asks for the computer's
 * password (Touch ID, or Windows Hello). Firefox turns that off for every new
 * profile (BrowserGlue) and stores it in a pref it locks, so a default can't
 * turn it on: TwoToned turns it on once per profile (OS_AUTH_VERSION), through
 * Firefox's own helper. Turned off later in Firefox's settings, it stays off.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  LoginHelper: "resource://gre/modules/LoginHelper.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

export const PASSWORD_PREFS = {
  choice: "twotoned.passwords.choice", // "", "separate" or "builtin"
  reminded: "twotoned.passwords.reminded",
  osAuth: "twotoned.passwords.osAuth",
};
const OS_AUTH_VERSION = 1;

// Their official pages on addons.mozilla.org (checked 2026-12-15).
export const MANAGERS = [
  { name: "Bitwarden", url: "https://addons.mozilla.org/firefox/addon/bitwarden-password-manager/" },
  { name: "1Password", url: "https://addons.mozilla.org/firefox/addon/1password-x-password-manager/" },
  { name: "Proton Pass", url: "https://addons.mozilla.org/firefox/addon/proton-pass/" },
  { name: "KeePassXC", url: "https://addons.mozilla.org/firefox/addon/keepassxc-browser/" },
];

const REMEMBER = "signon.rememberSignons";
const BAR = "twotoned-primary-password";
const REMINDER_DELAY_MS = 30000;

export const TwoTonedPasswords = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    if (this.choice == "separate") {
      this._apply();
    }
    Services.prefs.addObserver(PASSWORD_PREFS.choice, () => this._apply());
    if (Services.prefs.getIntPref(PASSWORD_PREFS.osAuth, 0) < OS_AUTH_VERSION) {
      // After BrowserGlue, which turns it off for new profiles during startup.
      Services.tm.idleDispatchToMainThread(() => this._turnOnOSAuth());
    }
    lazy.setTimeout(() => this.maybeRemind().catch(console.error), REMINDER_DELAY_MS);
  },

  _turnOnOSAuth() {
    try {
      lazy.LoginHelper.setOSAuthEnabled(true);
      Services.prefs.setIntPref(PASSWORD_PREFS.osAuth, OS_AUTH_VERSION);
    } catch (e) {
      console.error("TwoToned: couldn't turn on asking for the computer password", e);
    }
  },

  get osAuthEnabled() {
    return lazy.LoginHelper.getOSAuthEnabled();
  },

  get choice() {
    return Services.prefs.getStringPref(PASSWORD_PREFS.choice, "");
  },

  set choice(value) {
    Services.prefs.setStringPref(PASSWORD_PREFS.choice, value);
  },

  _apply() {
    if (this.choice == "separate") {
      Services.prefs.setBoolPref(REMEMBER, false);
    } else if (this.choice == "builtin") {
      Services.prefs.clearUserPref(REMEMBER); // offer to save again
    }
  },

  get primaryPasswordSet() {
    return lazy.LoginHelper.isPrimaryPasswordSet();
  },

  /** How many passwords are saved (read without unlocking them). */
  async savedCount() {
    try {
      return await Services.logins.countLoginsAsync("", "", "");
    } catch {
      return 0;
    }
  },

  /** Firefox's dialog for setting or changing the Primary Password. */
  setPrimaryPassword(win) {
    win.openDialog("chrome://mozapps/content/preferences/changemp.xhtml", "", "centerscreen,chrome,modal,titlebar");
  },

  openSavedPasswords(win) {
    win.openTrustedLinkIn("about:logins", "tab");
  },

  /** Once: saved passwords with no Primary Password, and not using a separate manager. */
  async maybeRemind() {
    if (
      Services.prefs.getBoolPref(PASSWORD_PREFS.reminded, false) ||
      this.choice == "separate" ||
      this.primaryPasswordSet ||
      !(await this.savedCount())
    ) {
      return;
    }
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    let box = win?.gNotificationBox;
    if (!box || box.getNotificationWithValue(BAR)) {
      return;
    }
    Services.prefs.setBoolPref(PASSWORD_PREFS.reminded, true);
    await box.appendNotification(
      BAR,
      {
        label:
          "Your saved passwords aren't protected by a Primary Password, so a program on this computer could read them.",
        priority: box.PRIORITY_INFO_MEDIUM,
      },
      [
        { label: "Set one", callback: () => this.setPrimaryPassword(win) },
        {
          label: "Learn more",
          callback: () => {
            win.openTrustedLinkIn("about:twotoned#passwords", "tab");
          },
        },
      ]
    );
  },
};

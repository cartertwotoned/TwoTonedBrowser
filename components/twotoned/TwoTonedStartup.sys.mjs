/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Starts TwoToned's own features. Registered in BrowserComponents.manifest
 * (patches/0006-twotoned-component.patch) to run before the first window.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import { TwoTonedAccent } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";
import { TwoTonedFonts } from "resource:///modules/twotoned/TwoTonedFonts.sys.mjs";
import { TwoTonedLists } from "resource:///modules/twotoned/TwoTonedLists.sys.mjs";
import { TwoTonedAccounts } from "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs";
import { TwoTonedBotBlock } from "resource:///modules/twotoned/TwoTonedBotBlock.sys.mjs";
import { TwoTonedBurner } from "resource:///modules/twotoned/TwoTonedBurner.sys.mjs";
import { TwoTonedDNS } from "resource:///modules/twotoned/TwoTonedDNS.sys.mjs";
import { TwoTonedPasswords } from "resource:///modules/twotoned/TwoTonedPasswords.sys.mjs";
import { TwoTonedUBO } from "resource:///modules/twotoned/TwoTonedUBO.sys.mjs";
import { TwoTonedClaude } from "resource:///modules/twotoned/TwoTonedClaude.sys.mjs";
import { TwoTonedDark } from "resource:///modules/twotoned/TwoTonedDark.sys.mjs";
import { TwoTonedHistory } from "resource:///modules/twotoned/TwoTonedHistory.sys.mjs";
import { TwoTonedVPN } from "resource:///modules/twotoned/TwoTonedVPN.sys.mjs";
import { TwoTonedLock } from "resource:///modules/twotoned/TwoTonedLock.sys.mjs";
import { TwoTonedNotes } from "resource:///modules/twotoned/TwoTonedNotes.sys.mjs";
import { TwoTonedTabSleep } from "resource:///modules/twotoned/TwoTonedTabSleep.sys.mjs";
import { TwoTonedSync } from "resource:///modules/twotoned/TwoTonedSync.sys.mjs";
import { TwoTonedSpotlight } from "resource:///modules/twotoned/TwoTonedSpotlight.sys.mjs";
import { TwoTonedPermissions } from "resource:///modules/twotoned/TwoTonedPermissions.sys.mjs";
import { TwoTonedMaxSafety } from "resource:///modules/twotoned/TwoTonedMaxSafety.sys.mjs";
import { TwoTonedSafety } from "resource:///modules/twotoned/TwoTonedSafety.sys.mjs";
import { TwoTonedSiteMenu } from "resource:///modules/twotoned/TwoTonedSiteMenu.sys.mjs";
import { TwoTonedStartPages } from "resource:///modules/twotoned/TwoTonedStartPages.sys.mjs";
import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";
import { TwoTonedUI } from "resource:///modules/twotoned/TwoTonedUI.sys.mjs";
import { TwoTonedUpdater } from "resource:///modules/twotoned/TwoTonedUpdater.sys.mjs";

export const TwoTonedStartup = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    // Before anything starts a process for web pages, which read the JIT
    // settings when they start.
    TwoTonedMaxSafety.init();
    // Next, so the first window opens already covered when locked.
    TwoTonedLock.init();
    TwoTonedAccent.init();
    TwoTonedFonts.init();
    TwoTonedSites.init();
    TwoTonedHistory.init();
    TwoTonedPermissions.init();
    TwoTonedSafety.init();
    TwoTonedDNS.init();
    TwoTonedPasswords.init();
    TwoTonedVPN.init();
    TwoTonedBotBlock.init();
    TwoTonedUBO.init();
    TwoTonedDark.init();
    TwoTonedBurner.init();
    TwoTonedAccounts.init();
    TwoTonedNotes.init();
    TwoTonedSpotlight.init();
    TwoTonedUI.init();
    TwoTonedTabSleep.init();
    TwoTonedSync.init();
    TwoTonedStartPages.init();
    TwoTonedLists.init();
    TwoTonedClaude.init();
    this._registerActors();
    TwoTonedSiteMenu.createWidget();
    TwoTonedUpdater.init();
    if (AppConstants.platform == "win") {
      Services.tm.idleDispatchToMainThread(() => this._ensureStartMenuShortcut().catch(console.error));
    }
  },

  /**
   * Windows: makes sure the Start menu has a TwoToned shortcut, so searching
   * for TwoToned finds the normal browser and not only TwoToned Private
   * Browsing. The installer makes one, but it can go missing. Checked once
   * per install, so a shortcut you delete on purpose stays deleted.
   */
  async _ensureStartMenuShortcut() {
    const CHECKED = "twotoned.windows.startMenuChecked";
    if (Services.prefs.getBoolPref(CHECKED, false) || Services.sysinfo.getProperty("hasWinPackageId")) {
      return;
    }
    let shell = Cc["@mozilla.org/browser/shell-service;1"].getService(Ci.nsIWindowsShellService);
    let taskbar = Cc["@mozilla.org/windows-taskbar;1"].getService(Ci.nsIWinTaskbar);
    if (!(await shell.hasPinnableShortcut(taskbar.defaultGroupId, false))) {
      let exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
      let [description] = await new Localization(["branding/brand.ftl", "browser/browser.ftl"], true).formatValues([
        "browser-shortcut-description",
      ]);
      // Named as the installer names it (MOZ_APP_DISPLAYNAME).
      await shell.createShortcut(
        exe,
        [],
        description,
        exe,
        0,
        taskbar.defaultGroupId,
        "Programs",
        AppConstants.MOZ_APP_DISPLAYNAME_DO_NOT_USE + ".lnk"
      );
    }
    Services.prefs.setBoolPref(CHECKED, true);
  },

  _registerActors() {
    ChromeUtils.registerWindowActor("TwoTonedClipboard", {
      parent: { esModuleURI: "resource:///modules/twotoned/actors/TwoTonedClipboardParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/twotoned/actors/TwoTonedClipboardChild.sys.mjs",
        events: {
          // Chrome-only, from patches/0007-clipboard-write-event.patch.
          TwoTonedClipboardWrite: {},
          // System group: runs after the page's own listeners.
          copy: { mozSystemGroup: true },
          cut: { mozSystemGroup: true },
        },
      },
      matches: ["http://*/*", "https://*/*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      // Runs in web page processes. The parent trusts nothing from the child:
      // it takes the site from its own WindowGlobalParent, and the preview
      // text is only shown as plain text.
      safeForUntrustedWebProcess: true,
    });

    ChromeUtils.registerWindowActor("TwoTonedDark", {
      parent: { esModuleURI: "resource:///modules/twotoned/actors/TwoTonedDarkParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/twotoned/actors/TwoTonedDarkChild.sys.mjs",
        events: {
          DOMContentLoaded: {},
          pageshow: {},
          fullscreenchange: {},
        },
      },
      matches: ["http://*/*", "https://*/*"],
      // Top-level pages only: frames are darkened along with the page.
      allFrames: false,
      messageManagerGroups: ["browsers"],
      // Runs in web page processes; the parent takes nothing from the child.
      safeForUntrustedWebProcess: true,
    });
  },
};

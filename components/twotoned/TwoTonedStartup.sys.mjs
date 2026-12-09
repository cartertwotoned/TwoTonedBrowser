/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Starts TwoToned's own features. Registered in BrowserComponents.manifest
 * (patches/0006-twotoned-component.patch) to run before the first window.
 */

import { TwoTonedAccent } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";
import { TwoTonedAccounts } from "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs";
import { TwoTonedBurner } from "resource:///modules/twotoned/TwoTonedBurner.sys.mjs";
import { TwoTonedClaude } from "resource:///modules/twotoned/TwoTonedClaude.sys.mjs";
import { TwoTonedDark } from "resource:///modules/twotoned/TwoTonedDark.sys.mjs";
import { TwoTonedLock } from "resource:///modules/twotoned/TwoTonedLock.sys.mjs";
import { TwoTonedNotes } from "resource:///modules/twotoned/TwoTonedNotes.sys.mjs";
import { TwoTonedTabSleep } from "resource:///modules/twotoned/TwoTonedTabSleep.sys.mjs";
import { TwoTonedSync } from "resource:///modules/twotoned/TwoTonedSync.sys.mjs";
import { TwoTonedSpotlight } from "resource:///modules/twotoned/TwoTonedSpotlight.sys.mjs";
import { TwoTonedPermissions } from "resource:///modules/twotoned/TwoTonedPermissions.sys.mjs";
import { TwoTonedSafety } from "resource:///modules/twotoned/TwoTonedSafety.sys.mjs";
import { TwoTonedSiteMenu } from "resource:///modules/twotoned/TwoTonedSiteMenu.sys.mjs";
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
    // First, so the first window opens already covered when locked.
    TwoTonedLock.init();
    TwoTonedAccent.init();
    TwoTonedSites.init();
    TwoTonedPermissions.init();
    TwoTonedSafety.init();
    TwoTonedDark.init();
    TwoTonedBurner.init();
    TwoTonedAccounts.init();
    TwoTonedNotes.init();
    TwoTonedSpotlight.init();
    TwoTonedUI.init();
    TwoTonedTabSleep.init();
    TwoTonedSync.init();
    TwoTonedClaude.init();
    this._registerActors();
    TwoTonedSiteMenu.createWidget();
    TwoTonedUpdater.init();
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

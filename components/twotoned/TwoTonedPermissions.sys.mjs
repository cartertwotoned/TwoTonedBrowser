/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Expiring permissions: when you let a site remember camera, microphone,
 * location, screen sharing or VR access, TwoToned makes that permission expire
 * after a while (7 days by default), unless the site is set to keep its
 * permissions. Blocks are left alone.
 */

import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";

export const PERMISSION_PREFS = {
  expireHours: "twotoned.permissions.expireHours", // 0 = never expire
};

export const EXPIRING_TYPES = ["camera", "microphone", "geo", "screen", "xr", "speaker"];

const HOUR_MS = 60 * 60 * 1000;

export const TwoTonedPermissions = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.obs.addObserver(this, "perm-changed");
    Services.prefs.addObserver(PERMISSION_PREFS.expireHours, this);
    this.applyToAll();
  },

  get expireHours() {
    return Services.prefs.getIntPref(PERMISSION_PREFS.expireHours, 168);
  },

  observe(subject, topic, data) {
    if (topic == "nsPref:changed") {
      this.applyToAll();
      return;
    }
    if (topic == "perm-changed" && (data == "added" || data == "changed")) {
      this._maybeExpire(subject.QueryInterface(Ci.nsIPermission));
    }
  },

  /** Gives every lasting allow of an expiring type an expiry (after a settings change or at startup). */
  applyToAll() {
    for (let perm of Services.perms.getAllByTypes(EXPIRING_TYPES)) {
      this._maybeExpire(perm);
    }
  },

  _maybeExpire(perm) {
    if (
      !EXPIRING_TYPES.includes(perm.type) ||
      perm.capability != Services.perms.ALLOW_ACTION ||
      perm.expireType != Services.perms.EXPIRE_NEVER ||
      this.expireHours <= 0
    ) {
      return;
    }
    let site = perm.principal.isContentPrincipal ? perm.principal.baseDomain : null;
    if (site && TwoTonedSites.keepsPermissions(site)) {
      return;
    }
    Services.perms.addFromPrincipal(
      perm.principal,
      perm.type,
      Services.perms.ALLOW_ACTION,
      Services.perms.EXPIRE_TIME,
      Date.now() + this.expireHours * HOUR_MS
    );
  },

  /** Lasting allows of expiring types for a site, e.g. to make them permanent again. */
  forSite(site) {
    return Services.perms
      .getAllByTypes(EXPIRING_TYPES)
      .filter(p => p.principal.isContentPrincipal && p.principal.baseDomain == site);
  },
};

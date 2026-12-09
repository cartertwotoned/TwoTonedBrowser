/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * TwoToned's new tab page (content/newtab.html): its settings, background
 * image and shortcuts. Everything stays on the device: the most visited sites
 * come from the local history, and the background image is copied into the profile.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  TwoTonedSafety: "resource:///modules/twotoned/TwoTonedSafety.sys.mjs",
});

export const NEWTAB_PREFS = {
  enabled: "twotoned.newtab.enabled", // false = a blank page
  background: "twotoned.newtab.background", // plain, accent, image
  image: "twotoned.newtab.image", // file name in the profile folder, "" = none
  dim: "twotoned.newtab.dim", // percent of darkening over the image (0-80)
  search: "twotoned.newtab.search", // the search field
  shortcuts: "twotoned.newtab.shortcuts", // mixed (yours + most visited), own, off
  pinned: "twotoned.newtab.pinned", // JSON [{ title, url }], the user's own shortcuts
  blocked: "twotoned.newtab.blocked", // JSON [url], most visited sites the user removed
  footer: "twotoned.newtab.footer", // TwoToned footer: always, noimage (not over an image), never
};

export const NEWTAB_TOPIC = "twotoned-newtab-changed";
export const MAX_SHORTCUTS = 8;
const IMAGE_BASENAME = "newtab-background";
const IMAGE_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

function readJSON(pref) {
  try {
    let value = JSON.parse(Services.prefs.getStringPref(pref, "") || "[]");
    return Array.isArray(value) ? value : [];
  } catch (e) {
    return [];
  }
}

/** "example.com" → "https://example.com/". Returns null for anything that isn't a web address. */
export function normalizeAddress(text) {
  text = String(text ?? "").trim();
  if (!text) {
    return null;
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    text = "https://" + text;
  }
  try {
    let url = new URL(text);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname.includes(".")) {
      if (url.hostname != "localhost") {
        return null;
      }
    }
    return url.href;
  } catch (e) {
    return null;
  }
}

function siteKey(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (e) {
    return url;
  }
}

export const TwoTonedNewTab = {
  get background() {
    let value = Services.prefs.getStringPref(NEWTAB_PREFS.background, "plain");
    if (value == "image" && !this.imageName) {
      return "plain";
    }
    return ["plain", "accent", "image"].includes(value) ? value : "plain";
  },

  get imageName() {
    return Services.prefs.getStringPref(NEWTAB_PREFS.image, "");
  },

  get imagePath() {
    let name = this.imageName;
    return name ? PathUtils.join(PathUtils.profileDir, name) : null;
  },

  /** Copies the picked image into the profile and uses it. */
  async setImage(sourcePath) {
    let ext = sourcePath.split(".").pop().toLowerCase();
    if (!IMAGE_TYPES[ext]) {
      throw new Error("Pick a JPEG, PNG, WebP, GIF or AVIF image.");
    }
    let old = this.imagePath;
    let name = `${IMAGE_BASENAME}.${ext}`;
    let target = PathUtils.join(PathUtils.profileDir, name);
    if (old && old != target) {
      await IOUtils.remove(old, { ignoreAbsent: true });
    }
    await IOUtils.copy(sourcePath, target);
    Services.prefs.setStringPref(NEWTAB_PREFS.image, name);
    Services.prefs.setStringPref(NEWTAB_PREFS.background, "image");
    // Open new tab pages reload the image.
    Services.obs.notifyObservers(null, NEWTAB_TOPIC);
  },

  async removeImage() {
    let path = this.imagePath;
    Services.prefs.setStringPref(NEWTAB_PREFS.image, "");
    if (Services.prefs.getStringPref(NEWTAB_PREFS.background, "") == "image") {
      Services.prefs.setStringPref(NEWTAB_PREFS.background, "plain");
    }
    if (path) {
      await IOUtils.remove(path, { ignoreAbsent: true });
    }
    Services.obs.notifyObservers(null, NEWTAB_TOPIC);
  },

  /** The image as a Blob, for a page to show with an object URL. */
  async imageBlob() {
    let path = this.imagePath;
    if (!path) {
      return null;
    }
    try {
      let bytes = await IOUtils.read(path);
      let type = IMAGE_TYPES[path.split(".").pop().toLowerCase()] ?? "image/png";
      return new Blob([bytes], { type });
    } catch (e) {
      return null;
    }
  },

  get pinned() {
    return readJSON(NEWTAB_PREFS.pinned).filter(item => item && typeof item.url == "string");
  },

  addPinned(title, address) {
    let url = normalizeAddress(address);
    if (!url) {
      return false;
    }
    let list = this.pinned.filter(item => item.url != url);
    list.push({ title: String(title ?? "").trim().slice(0, 60) || siteKey(url), url });
    Services.prefs.setStringPref(NEWTAB_PREFS.pinned, JSON.stringify(list.slice(-MAX_SHORTCUTS)));
    return true;
  },

  /** Takes a shortcut off the page: yours are deleted, most visited ones aren't suggested again. */
  remove(url) {
    let pinned = this.pinned;
    if (pinned.some(item => item.url == url)) {
      Services.prefs.setStringPref(
        NEWTAB_PREFS.pinned,
        JSON.stringify(pinned.filter(item => item.url != url))
      );
      return;
    }
    let blocked = readJSON(NEWTAB_PREFS.blocked);
    blocked.push(siteKey(url));
    Services.prefs.setStringPref(NEWTAB_PREFS.blocked, JSON.stringify([...new Set(blocked)]));
  },

  get blockedCount() {
    return readJSON(NEWTAB_PREFS.blocked).length;
  },

  unblockAll() {
    Services.prefs.setStringPref(NEWTAB_PREFS.blocked, "[]");
  },

  /** Your shortcuts first, then (in "mixed") the most visited sites, one per site. */
  async shortcuts() {
    let mode = Services.prefs.getStringPref(NEWTAB_PREFS.shortcuts, "mixed");
    if (mode == "off") {
      return [];
    }
    let list = this.pinned.map(item => ({ ...item, pinned: true }));
    if (mode != "mixed" || list.length >= MAX_SHORTCUTS) {
      return list.slice(0, MAX_SHORTCUTS);
    }
    let seen = new Set(list.map(item => siteKey(item.url)));
    for (let key of readJSON(NEWTAB_PREFS.blocked)) {
      seen.add(key);
    }
    try {
      let db = await lazy.PlacesUtils.promiseDBConnection();
      let rows = await db.executeCached(
        `SELECT url, title FROM moz_places
         WHERE hidden = 0 AND frecency > 0 AND last_visit_date NOTNULL
           AND (substr(url, 1, 8) = 'https://' OR substr(url, 1, 7) = 'http://')
         ORDER BY frecency DESC LIMIT 60`
      );
      for (let row of rows) {
        let url = row.getResultByName("url");
        let key = siteKey(url);
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        // The site's front page reads better than whatever page was visited most.
        let origin = new URL(url).origin + "/";
        // Never suggest a site TwoToned warns about (dangerous, lookalike, brand new).
        if (lazy.TwoTonedSafety.assess(origin, false, { ignoreAllowances: true })) {
          continue;
        }
        list.push({ title: key, url: origin, pinned: false });
        if (list.length >= MAX_SHORTCUTS) {
          break;
        }
      }
    } catch (e) {
      console.error("TwoToned new tab: couldn't read most visited sites", e);
    }
    return list;
  },
};

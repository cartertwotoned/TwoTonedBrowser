/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Everything TwoToned saves, in one list (Settings › Saved data), and the
 * password-protected export and import of the parts that are yours.
 *
 * Rule: a feature that saves something new adds an entry to DATA_ITEMS, so it
 * shows up in Settings with its size and a Delete button, and (if it's yours)
 * in exports.
 *
 * Two kinds:
 * - "cache": downloaded or worked out. Safe to delete; it comes back on its
 *   own the next time a feature needs it.
 * - "yours": deleting loses it for good (Settings asks first). Exported.
 *
 * Firefox's own data (history, cookies, bookmarks, passwords) isn't listed
 * here: Settings links to Firefox's own tools for it.
 *
 * Export file: JSON with the data encrypted with AES-GCM (256-bit), using a
 * key made from the password with PBKDF2-SHA-256. Without the password the
 * file can't be read. Nothing in it is sent anywhere.
 */

import { TwoTonedNotes } from "resource:///modules/twotoned/TwoTonedNotes.sys.mjs";
import { TwoTonedSites } from "resource:///modules/twotoned/TwoTonedSites.sys.mjs";
import { TwoTonedAccounts } from "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs";
import { DARK_PREFS, TwoTonedDark } from "resource:///modules/twotoned/TwoTonedDark.sys.mjs";
import { SAFETY_PREFS, TwoTonedSafety } from "resource:///modules/twotoned/TwoTonedSafety.sys.mjs";
import { TwoTonedDomainAge } from "resource:///modules/twotoned/TwoTonedDomainAge.sys.mjs";
import { SERVICES, TwoTonedSiteCheck } from "resource:///modules/twotoned/TwoTonedSiteCheck.sys.mjs";
import { TwoTonedSpotlight } from "resource:///modules/twotoned/TwoTonedSpotlight.sys.mjs";
import {
  MAX_SHORTCUTS,
  NEWTAB_PREFS,
  NEWTAB_TOPIC,
  TwoTonedNewTab,
} from "resource:///modules/twotoned/TwoTonedNewTab.sys.mjs";
import { TwoTonedUpdater } from "resource:///modules/twotoned/TwoTonedUpdater.sys.mjs";
import { FIREFOX_PREFS } from "resource:///modules/twotoned/TwoTonedSync.sys.mjs";

export const DATA_TOPIC = "twotoned-data-changed";

const EXPORT_FORMAT = "TwoToned export";
const EXPORT_VERSION = 1;
const KDF_ITERATIONS = 600000;
const AAD = new TextEncoder().encode(`${EXPORT_FORMAT} ${EXPORT_VERSION}`);
export const MIN_PASSWORD_LENGTH = 8;
const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_STRING = 100000;
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "avif"];
const PREF_ACCOUNTS = "twotoned.accounts";
const PREF_RELAXED = "twotoned.sites.relaxed";
const PREF_FIXED = "twotoned.sites.fixed";

// Settings that belong to another entry below, or that TwoToned keeps for
// itself (versions, timestamps, the update feed), aren't part of "Your
// TwoToned settings". The update feed is never imported, so a file can't
// point updates somewhere else.
const OWNED_PREFS = [
  PREF_ACCOUNTS,
  PREF_RELAXED,
  PREF_FIXED,
  "twotoned.sites.synced",
  "twotoned.accounts.synced",
  SAFETY_PREFS.allowed,
  SAFETY_PREFS.dismissed,
  DARK_PREFS.off,
  NEWTAB_PREFS.pinned,
  NEWTAB_PREFS.blocked,
  NEWTAB_PREFS.image,
];
const INTERNAL_PREFS = [
  "twotoned.passwords.reminded",
  "twotoned.passwords.osAuth",
  "twotoned.ubo.setup",
  "twotoned.sync.localEdits",
  "twotoned.update.staleNoticed",
  "twotoned.history.trustedOnlySince",
  "twotoned.history.pending",
  "twotoned.ui.version",
  "twotoned.version",
  "twotoned.update.lastCheck",
  "twotoned.update.feedURL",
  // Never imported: an old or future date here would make updates fail.
  "twotoned.update.lastPublished",
  "twotoned.update.firefoxLatest",
  "twotoned.update.firefoxNoticed",
  "twotoned.burner.pending",
  "twotoned.defaultBrowser.asked",
  "twotoned.welcome.shown",
  "twotoned.sites.syncMerged",
  "twotoned.accounts.syncMerged",
  "twotoned.accounts.autoColorsCleared",
  "twotoned.toolbar.layout",
  // Notes for Lists: they belong with the lists, which are bookmarks.
  "twotoned.lists.meta",
];
const INTERNAL_PREFIXES = ["twotoned.windows.", "twotoned.bookmarks.", "twotoned.sitecheck.key.", "twotoned.claude."];

// Firefox settings that TwoToned Settings changes (FIREFOX_PREFS, from
// TwoTonedSync) go with the rest.

// ---- Helpers ----

export function isSettingPref(name) {
  if (FIREFOX_PREFS.includes(name)) {
    return true;
  }
  return (
    name.startsWith("twotoned.") &&
    !OWNED_PREFS.includes(name) &&
    !INTERNAL_PREFS.includes(name) &&
    !INTERNAL_PREFIXES.some(prefix => name.startsWith(prefix))
  );
}

function changedSettings() {
  let names = [...Services.prefs.getChildList("twotoned."), ...FIREFOX_PREFS];
  return [...new Set(names)].filter(name => isSettingPref(name) && Services.prefs.prefHasUserValue(name));
}

function readPref(name) {
  switch (Services.prefs.getPrefType(name)) {
    case Services.prefs.PREF_BOOL:
      return { t: "b", v: Services.prefs.getBoolPref(name) };
    case Services.prefs.PREF_INT:
      return { t: "i", v: Services.prefs.getIntPref(name) };
    case Services.prefs.PREF_STRING:
      return { t: "s", v: Services.prefs.getStringPref(name) };
  }
  return null;
}

/** Sets an imported setting if its type matches what TwoToned expects. */
function writePref(name, { t, v } = {}) {
  let type = Services.prefs.getPrefType(name);
  let wanted = { b: Services.prefs.PREF_BOOL, i: Services.prefs.PREF_INT, s: Services.prefs.PREF_STRING }[t];
  if (!wanted || (type != Services.prefs.PREF_INVALID && type != wanted)) {
    return false;
  }
  if (t == "b" && typeof v == "boolean") {
    Services.prefs.setBoolPref(name, v);
  } else if (t == "i" && Number.isInteger(v)) {
    Services.prefs.setIntPref(name, v);
  } else if (t == "s" && typeof v == "string" && v.length <= MAX_STRING) {
    Services.prefs.setStringPref(name, v);
  } else {
    return false;
  }
  return true;
}

function prefBytes(...names) {
  return names.reduce((sum, name) => {
    let pref = readPref(name);
    return sum + (pref && Services.prefs.prefHasUserValue(name) ? new TextEncoder().encode(String(pref.v)).length : 0);
  }, 0);
}

function readJSONPref(name, fallback) {
  try {
    let value = JSON.parse(Services.prefs.getStringPref(name, ""));
    return value && typeof value == "object" ? value : fallback;
  } catch {
    return fallback;
  }
}

function readListPref(name) {
  return Services.prefs
    .getStringPref(name, "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
}

/** A site name from an import file, or null if it isn't one. */
function cleanSite(value) {
  if (typeof value != "string" || value.length > 253) {
    return null;
  }
  let site = value.trim().toLowerCase();
  try {
    let uri = Services.io.newURI(`https://${site}/`);
    return uri.host == site && /^[a-z0-9.\-[\]:]+$/.test(site) ? site : null;
  } catch {
    return null;
  }
}

function cleanSites(list) {
  return Array.isArray(list) ? [...new Set(list.map(cleanSite).filter(Boolean))] : [];
}

/** Total size and newest change of a file or folder; null if it doesn't exist. */
async function pathInfo(path) {
  let stat;
  try {
    stat = await IOUtils.stat(path);
  } catch {
    return null;
  }
  if (stat.type != "directory") {
    return { size: stat.size, updated: stat.lastModified };
  }
  let total = { size: 0, updated: stat.lastModified };
  for (let child of await IOUtils.getChildren(path).catch(() => [])) {
    let info = await pathInfo(child);
    if (info) {
      total.size += info.size;
      total.updated = Math.max(total.updated, info.updated);
    }
  }
  return total;
}

async function filesInfo(paths) {
  let total = null;
  for (let path of paths) {
    let info = await pathInfo(path);
    if (info) {
      total ??= { size: 0, updated: 0 };
      total.size += info.size;
      total.updated = Math.max(total.updated, info.updated);
    }
  }
  return total;
}

function profilePath(...parts) {
  return PathUtils.join(PathUtils.profileDir, ...parts);
}

function plural(n, one, many = one + "s") {
  return `${n} ${n == 1 ? one : many}`;
}

// ---- The list ----

/**
 * Each entry: { id, kind, title, description, info(), clear(), confirm? }.
 * info() resolves { size, updated, count, summary } (any may be missing; a
 * null info means there's nothing saved). Entries that are yours also have
 * exportData() (null when there's nothing to export), importData(data) and
 * describe(data), which says what a file holds.
 */
export const DATA_ITEMS = [
  // ---- Yours ----
  {
    id: "notes",
    kind: "yours",
    title: "Site notes",
    description: "Your notes for each site.",
    confirm: "Delete all your site notes? They can't be brought back.",
    async info() {
      await TwoTonedNotes.load();
      let notes = TwoTonedNotes.list();
      if (!notes.length) {
        return null;
      }
      let file = await pathInfo(TwoTonedNotes.file);
      return {
        size: file?.size ?? 0,
        updated: notes[0]?.updated ?? file?.updated,
        summary: plural(notes.length, "note"),
      };
    },
    async clear() {
      await TwoTonedNotes.load();
      for (let { site } of TwoTonedNotes.list()) {
        TwoTonedNotes.remove(site);
      }
    },
    async exportData() {
      await TwoTonedNotes.load();
      let notes = TwoTonedNotes.list();
      return notes.length ? notes : null;
    },
    async importData(data) {
      await TwoTonedNotes.load();
      let count = 0;
      for (let note of Array.isArray(data) ? data : []) {
        let site = cleanSite(note?.site);
        if (!site || typeof note.text != "string" || !note.text.trim()) {
          continue;
        }
        // The newer note wins when both have one for the site.
        let mine = TwoTonedNotes.list().find(n => n.site == site);
        if (mine && mine.updated >= (Number(note.updated) || 0)) {
          continue;
        }
        TwoTonedNotes.set(site, note.text);
        count++;
      }
      return count;
    },
    describe: data => plural(Array.isArray(data) ? data.length : 0, "note"),
  },
  {
    id: "trusted",
    kind: "yours",
    title: "Trusted sites",
    description: "Sites whose logins and permissions are kept, and per-site clipboard choices.",
    confirm:
      "Forget every trusted site? Their cookies and logins will be deleted the next time TwoToned closes, " +
      "and their camera, mic and location permissions will expire.",
    async info() {
      let sites = TwoTonedSites.listExceptions();
      return sites.length ? { summary: plural(sites.length, "site") } : null;
    },
    async clear() {
      for (let { site } of TwoTonedSites.listExceptions()) {
        TwoTonedSites.forget(site);
      }
    },
    async exportData() {
      let sites = TwoTonedSites.listExceptions();
      return sites.length ? sites : null;
    },
    async importData(data) {
      let count = 0;
      for (let entry of Array.isArray(data) ? data : []) {
        let site = cleanSite(entry?.site);
        if (!site) {
          continue;
        }
        if (entry.keepCookies === true) {
          TwoTonedSites.setKeepCookies(site, true);
        }
        if (entry.keepPermissions === true) {
          TwoTonedSites.setKeepPermissions(site, true);
        }
        if (entry.clipboardQuiet === true) {
          TwoTonedSites.setClipboardQuiet(site, true);
        }
        if (entry.clearClipboard === true) {
          TwoTonedSites.setClearClipboard(site, true);
        }
        count++;
      }
      return count;
    },
    describe: data => plural(Array.isArray(data) ? data.length : 0, "site"),
  },
  {
    id: "lighter",
    kind: "yours",
    title: "Sites with lighter protection",
    description: "Sites where you relaxed fingerprinting protection or used Fix this page.",
    confirm: "Give every site full protection again?",
    async info() {
      let count = new Set([...TwoTonedSites.listRelaxed(), ...TwoTonedSites.listFixed()]).size;
      return count ? { size: prefBytes(PREF_RELAXED, PREF_FIXED), summary: plural(count, "site") } : null;
    },
    async clear() {
      for (let site of TwoTonedSites.listRelaxed()) {
        TwoTonedSites.setRelaxed(site, false);
      }
      for (let site of TwoTonedSites.listFixed()) {
        TwoTonedSites.setFixed(site, false);
      }
    },
    async exportData() {
      let relaxed = TwoTonedSites.listRelaxed();
      let fixed = TwoTonedSites.listFixed();
      return relaxed.length || fixed.length ? { relaxed, fixed } : null;
    },
    async importData(data) {
      let relaxed = cleanSites(data?.relaxed);
      let fixed = cleanSites(data?.fixed);
      relaxed.forEach(site => TwoTonedSites.setRelaxed(site, true));
      fixed.forEach(site => TwoTonedSites.setFixed(site, true));
      return new Set([...relaxed, ...fixed]).size;
    },
    describe: data => plural(new Set([...(data?.relaxed ?? []), ...(data?.fixed ?? [])]).size, "site"),
  },
  {
    id: "allowed",
    kind: "yours",
    title: "Sites you opened past a warning",
    description: "Warnings you chose to skip, for as long as you picked.",
    confirm: "Forget the warnings you skipped? Those sites will warn you again.",
    async info() {
      let count = TwoTonedSafety.listAllowed().length;
      return count ? { size: prefBytes(SAFETY_PREFS.allowed, SAFETY_PREFS.dismissed), summary: plural(count, "site") } : null;
    },
    async clear() {
      Services.prefs.setStringPref(SAFETY_PREFS.allowed, "{}");
      Services.prefs.setStringPref(SAFETY_PREFS.dismissed, "{}");
    },
    async exportData() {
      let allowed = readJSONPref(SAFETY_PREFS.allowed, {});
      let dismissed = readJSONPref(SAFETY_PREFS.dismissed, {});
      return TwoTonedSafety.listAllowed().length ? { allowed, dismissed } : null;
    },
    async importData(data) {
      let now = Date.now();
      let count = 0;
      for (let [key, pref] of [
        ["allowed", SAFETY_PREFS.allowed],
        ["dismissed", SAFETY_PREFS.dismissed],
      ]) {
        let mine = readJSONPref(pref, {});
        for (let [domain, expiry] of Object.entries(data?.[key] ?? {})) {
          domain = cleanSite(domain);
          if (domain && Number.isFinite(expiry) && expiry > now && !(mine[domain] >= expiry)) {
            mine[domain] = expiry;
            count++;
          }
        }
        Services.prefs.setStringPref(pref, JSON.stringify(mine));
      }
      return count;
    },
    describe(data) {
      let now = Date.now();
      let count = [data?.allowed, data?.dismissed]
        .flatMap(o => Object.values(o ?? {}))
        .filter(expiry => expiry > now).length;
      return plural(count, "site");
    },
  },
  {
    id: "accounts",
    kind: "yours",
    title: "Accounts",
    description: "Extra accounts you made for sites, with their names and colors. Exports don't include logins.",
    confirm: "Remove every extra account? You'll be signed out of them, and their cookies and site data are deleted.",
    async info() {
      let sites = TwoTonedAccounts.listAll();
      let count = sites.reduce((sum, s) => sum + s.accounts.length, 0);
      return count ? { size: prefBytes(PREF_ACCOUNTS), summary: `${plural(count, "account")} on ${plural(sites.length, "site")}` } : null;
    },
    async clear() {
      for (let { site, accounts } of TwoTonedAccounts.listAll()) {
        for (let { id } of accounts) {
          TwoTonedAccounts.remove(site, id);
        }
      }
    },
    async exportData() {
      let sites = TwoTonedAccounts.listAll().map(({ site, mainName, accounts }) => ({
        site,
        ...(mainName ? { mainName } : {}),
        accounts: accounts.map(({ name, color }) => ({ name, color })),
      }));
      return sites.length ? sites : null;
    },
    async importData(data) {
      let count = 0;
      for (let entry of Array.isArray(data) ? data : []) {
        let site = cleanSite(entry?.site);
        if (!site) {
          continue;
        }
        let names = new Set(TwoTonedAccounts.list(site).map(a => a.name));
        for (let account of Array.isArray(entry.accounts) ? entry.accounts.slice(0, 50) : []) {
          let name = typeof account?.name == "string" ? account.name.trim().slice(0, 40) : "";
          if (!name || names.has(name)) {
            continue;
          }
          let id = TwoTonedAccounts.add(site);
          TwoTonedAccounts.rename(site, id, name);
          if (typeof account.color == "string") {
            TwoTonedAccounts.setColor(site, id, account.color);
          }
          names.add(name);
          count++;
        }
        // The name you gave the main account, if the site has accounts now.
        if (typeof entry.mainName == "string" && entry.mainName.trim()) {
          TwoTonedAccounts.rename(site, 0, entry.mainName);
        }
      }
      return count;
    },
    describe: data =>
      plural(Array.isArray(data) ? data.reduce((sum, s) => sum + (s.accounts?.length ?? 0), 0) : 0, "account"),
  },
  {
    id: "darkOff",
    kind: "yours",
    title: "Sites in their own colors",
    description: "Sites where you turned dark websites off.",
    confirm: "Turn dark websites back on for every site?",
    async info() {
      let count = TwoTonedDark.listOff().length;
      return count ? { size: prefBytes(DARK_PREFS.off), summary: plural(count, "site") } : null;
    },
    async clear() {
      Services.prefs.setStringPref(DARK_PREFS.off, "");
    },
    async exportData() {
      let sites = TwoTonedDark.listOff();
      return sites.length ? sites : null;
    },
    async importData(data) {
      let sites = cleanSites(data);
      let merged = [...new Set([...readListPref(DARK_PREFS.off), ...sites])].sort();
      Services.prefs.setStringPref(DARK_PREFS.off, merged.join(","));
      return sites.length;
    },
    describe: data => plural(Array.isArray(data) ? data.length : 0, "site"),
  },
  {
    id: "newtab",
    kind: "yours",
    title: "New tab page",
    description: "Your shortcuts, the most visited sites you removed, and your background image.",
    confirm: "Delete your new tab shortcuts, the sites you removed, and your background image?",
    async info() {
      let pinned = TwoTonedNewTab.pinned.length;
      let blocked = TwoTonedNewTab.blockedCount;
      let image = TwoTonedNewTab.imagePath ? await pathInfo(TwoTonedNewTab.imagePath) : null;
      if (!pinned && !blocked && !image) {
        return null;
      }
      let parts = [plural(pinned, "shortcut")];
      if (blocked) {
        parts.push(`${blocked} removed`);
      }
      if (image) {
        parts.push("an image");
      }
      return {
        size: prefBytes(NEWTAB_PREFS.pinned, NEWTAB_PREFS.blocked) + (image?.size ?? 0),
        updated: image?.updated,
        summary: parts.join(", "),
      };
    },
    async clear() {
      Services.prefs.setStringPref(NEWTAB_PREFS.pinned, "[]");
      Services.prefs.setStringPref(NEWTAB_PREFS.blocked, "[]");
      await TwoTonedNewTab.removeImage();
    },
    async exportData() {
      let data = {
        pinned: TwoTonedNewTab.pinned,
        blocked: readJSONPref(NEWTAB_PREFS.blocked, []),
      };
      let path = TwoTonedNewTab.imagePath;
      if (path) {
        try {
          let bytes = await IOUtils.read(path);
          data.image = {
            ext: path.split(".").pop().toLowerCase(),
            data: ChromeUtils.base64URLEncode(bytes, { pad: false }),
          };
        } catch {}
      }
      return data.pinned.length || data.blocked.length || data.image ? data : null;
    },
    async importData(data) {
      let count = 0;
      for (let item of Array.isArray(data?.pinned) ? data.pinned.slice(0, MAX_SHORTCUTS) : []) {
        if (typeof item?.url == "string" && TwoTonedNewTab.addPinned(item.title, item.url)) {
          count++;
        }
      }
      let blocked = Array.isArray(data?.blocked) ? data.blocked.filter(s => typeof s == "string" && s.length < 300) : [];
      if (blocked.length) {
        let mine = readJSONPref(NEWTAB_PREFS.blocked, []);
        Services.prefs.setStringPref(NEWTAB_PREFS.blocked, JSON.stringify([...new Set([...mine, ...blocked])]));
        count += blocked.length;
      }
      let image = data?.image;
      if (image && IMAGE_EXTENSIONS.includes(image.ext) && typeof image.data == "string") {
        let bytes = ChromeUtils.base64URLDecode(image.data, { padding: "ignore" });
        if (bytes.byteLength && bytes.byteLength <= MAX_IMAGE_BYTES) {
          let temp = PathUtils.join(PathUtils.tempDir, `twotoned-import-${Date.now()}.${image.ext}`);
          try {
            await IOUtils.write(temp, new Uint8Array(bytes));
            await TwoTonedNewTab.setImage(temp);
            count++;
          } finally {
            await IOUtils.remove(temp, { ignoreAbsent: true });
          }
        }
      }
      Services.obs.notifyObservers(null, NEWTAB_TOPIC);
      return count;
    },
    describe(data) {
      let parts = [plural(data?.pinned?.length ?? 0, "shortcut")];
      if (data?.blocked?.length) {
        parts.push(`${data.blocked.length} removed`);
      }
      if (data?.image) {
        parts.push("an image");
      }
      return parts.join(", ");
    },
  },
  {
    id: "keys",
    kind: "yours",
    title: "Site check keys",
    description: "The keys you added for Google Safe Browsing, VirusTotal or URLhaus.",
    confirm: "Delete your site check keys? Site checks stop until you add a key again.",
    async info() {
      let count = SERVICES.filter(s => TwoTonedSiteCheck.key(s.id)).length;
      return count ? { summary: plural(count, "key") } : null;
    },
    async clear() {
      SERVICES.forEach(s => TwoTonedSiteCheck.setKey(s.id, ""));
    },
    async exportData() {
      let keys = Object.fromEntries(SERVICES.map(s => [s.id, TwoTonedSiteCheck.key(s.id)]).filter(([, key]) => key));
      return Object.keys(keys).length ? keys : null;
    },
    async importData(data) {
      let count = 0;
      for (let { id } of SERVICES) {
        let key = data?.[id];
        if (typeof key == "string" && /^[\w.\-:]{8,200}$/.test(key.trim())) {
          TwoTonedSiteCheck.setKey(id, key);
          count++;
        }
      }
      return count;
    },
    describe: data => plural(Object.keys(data ?? {}).length, "key"),
  },
  {
    id: "settings",
    kind: "yours",
    title: "Your TwoToned settings",
    description: "Everything you changed on this page, including shortcuts and the TwoToned menu.",
    confirm: "Put every TwoToned setting back to how it came? Your notes, sites and accounts aren't touched.",
    clearLabel: "Reset",
    async info() {
      let names = changedSettings();
      return names.length ? { size: prefBytes(...names), summary: plural(names.length, "setting") } : null;
    },
    async clear() {
      changedSettings().forEach(name => Services.prefs.clearUserPref(name));
    },
    async exportData() {
      let names = changedSettings();
      return names.length ? Object.fromEntries(names.map(name => [name, readPref(name)])) : null;
    },
    async importData(data) {
      let count = 0;
      for (let [name, value] of Object.entries(data ?? {})) {
        if (typeof name == "string" && isSettingPref(name) && writePref(name, value)) {
          count++;
        }
      }
      return count;
    },
    describe: data => plural(Object.keys(data ?? {}).length, "setting"),
  },

  // ---- Downloaded or worked out ----
  {
    id: "safetyLists",
    kind: "cache",
    title: "Dangerous sites lists",
    description: "Checked for updates every hour or few. Deleting downloads them again now.",
    clearLabel: "Download again",
    async info() {
      let files = await IOUtils.getChildren(TwoTonedSafety.dir).catch(() => []);
      return filesInfo(files.filter(path => path.endsWith(".bin") || PathUtils.filename(path) == "lists.json"));
    },
    clear: () => TwoTonedSafety.redownload(),
  },
  {
    id: "domainAge",
    kind: "cache",
    title: "Site age lookups",
    description: "When sites you visited were registered, kept for 30 days so they're asked only once.",
    async info() {
      return filesInfo(["domain-age.json", "rdap-bootstrap.json"].map(name => PathUtils.join(TwoTonedSafety.dir, name)));
    },
    clear: () => TwoTonedDomainAge.forget(),
  },
  {
    id: "siteChecks",
    kind: "cache",
    title: "Site check results",
    description: "Results from your site check keys, so a site isn't checked again for a while.",
    async info() {
      return filesInfo([PathUtils.join(TwoTonedSafety.dir, "site-checks.json")]);
    },
    async clear() {
      TwoTonedSiteCheck.forget();
    },
  },
  {
    id: "rates",
    kind: "cache",
    title: "Exchange rates",
    description: "Today's rates for currency sums in the search box.",
    async info() {
      return filesInfo([profilePath("exchange-rates.json")]);
    },
    clear: () => TwoTonedSpotlight.forgetRates(),
  },
  {
    id: "updateDownloads",
    kind: "cache",
    title: "Update downloads",
    description: "Updates being downloaded or waiting to install.",
    async info() {
      return filesInfo([TwoTonedUpdater.updatesDir]);
    },
    async clear() {
      if (["downloading", "installing"].includes(TwoTonedUpdater.state?.status)) {
        throw new Error("An update is being installed. Try again when it's done.");
      }
      await IOUtils.remove(TwoTonedUpdater.updatesDir, { recursive: true, ignoreAbsent: true });
    },
  },
  {
    id: "updateBackup",
    kind: "cache",
    title: "Backup from the last update",
    description:
      "The app and your data from before the last update, for Roll back, without cookies, saved passwords, " +
      "open tabs or website data. Deleted on its own two weeks after the update. Deleting it means you can't roll back.",
    confirm: "Delete the backup? You won't be able to roll back the last update.",
    async info() {
      return filesInfo([TwoTonedUpdater.backupsDir]);
    },
    async clear() {
      await IOUtils.remove(TwoTonedUpdater.backupsDir, { recursive: true, ignoreAbsent: true });
    },
  },
];

export const EXPORT_ITEMS = DATA_ITEMS.filter(item => item.kind == "yours");

// ---- Export and import ----

export class ImportError extends Error {
  constructor(message, { wrongPassword = false } = {}) {
    super(message);
    this.wrongPassword = wrongPassword;
  }
}

async function deriveKey(password, salt, iterations) {
  let base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

const b64 = bytes => ChromeUtils.base64URLEncode(bytes, { pad: false });
const unb64 = text => new Uint8Array(ChromeUtils.base64URLDecode(text, { padding: "ignore" }));

export const TwoTonedData = {
  DATA_ITEMS,
  EXPORT_ITEMS,

  /** For Settings: every entry with its info (null when nothing is saved). */
  async list() {
    return Promise.all(
      DATA_ITEMS.map(async item => {
        let info = null;
        try {
          info = await item.info();
        } catch (e) {
          console.error(`TwoToned: couldn't read saved data for ${item.id}`, e);
        }
        return { item, info };
      })
    );
  },

  async clear(id) {
    let item = DATA_ITEMS.find(i => i.id == id);
    try {
      await item.clear();
    } finally {
      Services.obs.notifyObservers(null, DATA_TOPIC);
    }
  },

  /** Which of your data has something to export: [{ item, info }]. */
  async exportable() {
    return (await this.list()).filter(({ item, info }) => item.kind == "yours" && info);
  },

  /** Writes the chosen entries to path, encrypted with password. Returns the ids written. */
  async exportTo(path, password, ids) {
    if (typeof password != "string" || password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    let items = {};
    for (let item of EXPORT_ITEMS) {
      if (ids.includes(item.id)) {
        let data = await item.exportData();
        if (data != null) {
          items[item.id] = data;
        }
      }
    }
    if (!Object.keys(items).length) {
      throw new Error("There's nothing to export.");
    }
    let payload = new TextEncoder().encode(
      JSON.stringify({ version: EXPORT_VERSION, created: Date.now(), app: TwoTonedUpdater.currentVersion, items })
    );
    let salt = crypto.getRandomValues(new Uint8Array(16));
    let iv = crypto.getRandomValues(new Uint8Array(12));
    let key = await deriveKey(password, salt, KDF_ITERATIONS);
    let sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, payload));
    let file = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      kdf: { name: "PBKDF2", hash: "SHA-256", iterations: KDF_ITERATIONS, salt: b64(salt) },
      cipher: { name: "AES-GCM", iv: b64(iv) },
      data: b64(sealed),
    };
    await IOUtils.writeUTF8(path, JSON.stringify(file), { tmpPath: path + ".tmp" });
    return Object.keys(items);
  },

  /**
   * Opens an export file. Resolves { created, app, items, contents } where
   * contents is [{ id, title, summary }] for the entries it holds.
   */
  async open(path, password) {
    let stat = await IOUtils.stat(path).catch(() => null);
    if (!stat || stat.size > MAX_IMPORT_BYTES) {
      throw new ImportError("That isn't a TwoToned export file.");
    }
    let file;
    try {
      file = JSON.parse(await IOUtils.readUTF8(path));
    } catch {
      throw new ImportError("That isn't a TwoToned export file.");
    }
    if (file?.format != EXPORT_FORMAT || typeof file.data != "string") {
      throw new ImportError("That isn't a TwoToned export file.");
    }
    if (file.version > EXPORT_VERSION) {
      throw new ImportError("This file is from a newer TwoToned. Update TwoToned, then import it.");
    }
    let iterations = file.kdf?.iterations;
    if (file.kdf?.name != "PBKDF2" || !Number.isInteger(iterations) || iterations < 100000 || iterations > 10000000) {
      throw new ImportError("That isn't a TwoToned export file.");
    }
    let payload;
    try {
      let key = await deriveKey(password, unb64(file.kdf.salt), iterations);
      payload = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unb64(file.cipher.iv), additionalData: AAD },
        key,
        unb64(file.data)
      );
    } catch {
      throw new ImportError("That password doesn't open this file.", { wrongPassword: true });
    }
    let data;
    try {
      data = JSON.parse(new TextDecoder().decode(payload));
    } catch {
      throw new ImportError("The file is damaged.");
    }
    let items = data?.items && typeof data.items == "object" ? data.items : {};
    let contents = EXPORT_ITEMS.filter(item => item.id in items).map(item => ({
      id: item.id,
      title: item.title,
      summary: item.describe(items[item.id]),
    }));
    return { created: data.created, app: data.app, items, contents };
  },

  /** Adds the chosen entries from an opened file. Returns { id: count }. */
  async importItems(items, ids) {
    let results = {};
    try {
      for (let item of EXPORT_ITEMS) {
        if (ids.includes(item.id) && item.id in items) {
          try {
            results[item.id] = await item.importData(items[item.id]);
          } catch (e) {
            console.error(`TwoToned: couldn't import ${item.id}`, e);
            results[item.id] = 0;
          }
        }
      }
    } finally {
      Services.obs.notifyObservers(null, DATA_TOPIC);
    }
    return results;
  },
};

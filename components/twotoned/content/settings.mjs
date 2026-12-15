/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  BASE_PRESETS,
  DEFAULTS,
  PREFS,
  sanitizeColor,
  textOn,
} from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";

// A plain import would give this page its own copy of the updater. Use the
// browser's shared one, so the page shows the same state as the infobar.
const { BACKUP_DAYS, STALE_DAYS, TwoTonedUpdater, UPDATE_PREFS, UPDATE_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedUpdater.sys.mjs"
);
const { TwoTonedFonts, FONT_PREFS, cleanFontName } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedFonts.sys.mjs"
);
const { TwoTonedAccounts, ACCOUNTS_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedAccounts.sys.mjs"
);
const { TwoTonedPasswords, MANAGERS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedPasswords.sys.mjs"
);
const { TwoTonedDNS, DNS_PREFS, PROVIDERS, isValidDoHURL, isValidNextDNSID } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedDNS.sys.mjs"
);
const { TwoTonedDark, DARK_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedDark.sys.mjs"
);
const { TwoTonedSites, SITES_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSites.sys.mjs"
);
const { TwoTonedMaxSafety, MAX_SAFETY_PREFS, MAX_SAFETY_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedMaxSafety.sys.mjs"
);
const { TwoTonedSafety, SAFETY_PREFS, SAFETY_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSafety.sys.mjs"
);
const { TwoTonedNotes, NOTES_PREFS, NOTES_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedNotes.sys.mjs"
);
const { TwoTonedSiteCheck, SERVICES, SITECHECK_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSiteCheck.sys.mjs"
);
const { TwoTonedStartPages } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedStartPages.sys.mjs"
);
const { TwoTonedSpotlight, SEARCH_PREFS, SEARCH_RESULT_TYPES } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSpotlight.sys.mjs"
);
const { SHORTCUTS, SHORTCUT_SECTIONS, TwoTonedShortcuts, formatShortcut, shortcutFromEvent } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs"
);
const { TwoTonedNewTab, NEWTAB_PREFS, NEWTAB_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedNewTab.sys.mjs"
);
const { MENU_PREFS, menuItems } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSiteMenu.sys.mjs"
);
const { UIState } = ChromeUtils.importESModule("resource://services-sync/UIState.sys.mjs");
const { TwoTonedData, DATA_TOPIC, MIN_PASSWORD_LENGTH } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedData.sys.mjs"
);
const { TwoTonedClaude, CLAUDE_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedClaude.sys.mjs"
);
const { TwoTonedClaudeSites } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedClaudeSites.sys.mjs"
);
const { SYNC_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSync.sys.mjs"
);
const { TwoTonedLock, LOCK_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedLock.sys.mjs"
);
const { TwoTonedBurner, BURNER_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedBurner.sys.mjs"
);


const TRR_ON = 3; // DNS over HTTPS only
const TRR_OFF = 5; // off by choice

const { TwoTonedTabSleep, SLEEP_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedTabSleep.sys.mjs"
);
const { POPOUT_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedPopOut.sys.mjs"
);
const { sleptMessage } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedUI.sys.mjs"
);

import { PRESETS, buildSwatches, getColor, serviceRow } from "chrome://browser/content/twotoned/widgets.mjs";
const { TwoTonedVPN, VPN_PREF, VPN_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedVPN.sys.mjs"
);

const $ = selector => document.querySelector(selector);



function bindSegmented(attr, getValue, setValue) {
  let buttons = document.querySelectorAll(`[data-${attr}]`);
  for (let button of buttons) {
    button.addEventListener("click", () => setValue(button.dataset[attr]));
  }
  return () => {
    let value = getValue();
    for (let button of buttons) {
      button.setAttribute("aria-checked", button.dataset[attr] == value);
    }
  };
}

function bindSwitch(id, read, write) {
  let input = $(`#${id}`);
  input.addEventListener("change", () => write(input.checked));
  return () => {
    input.checked = read();
  };
}

function formatDate(seconds) {
  return new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** Maximum safety: Off or Everywhere, its two extra switches, and restarting to apply it. */
function initMaxSafety() {
  let update = [
    bindChoice(
      "max-safety",
      () => Services.prefs.getStringPref(MAX_SAFETY_PREFS.mode, "off"),
      value => Services.prefs.setStringPref(MAX_SAFETY_PREFS.mode, value)
    ),
    bindSwitch(
      "max-safety-wasm",
      () => Services.prefs.getBoolPref(MAX_SAFETY_PREFS.wasm, true),
      on => Services.prefs.setBoolPref(MAX_SAFETY_PREFS.wasm, on)
    ),
    bindSwitch(
      "max-safety-fonts",
      () => Services.prefs.getBoolPref(MAX_SAFETY_PREFS.fonts, false),
      on => Services.prefs.setBoolPref(MAX_SAFETY_PREFS.fonts, on)
    ),
  ];
  let render = () => {
    update.forEach(fn => fn());
    setDependent("max-safety-wasm", TwoTonedMaxSafety.on);
    setDependent("max-safety-fonts", TwoTonedMaxSafety.on);
    $("#max-safety-restart").hidden = !TwoTonedMaxSafety.needsRestart;
  };
  $("#max-safety-restart-now").addEventListener("click", () => {
    let cancel = Cc["@mozilla.org/supports-PRBool;1"].createInstance(Ci.nsISupportsPRBool);
    Services.obs.notifyObservers(cancel, "quit-application-requested", "restart");
    if (!cancel.data) {
      Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart);
    }
  });
  let observer = { observe: render };
  Services.obs.addObserver(observer, MAX_SAFETY_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, MAX_SAFETY_TOPIC));
  render();
}

/** Password guidance: which manager, Primary Password, and saved passwords. */
function initPasswords() {
  let win = () => window.browsingContext.topChromeWindow;
  let choice = $("#password-choice");
  choice.addEventListener("change", () => (TwoTonedPasswords.choice = choice.value));
  $("#password-managers").replaceChildren(
    ...MANAGERS.map(manager => {
      let li = document.createElement("li");
      let a = document.createElement("a");
      a.href = manager.url;
      a.textContent = manager.name;
      a.addEventListener("click", event => {
        event.preventDefault();
        win().openTrustedLinkIn(manager.url, "tab");
      });
      li.append(a);
      return li;
    })
  );
  $("#primary-set").addEventListener("click", () => {
    TwoTonedPasswords.setPrimaryPassword(win());
    refreshCounts();
  });
  $("#passwords-open").addEventListener("click", () => TwoTonedPasswords.openSavedPasswords(win()));

  let refreshCounts = async () => {
    let count = await TwoTonedPasswords.savedCount();
    let set = TwoTonedPasswords.primaryPasswordSet;
    let separate = TwoTonedPasswords.choice == "separate";
    $("#primary-status").textContent = set
      ? "Set. Saved passwords can't be read without it."
      : "Not set. Without one, a program on this computer could read your saved passwords.";
    $("#primary-set").textContent = set ? "Change Primary Password" : "Set a Primary Password";
    $("#passwords-primary").hidden = separate && !count;
    let saved =
      count == 0 ? "None saved in TwoToned." : count == 1 ? "1 saved in TwoToned." : `${count} saved in TwoToned.`;
    $("#passwords-count").textContent = TwoTonedPasswords.osAuthEnabled
      ? `${saved} Seeing or copying them asks for your computer's password first.`
      : saved;
    let move = $("#passwords-move");
    move.hidden = !(separate && count);
    move.textContent =
      "To move the passwords saved in TwoToned: open saved passwords, use the ••• menu › Export passwords, " +
      "import the file into your manager, then delete the file (it isn't encrypted). Then use ••• › " +
      "Remove all passwords.";
  };

  return () => {
    choice.value = TwoTonedPasswords.choice;
    $("#passwords-separate").hidden = TwoTonedPasswords.choice != "separate";
    refreshCounts();
  };
}

/** The DNS provider choice, its NextDNS ID or custom address, and why DNS may be off. */
function initDNSProvider() {
  let select = $("#dns-provider");
  let row = $("#dns-entry-row");
  let entry = $("#dns-entry");
  let status = $("#dns-entry-status");
  let policy = $("#dns-provider-policy");
  policy.addEventListener("click", event => {
    event.preventDefault();
    window.browsingContext.topChromeWindow.openTrustedLinkIn(event.currentTarget.href, "tab");
  });
  select.addEventListener("change", () => {
    status.textContent = "";
    Services.prefs.setStringPref(DNS_PREFS.provider, select.value);
  });
  $("#dns-entry-form").addEventListener("submit", event => {
    event.preventDefault();
    let value = entry.value.trim();
    if (select.value == "nextdns") {
      if (!isValidNextDNSID(value)) {
        status.textContent = "That isn't a NextDNS configuration ID. It's six letters and numbers, shown on my.nextdns.io.";
        return;
      }
      Services.prefs.setStringPref(DNS_PREFS.nextdns, value.toLowerCase());
    } else {
      if (!isValidDoHURL(value)) {
        status.textContent = "Enter a DNS over HTTPS address starting with https://, like https://dns.example.com/dns-query.";
        return;
      }
      Services.prefs.setStringPref(DNS_PREFS.custom, value);
    }
    status.textContent = "Saved.";
  });

  return () => {
    let provider = TwoTonedDNS.provider;
    let info = PROVIDERS[provider];
    select.value = provider;
    $("#dns-provider-about").textContent = info.about;
    policy.hidden = !info.policy;
    if (info.policy) {
      policy.href = info.policy;
    }
    let needsEntry = provider == "nextdns" || provider == "custom";
    row.hidden = !needsEntry;
    if (needsEntry) {
      let nextdns = provider == "nextdns";
      entry.placeholder = nextdns ? "Configuration ID, like abc123" : "https://dns.example.com/dns-query";
      entry.setAttribute("aria-label", nextdns ? "NextDNS configuration ID" : "DNS over HTTPS address");
      if (document.activeElement != entry) {
        entry.value = Services.prefs.getStringPref(nextdns ? DNS_PREFS.nextdns : DNS_PREFS.custom, "");
      }
      if (TwoTonedDNS.current().fellBack && !status.textContent) {
        status.textContent = nextdns
          ? "Add your configuration ID. Until then, Quad9 is used."
          : "Add the address. Until then, Quad9 is used.";
      }
    }
    $("#dns-parental").hidden = !TwoTonedDNS.parentalControls();
  };
}

function initUpdates() {
  $("#current-version").textContent = TwoTonedUpdater.currentVersion;
  let status = $("#update-status");
  let install = $("#install-update");
  let check = $("#check-updates");
  let rollback = $("#rollback");
  let rollbackStatus = $("#rollback-status");
  $("#releases-link").addEventListener("click", event => {
    event.preventDefault();
    window.browsingContext.topChromeWindow.openTrustedLinkIn(event.currentTarget.href, "tab");
  });

  let render = () => {
    let state = TwoTonedUpdater.state;
    let last = Services.prefs.getIntPref(UPDATE_PREFS.lastCheck, 0);
    let lastText = last ? `Last checked: ${formatDate(last)}` : "Not checked yet.";
    let busy = ["checking", "downloading", "installing"].includes(state.status);
    check.disabled = busy;
    install.hidden = !["available", "downloading", "installing"].includes(state.status);
    install.disabled = busy;
    status.textContent =
      {
        checking: "Checking for updates…",
        uptodate: `You have the latest version. ${lastText}`,
        available: `TwoToned ${state.manifest?.version} is available. Your data and settings are kept, and a backup is made first.`,
        downloading: `Downloading TwoToned ${state.manifest?.version}…`,
        installing: "Installing. TwoToned will restart in a moment.",
        error: `The update check didn't work: ${state.error}`,
      }[state.status] ?? lastText;

    // Behind Firefox's security fixes, or not able to check for a while.
    let notice = $("#update-notice");
    let behind = TwoTonedUpdater.firefoxBehind;
    let stale = TwoTonedUpdater.staleDays;
    let updateReady = ["available", "downloading", "installing"].includes(state.status);
    if (behind && !updateReady) {
      notice.textContent =
        `Firefox ${behind.latest} is out with security fixes, and this TwoToned is built on Firefox ` +
        `${Services.appinfo.version}. A TwoToned update with those fixes usually follows within a few days: ` +
        "TwoToned will offer it here, or you can watch the releases page below.";
    } else if (stale) {
      notice.textContent =
        `TwoToned hasn't been able to check for updates in ${stale} days (more than ${STALE_DAYS}). ` +
        "Click Check now, or look at the releases page below for a newer version.";
    }
    notice.hidden = !((behind && !updateReady) || stale);
  };

  let renderRollback = async () => {
    let info = await TwoTonedUpdater.getRollbackInfo();
    rollback.disabled = !info;
    if (info) {
      rollbackStatus.textContent =
        `Go back to TwoToned ${info.version}, as it was on ${new Date(info.date).toLocaleDateString()}. ` +
        "New history, bookmarks and settings since then are lost. Saved passwords, cookies, " +
        "open tabs and website data are kept as they are now.";
    }
  };

  check.addEventListener("click", () => TwoTonedUpdater.check());
  install.addEventListener("click", () => TwoTonedUpdater.installAndRestart());
  rollback.addEventListener("click", async () => {
    let info = await TwoTonedUpdater.getRollbackInfo();
    if (
      info &&
      window.confirm(
        `Roll back to TwoToned ${info.version}?\n\n` +
          "TwoToned will restart. Your data goes back to how it was before the update, " +
          "so history, bookmarks and settings since then are lost. Saved passwords, cookies, " +
          "open tabs and website data are kept as they are now. " +
          "The newer version is kept in the Backups folder for " + BACKUP_DAYS + " days."
      )
    ) {
      TwoTonedUpdater.rollbackAndRestart();
    }
  });

  let observer = { observe: render };
  Services.obs.addObserver(observer, UPDATE_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, UPDATE_TOPIC));
  render();
  renderRollback();
}

function initSafety() {
  let enabled = $("#safety-enabled");
  let status = $("#safety-list-status");
  let update = $("#safety-update");

  enabled.addEventListener("change", () =>
    Services.prefs.setBoolPref(SAFETY_PREFS.enabled, enabled.checked)
  );
  let lookalike = $("#safety-lookalike");
  let newDomains = $("#safety-new-domains");
  lookalike.addEventListener("change", () =>
    Services.prefs.setBoolPref(SAFETY_PREFS.lookalike, lookalike.checked)
  );
  newDomains.addEventListener("change", () =>
    Services.prefs.setBoolPref(SAFETY_PREFS.newDomains, newDomains.checked)
  );
  let downloads = $("#safety-downloads");
  downloads.addEventListener("change", () =>
    Services.prefs.setBoolPref(SAFETY_PREFS.downloads, downloads.checked)
  );
  update.addEventListener("click", () => TwoTonedSafety.maybeUpdate(true));

  let render = () => {
    enabled.checked = TwoTonedSafety.enabled;
    lookalike.checked = TwoTonedSafety.lookalikeEnabled;
    newDomains.checked = TwoTonedSafety.newDomainsEnabled;
    downloads.checked = Services.prefs.getBoolPref(SAFETY_PREFS.downloads, true);
    update.disabled = !TwoTonedSafety.enabled || TwoTonedSafety.updating;
    let lists = TwoTonedSafety.listInfo();
    let loaded = lists.filter(list => list.loaded);
    let total = loaded.reduce((sum, list) => sum + list.count, 0);
    let checked = Math.max(0, ...lists.map(list => list.checked ?? 0));
    let parts = [];
    if (TwoTonedSafety.updating) {
      parts.push("Updating…");
    } else if (loaded.length) {
      parts.push(`${total.toLocaleString()} dangerous domains from ${lists.map(list => list.name).join(", ")}`);
    } else {
      parts.push("Not downloaded yet");
    }
    if (checked) {
      parts.push(`up to date as of ${formatDate(checked / 1000)}`);
    }
    if (
      !TwoTonedSafety.updating &&
      lists.some(list => list.failed && !(list.updated > list.failed))
    ) {
      parts.push("the last update of a list didn't work, TwoToned will try again");
    }
    status.textContent = parts.join(" · ");
    $("#safebrowsing-line").textContent = TwoTonedSiteCheck.safeBrowsing
      ? "Phishing protection: Google Safe Browsing (with your key) and TwoToned's lists."
      : TwoTonedSafety.enabled
        ? "Phishing protection: TwoToned's lists only. Add a Google key below for Safe Browsing, which catches more."
        : "Phishing protection is off.";

    $("#safety-allowed-list").replaceChildren(
      ...TwoTonedSafety.listAllowed().map(({ domain, expiry, kind }) => {
        let tags = document.createElement("span");
        tags.className = "toggles";
        tags.append(
          tag(kind == "listed" ? "Dangerous" : "Lookalike or new"),
          tag(`Until ${new Date(expiry).toLocaleDateString()}`)
        );
        return siteRow(domain, tags, () => TwoTonedSafety.disallow(domain, kind), "Warn again");
      })
    );
  };

  let observer = { observe: render };
  Services.obs.addObserver(observer, SAFETY_TOPIC);
  Services.obs.addObserver(observer, SITECHECK_TOPIC); // Safe Browsing follows the Google key
  Services.prefs.addObserver("browser.safebrowsing.phishing.enabled", observer);
  window.addEventListener("unload", () => {
    Services.obs.removeObserver(observer, SAFETY_TOPIC);
    Services.obs.removeObserver(observer, SITECHECK_TOPIC);
    Services.prefs.removeObserver("browser.safebrowsing.phishing.enabled", observer);
  });
  render();
}

function initNotes() {
  let showShortcut = () => {
    let value = TwoTonedShortcuts.get("notes");
    $("#notes-shortcut").textContent = value
      ? formatShortcut(value)
      : "a shortcut you set in Settings › Shortcuts";
  };
  showShortcut();
  Services.prefs.addObserver(SHORTCUTS.notes.pref, showShortcut);
  window.addEventListener("unload", () => Services.prefs.removeObserver(SHORTCUTS.notes.pref, showShortcut));
  let render = () => {
    $("#notes-list").replaceChildren(
      ...TwoTonedNotes.list().map(({ site, text }) => {
        let preview = document.createElement("span");
        preview.className = "tag note-preview";
        preview.textContent = text.trim().split("\n")[0].slice(0, 80);
        return siteRow(site, preview, () => {
          if (window.confirm(`Delete your note for ${site}?`)) {
            TwoTonedNotes.remove(site);
          }
        }, "Delete");
      })
    );
  };
  let observer = { observe: render };
  Services.obs.addObserver(observer, NOTES_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, NOTES_TOPIC));
  TwoTonedNotes.load().then(render);
}

/** One service in "Site checks with your own keys": key field and how to get one. */

function initSiteCheck() {
  $("#sitecheck-services").replaceChildren(...SERVICES.map(serviceRow));
  let forget = $("#sitecheck-forget");
  forget.addEventListener("click", () => TwoTonedSiteCheck.forget());
  let render = () => {
    let count = TwoTonedSiteCheck.passedCount;
    $("#sitecheck-count").textContent = TwoTonedSiteCheck.enabled
      ? `${count.toLocaleString()} ${count == 1 ? "site" : "sites"} won't be checked again until their 30 days are up.`
      : "Add a key above to turn site checks on.";
    forget.disabled = !count;
  };
  let observer = { observe: render };
  Services.obs.addObserver(observer, SITECHECK_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, SITECHECK_TOPIC));
  render();
}

const CLEAR_AFTER_PREF = "twotoned.clipboard.clearAfterSeconds";

function siteRow(site, extra, onRemove, removeLabel = "Remove") {
  let li = document.createElement("li");
  let name = document.createElement("span");
  name.className = "site";
  name.textContent = site;
  li.append(name);
  if (extra) {
    li.append(extra);
  }
  let remove = document.createElement("button");
  remove.type = "button";
  remove.className = "button";
  remove.textContent = removeLabel;
  remove.setAttribute("aria-label", `${removeLabel}: ${site}`);
  remove.addEventListener("click", onRemove);
  li.append(remove);
  return li;
}

function tag(text) {
  let span = document.createElement("span");
  span.className = "tag";
  span.textContent = text;
  return span;
}

function siteToggles(entry) {
  let box = document.createElement("span");
  box.className = "toggles";
  let add = (text, checked, onChange, { disabled = false, title = "" } = {}) => {
    let label = document.createElement("label");
    let input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.disabled = disabled;
    label.title = title;
    input.addEventListener("change", () => onChange(input.checked));
    label.append(input, text);
    box.append(label);
  };
  add("Keep cookies", entry.keepCookies, on => TwoTonedSites.setKeepCookies(entry.site, on));
  add("Keep permissions", entry.keepPermissions, on =>
    TwoTonedSites.setKeepPermissions(entry.site, on)
  );
  let clearing = Services.prefs.getIntPref(CLEAR_AFTER_PREF, 0) > 0;
  add(
    "Clear copied text",
    entry.clearClipboard,
    on => TwoTonedSites.setClearClipboard(entry.site, on),
    {
      disabled: !clearing,
      title: clearing
        ? "Clear the clipboard after copying from this site, like other sites"
        : "Clipboard clearing is off (Clipboard and permissions, above)",
    }
  );
  return box;
}

function initSites() {
  let render = () => {
    let exceptions = TwoTonedSites.listExceptions();
    $("#trusted-list").replaceChildren(
      ...exceptions
        .filter(e => e.keepCookies || e.keepPermissions)
        .map(entry =>
          siteRow(entry.site, siteToggles(entry), () => TwoTonedSites.forget(entry.site))
        )
    );
    $("#quiet-list").replaceChildren(
      ...exceptions
        .filter(e => e.clipboardQuiet)
        .map(entry =>
          siteRow(
            entry.site,
            null,
            () => TwoTonedSites.setClipboardQuiet(entry.site, false),
            "Turn alerts back on"
          )
        )
    );
    let fixed = TwoTonedSites.listFixed();
    let lighter = [...new Set([...TwoTonedSites.listRelaxed(), ...fixed])].sort();
    let accountRows = TwoTonedAccounts.listAll().flatMap(({ site, accounts }) =>
      accounts.map(account => ({ site, ...account }))
    );
    let accountsList = $("#accounts-list");
    let shown = [...accountsList.querySelectorAll(".account-name")];
    if (
      shown.length == accountRows.length &&
      shown.every((input, i) => input.dataset.account == accountRows[i].id)
    ) {
      // Same accounts (a rename): update the names in place, so typing and
      // keyboard focus aren't interrupted.
      shown.forEach((input, i) => {
        if (input != document.activeElement) {
          input.value = accountRows[i].name;
        }
        let color = input.parentNode.querySelector(".account-color");
        if (color && color != document.activeElement) {
          color.value = TwoTonedAccounts.colorOf(accountRows[i].id).toLowerCase();
        }
        let reset = input.parentNode.querySelector(".account-color-reset");
        if (reset) {
          reset.hidden = !TwoTonedAccounts.ownColorOf(accountRows[i].id);
        }
      });
    } else {
      accountsList.replaceChildren(
        ...accountRows.map(({ site, id, name: accountName }) => {
          let name = document.createElement("input");
          name.type = "text";
          name.className = "account-name";
          name.value = accountName;
          name.maxLength = 40;
          name.dataset.account = id;
          name.setAttribute("aria-label", `Name of this ${site} account`);
          name.addEventListener("change", () => {
            if (name.value.trim()) {
              TwoTonedAccounts.rename(site, id, name.value);
            } else {
              name.value = TwoTonedAccounts.nameOf(id) ?? accountName;
            }
          });
          let color = document.createElement("input");
          color.type = "color";
          color.className = "account-color";
          color.value = TwoTonedAccounts.colorOf(id).toLowerCase();
          color.title = "Color on this account's tabs (your second color unless you pick one)";
          color.setAttribute("aria-label", `Color of this ${site} account`);
          color.addEventListener("change", () => TwoTonedAccounts.setColor(site, id, color.value));
          let reset = document.createElement("button");
          reset.type = "button";
          reset.className = "button account-color-reset";
          reset.textContent = "Use second color";
          reset.hidden = !TwoTonedAccounts.ownColorOf(id);
          reset.addEventListener("click", () => TwoTonedAccounts.setColor(site, id, null));
          let controls = document.createElement("span");
          controls.className = "account-controls";
          controls.append(color, name, reset);
          return siteRow(site, controls, () => TwoTonedAccounts.remove(site, id));
        })
      );
    }
    $("#own-colors-list").replaceChildren(
      ...TwoTonedDark.listOff().map(site =>
        siteRow(site, null, () => TwoTonedDark.setOff(site, false), "Make dark")
      )
    );
    $("#lighter-list").replaceChildren(
      ...lighter.map(site =>
        siteRow(
          site,
          tag(fixed.includes(site) ? "Fixed: protections off" : "Fingerprinting relaxed"),
          () => {
            TwoTonedSites.setFixed(site, false);
            TwoTonedSites.setRelaxed(site, false);
          }
        )
      )
    );
  };
  let observer = { observe: render };
  Services.obs.addObserver(observer, SITES_TOPIC);
  Services.obs.addObserver(observer, ACCOUNTS_TOPIC);
  Services.obs.addObserver(observer, "perm-changed");
  Services.prefs.addObserver(CLEAR_AFTER_PREF, observer);
  window.addEventListener("unload", () => {
    Services.prefs.removeObserver(CLEAR_AFTER_PREF, observer);
    Services.obs.removeObserver(observer, SITES_TOPIC);
    Services.obs.removeObserver(observer, ACCOUNTS_TOPIC);
    Services.obs.removeObserver(observer, "perm-changed");
  });
  render();
}

/**
 * A control that only applies while another setting is on: disabled (and
 * dimmed by settings.css) when it isn't, with its note (#<id>-off) saying why.
 */
function setDependent(id, enabled) {
  $(`#${id}`).disabled = !enabled;
  let note = $(`#${id}-off`);
  if (note) {
    note.hidden = enabled;
  }
}

function bindSelect(id, read, write) {
  let select = $(`#${id}`);
  select.addEventListener("change", () => write(Number(select.value)));
  return () => {
    let value = String(read());
    // Show a custom value (set in about:config) as-is.
    if (![...select.options].some(o => o.value == value)) {
      select.append(new Option(`${value}`, value));
    }
    select.value = value;
  };
}

function bindChoice(id, read, write) {
  let select = $(`#${id}`);
  select.addEventListener("change", () => write(select.value));
  return () => {
    select.value = read();
  };
}

function bindRange(id, pref) {
  let input = $(`#${id}`);
  let output = $(`#${id}-value`);
  input.addEventListener("input", () => {
    output.textContent = `${input.value}%`;
    Services.prefs.setIntPref(pref, Number(input.value));
  });
  return () => {
    if (input != document.activeElement) {
      input.value = Services.prefs.getIntPref(pref, 100);
    }
    output.textContent = `${input.value}%`;
  };
}

/**
 * The browser's main color for the mode in use: TwoToned's own, a few
 * presets, or any color. Dark and light mode each keep their own.
 */
function buildBaseSwatches(container) {
  let currentMode = () => (Services.prefs.getStringPref(PREFS.mode, "dark") == "light" ? "light" : "dark");
  let prefFor = mode => (mode == "light" ? PREFS.lightBase : PREFS.darkBase);
  let shown = null;
  let custom = document.createElement("label");
  custom.className = "swatch custom";
  custom.title = "Custom color";
  let input = document.createElement("input");
  input.type = "color";
  input.setAttribute("aria-label", "Custom color");
  input.addEventListener("input", () => Services.prefs.setStringPref(prefFor(currentMode()), input.value));
  custom.append(input);
  let buttons = [];

  let build = mode => {
    shown = mode;
    let own = mode == "light" ? "#E6E8EE" : "#101218";
    let presets = [["TwoToned", own, true], ...BASE_PRESETS[mode]];
    buttons = presets.map(([name, hex, isOwn]) => {
      let button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.setAttribute("role", "radio");
      button.title = name;
      button.setAttribute("aria-label", name);
      button.dataset.color = isOwn ? "" : hex;
      button.style.backgroundColor = hex;
      button.style.boxShadow = "inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent)";
      button.addEventListener("click", () =>
        isOwn ? Services.prefs.clearUserPref(prefFor(mode)) : Services.prefs.setStringPref(prefFor(mode), hex)
      );
      return button;
    });
    container.replaceChildren(...buttons, custom);
  };

  return () => {
    let mode = currentMode();
    if (shown != mode) {
      build(mode);
    }
    let picked = sanitizeColor(Services.prefs.getStringPref(prefFor(mode), ""), "");
    let matched = false;
    for (let button of buttons) {
      let selected = button.dataset.color == picked;
      matched ||= selected;
      button.setAttribute("aria-checked", selected);
    }
    custom.toggleAttribute("selected", !matched);
    custom.style.backgroundColor = matched ? "" : picked;
    input.value = (picked || (mode == "light" ? "#e6e8ee" : "#101218")).toLowerCase();
    $("#base-label").textContent = mode == "light" ? "Browser color in light mode" : "Browser color in dark mode";
  };
}

/** Burner color: "Match" (TwoToned's second color), the presets, or any color. */
function buildBurnerSwatches(container) {
  let match = document.createElement("button");
  match.type = "button";
  match.className = "swatch auto";
  match.setAttribute("role", "radio");
  match.title = "Match TwoToned's colors";
  match.setAttribute("aria-label", "Match TwoToned's colors");
  match.textContent = "Auto";
  match.style.fontSize = "10px";
  match.addEventListener("click", () => Services.prefs.clearUserPref(BURNER_PREFS.color));
  container.append(match);
  let presets = [...PRESETS.filter(([name]) => name != "Red"), ["Red", "#EF4444"]];
  let buttons = presets.map(([name, hex]) => {
    let button = document.createElement("button");
    button.type = "button";
    button.className = "swatch";
    button.setAttribute("role", "radio");
    button.title = name;
    button.setAttribute("aria-label", name);
    button.dataset.color = hex;
    button.style.backgroundColor = hex;
    button.addEventListener("click", () => Services.prefs.setStringPref(BURNER_PREFS.color, hex));
    container.append(button);
    return button;
  });
  let custom = document.createElement("label");
  custom.className = "swatch custom";
  custom.title = "Custom color";
  let input = document.createElement("input");
  input.type = "color";
  input.setAttribute("aria-label", "Custom color");
  input.addEventListener("input", () => Services.prefs.setStringPref(BURNER_PREFS.color, input.value));
  custom.append(input);
  container.append(custom);
  return () => {
    let picked = Services.prefs.getStringPref(BURNER_PREFS.color, "");
    let current = TwoTonedBurner.color;
    match.setAttribute("aria-checked", !picked);
    match.style.backgroundColor = picked ? "" : current;
    match.style.color = textOn(current);
    let isPreset = !picked;
    for (let button of buttons) {
      let selected = !!picked && button.dataset.color.toLowerCase() == picked.toLowerCase();
      isPreset ||= selected;
      button.setAttribute("aria-checked", selected);
      button.style.color = textOn(button.dataset.color);
    }
    custom.toggleAttribute("selected", !isPreset);
    custom.style.backgroundColor = isPreset ? "" : current;
    input.value = current.toLowerCase();
  };
}

/** Settings › Shortcuts: click, press the keys, done. */
function initShortcuts(updaters) {
  let rows = $("#shortcut-rows");
  let mac = Services.appinfo.OS == "Darwin";
  let groups = new Map();
  for (let section of SHORTCUT_SECTIONS) {
    let group = document.createElement("div");
    group.className = "shortcut-group";
    let heading = document.createElement("h3");
    heading.textContent = section;
    group.append(heading);
    rows.append(group);
    groups.set(section, group);
  }
  // Firefox's are labelled as such in clash messages; the section says so here.
  let clashText = clash => (clash == "Firefox" ? "Firefox" : `“${clash}”`);

  for (let [name, def] of Object.entries(SHORTCUTS)) {
    // Firefox shortcuts this platform doesn't have (Firefox settings is Mac-only).
    if (def.firefox && !def.available) {
      continue;
    }
    let row = document.createElement("div");
    row.className = "row";
    row.dataset.search = `${def.label} ${def.section} ${def.firefox ? "firefox" : "twotoned"}`.toLowerCase();
    let label = document.createElement("div");
    label.className = "label";
    let title = document.createElement("span");
    title.className = "title";
    title.textContent = def.label;
    let note = document.createElement("span");
    note.className = "subtle";
    let error = document.createElement("span");
    error.className = "shortcut-error";
    error.setAttribute("role", "status");
    label.append(title, note, error);

    let button = document.createElement("button");
    button.type = "button";
    button.className = "button shortcut-button";
    let reset = document.createElement("button");
    reset.type = "button";
    reset.className = "button";
    reset.textContent = "Reset";
    let off = document.createElement("button");
    off.type = "button";
    off.className = "button";
    off.textContent = def.fallback ? "Turn off" : "Clear";
    let actions = document.createElement("div");
    actions.className = "shortcut-actions";
    actions.append(button, reset, off);
    row.append(label, actions);
    groups.get(def.section).append(row);

    let stopRecording = () => {
      button.removeAttribute("recording");
      update();
    };
    button.addEventListener("click", () => {
      error.textContent = "";
      button.setAttribute("recording", "true");
      button.textContent = "Press keys…";
    });
    button.addEventListener("blur", stopRecording);
    button.addEventListener("keydown", e => {
      if (!button.hasAttribute("recording")) {
        return;
      }
      if (["Meta", "Control", "Alt", "Shift"].includes(e.key)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.key == "Escape") {
        stopRecording();
        return;
      }
      let value = shortcutFromEvent(e);
      if (!value) {
        error.textContent = ` Include ${mac ? "Cmd or Control" : "Ctrl"}, plus a letter, number or arrow.`;
        return;
      }
      let clash = TwoTonedShortcuts.conflict(name, value);
      if (clash) {
        error.textContent = ` ${formatShortcut(value)} is already used by ${clashText(clash)}.`;
        return;
      }
      TwoTonedShortcuts.set(name, value);
      stopRecording();
    });
    reset.addEventListener("click", () => {
      error.textContent = "";
      let clash = def.fallback && TwoTonedShortcuts.conflict(name, def.fallback);
      if (clash) {
        error.textContent = ` The usual shortcut is in use by ${clashText(clash)}. Change that one first.`;
        return;
      }
      TwoTonedShortcuts.reset(name);
    });
    off.addEventListener("click", () => {
      error.textContent = "";
      TwoTonedShortcuts.set(name, "");
    });

    let update = () => {
      let value = TwoTonedShortcuts.get(name);
      let shown = value ? formatShortcut(value) : def.fallback ? "Off" : "Not set";
      if (!button.hasAttribute("recording")) {
        button.textContent = shown;
      }
      button.toggleAttribute("unset", !value);
      button.setAttribute("aria-label", `${def.label}: ${shown}. Click to change.`);
      let isDefault = TwoTonedShortcuts.isDefault(name);
      reset.hidden = isDefault;
      off.hidden = !value;
      let notes = [];
      if (def.firefox && !isDefault) {
        notes.push(def.fallback ? `Firefox's default: ${formatShortcut(def.fallback)}.` : "Firefox has no default.");
      }
      if (name == "search") {
        let mode = TwoTonedSpotlight.shortcut;
        if (mode == "t") {
          notes.push(`Not used while the search box replaces ${formatShortcut("accel|T")} (Settings › Search box).`);
        } else if (mode == "off") {
          notes.push("The search box is turned off in Settings › Search box.");
        }
      }
      if (name == "newTab" && TwoTonedSpotlight.shortcut == "t" && value == "accel|T") {
        notes.push(`${formatShortcut("accel|T")} opens the search box instead (Settings › Search box).`);
      }
      note.textContent = notes.length ? ` ${notes.join(" ")}` : "";
    };
    updaters.push(update);
  }

  let filter = $("#shortcut-filter");
  filter.addEventListener("input", () => {
    let words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
    let any = false;
    for (let group of groups.values()) {
      let visible = 0;
      for (let row of group.querySelectorAll(".row")) {
        let match = words.every(word => row.dataset.search.includes(word));
        row.hidden = !match;
        visible += match;
      }
      group.hidden = !visible;
      any ||= !!visible;
    }
    $("#shortcut-none").hidden = any;
  });
}

function initCustomizations(updaters) {
  let mac = Services.appinfo.OS == "Darwin";
  for (let el of document.querySelectorAll(".accel-name")) {
    el.textContent = mac ? "Cmd" : "Ctrl";
  }
  initShortcuts(updaters);

  // Appearance › Dark websites
  updaters.push(
    bindRange("dark-brightness", DARK_PREFS.brightness),
    bindRange("dark-contrast", DARK_PREFS.contrast),
    bindSwitch(
      "dark-dim-media",
      () => Services.prefs.getBoolPref(DARK_PREFS.dimMedia, false),
      on => Services.prefs.setBoolPref(DARK_PREFS.dimMedia, on)
    ),
    () => {
      let shown = Services.prefs.getBoolPref(DARK_PREFS.enabled, true) &&
        Services.prefs.getStringPref(PREFS.mode, "dark") != "light";
      for (let row of document.querySelectorAll(".dark-levels")) {
        row.hidden = !shown;
      }
    }
  );

  // Tabs › Burner tabs
  updaters.push(
    buildBurnerSwatches($("#burner-swatches")),
    bindSwitch(
      "burner-new-tabs",
      () => Services.prefs.getBoolPref(BURNER_PREFS.newTabs, false),
      on => Services.prefs.setBoolPref(BURNER_PREFS.newTabs, on)
    ),
    bindChoice(
      "bookmarks-bar",
      () => Services.prefs.getStringPref("twotoned.bookmarksBar.show", "newtab"),
      value => Services.prefs.setStringPref("twotoned.bookmarksBar.show", value)
    )
  );

  // Tabs › Sleeping tabs
  updaters.push(
    bindSelect(
      "sleep-after",
      () => TwoTonedTabSleep.after,
      minutes => Services.prefs.setIntPref(SLEEP_PREFS.after, minutes)
    ),
    bindSwitch(
      "sleep-pinned",
      () => Services.prefs.getBoolPref(SLEEP_PREFS.pinned, false),
      on => Services.prefs.setBoolPref(SLEEP_PREFS.pinned, on)
    ),
    bindSwitch(
      "sleep-fade",
      () => Services.prefs.getBoolPref(SLEEP_PREFS.fade, true),
      on => Services.prefs.setBoolPref(SLEEP_PREFS.fade, on)
    ),
    () => {
      for (let row of document.querySelectorAll(".sleep-option")) {
        row.hidden = TwoTonedTabSleep.after == 0;
      }
      $("#awake-list").replaceChildren(
        ...TwoTonedTabSleep.awakeSites().map(site =>
          siteRow(site, null, () => TwoTonedTabSleep.setAwake(site, false))
        )
      );
    }
  );
  $("#sleep-now").addEventListener("click", async () => {
    let win = window.browsingContext.topChromeWindow;
    $("#sleep-status").textContent = sleptMessage(await TwoTonedTabSleep.sleepOtherTabs(win)) + ".";
  });

  // Video pop-out (Firefox's own picture-in-picture prefs)
  for (let [id, pref] of [
    ["popout-switch", POPOUT_PREFS.onSwitch],
    ["popout-button", POPOUT_PREFS.button],
    ["popout-urlbar", POPOUT_PREFS.urlbar],
    ["popout-subtitles", POPOUT_PREFS.subtitles],
  ]) {
    updaters.push(
      bindSwitch(
        id,
        () => Services.prefs.getBoolPref(pref, true),
        on => Services.prefs.setBoolPref(pref, on)
      )
    );
  }

  // Search box
  updaters.push(
    bindChoice(
      "search-open-in",
      () => Services.prefs.getStringPref(SEARCH_PREFS.openIn, "auto"),
      value => Services.prefs.setStringPref(SEARCH_PREFS.openIn, value)
    ),
    bindChoice(
      "search-results",
      () => Services.prefs.getStringPref(SEARCH_PREFS.results, "normal"),
      value => Services.prefs.setStringPref(SEARCH_PREFS.results, value)
    ),
    bindSegmented(
      "searchposition",
      () => (Services.prefs.getStringPref(SEARCH_PREFS.position, "middle") == "top" ? "top" : "middle"),
      value => Services.prefs.setStringPref(SEARCH_PREFS.position, value)
    )
  );

  // Site notes
  updaters.push(
    bindSelect(
      "notes-font-size",
      () => Services.prefs.getIntPref(NOTES_PREFS.fontSize, 14),
      value => Services.prefs.setIntPref(NOTES_PREFS.fontSize, value)
    ),
    bindSwitch(
      "notes-dot",
      () => Services.prefs.getBoolPref(NOTES_PREFS.dot, true),
      on => Services.prefs.setBoolPref(NOTES_PREFS.dot, on)
    )
  );

  // Safety
  let levelNotes = {
    dangerous: "Any file from a dangerous site. Nothing from lookalike or new sites.",
    standard: "Any file from a dangerous site, and apps, installers, archives and scripts from lookalike or brand new sites.",
    strict: "Any file from a dangerous, lookalike or brand new site.",
  };
  updaters.push(
    bindSelect(
      "safety-new-days",
      () => Services.prefs.getIntPref(SAFETY_PREFS.newDays, 30),
      value => Services.prefs.setIntPref(SAFETY_PREFS.newDays, value)
    ),
    bindChoice(
      "safety-download-level",
      () => Services.prefs.getStringPref(SAFETY_PREFS.downloadLevel, "standard"),
      value => Services.prefs.setStringPref(SAFETY_PREFS.downloadLevel, value)
    ),
    () => {
      let level = Services.prefs.getStringPref(SAFETY_PREFS.downloadLevel, "standard");
      $("#safety-download-level-note").textContent = levelNotes[level] ?? "";
      setDependent("safety-download-level", Services.prefs.getBoolPref(SAFETY_PREFS.downloads, true));
      // New site warnings are opt-in (off by default in twotoned.js).
      setDependent("safety-new-days", Services.prefs.getBoolPref(SAFETY_PREFS.newDomains, false));
    }
  );

  // Updates
  updaters.push(
    bindSelect(
      "update-interval",
      () => Services.prefs.getIntPref(UPDATE_PREFS.intervalHours, 24),
      value => Services.prefs.setIntPref(UPDATE_PREFS.intervalHours, value)
    ),
    () => {
      $("#update-interval-row").hidden = !Services.prefs.getBoolPref(UPDATE_PREFS.enabled, true);
    }
  );
}

function initSearch(updaters) {
  let mac = Services.appinfo.OS == "Darwin";
  let accel = mac ? "Cmd" : "Ctrl";
  $("#search-key-k").textContent = `${accel}+K`;
  $("#search-key-t").textContent = `Replace ${accel}+T`;
  let notes = {
    k: `${accel}+K opens it over the page you're on.`,
    t: `${accel}+T opens it instead of a blank tab, and what you pick opens in a new tab. The + button still opens a blank tab, and so does Enter in an empty box. If you type the address of a tab that's open, you can switch to it or open it again.`,
    off: "",
  };
  updaters.push(
    bindSegmented(
      "searchkey",
      () => TwoTonedSpotlight.shortcut,
      mode => Services.prefs.setStringPref(SEARCH_PREFS.shortcut, mode)
    ),
    () => {
      $("#search-shortcut-note").textContent = notes[TwoTonedSpotlight.shortcut];
    },
    bindSwitch(
      "search-currency",
      () => Services.prefs.getBoolPref(SEARCH_PREFS.currency, true),
      on => Services.prefs.setBoolPref(SEARCH_PREFS.currency, on)
    ),
    bindSwitch(
      "search-hints",
      () => Services.prefs.getBoolPref(SEARCH_PREFS.hints, true),
      on => Services.prefs.setBoolPref(SEARCH_PREFS.hints, on)
    ),
    ...SEARCH_RESULT_TYPES.map(type =>
      bindSwitch(
        "search-show-" + type,
        () => Services.prefs.getBoolPref("twotoned.search.show." + type, true),
        on => Services.prefs.setBoolPref("twotoned.search.show." + type, on)
      )
    )
  );
}

/** Settings › Appearance › Font and Code font. */
function initFonts(updaters) {
  let selects = { sans: $("#font-sans"), mono: $("#font-mono") };
  let current = kind => cleanFontName(Services.prefs.getStringPref(FONT_PREFS[kind], ""));
  let show = (kind, select) => {
    let value = current(kind);
    // A font picked on another device that isn't installed here.
    if (value && ![...select.options].some(option => option.value == value)) {
      select.querySelector("option.missing")?.remove();
      let option = new Option(`${value} (not on this device)`, value);
      option.className = "missing";
      select.append(option);
    }
    select.value = value;
  };
  for (let [kind, select] of Object.entries(selects)) {
    select.addEventListener("change", () => {
      Services.prefs.setStringPref(FONT_PREFS[kind], select.value);
    });
    updaters.push(() => show(kind, select));
  }
  // Firefox's monospace list holds every font on macOS, so keep only fonts
  // whose narrow and wide letters are the same width.
  let context = document.createElement("canvas").getContext("2d");
  let fixedWidth = name => {
    context.font = `16px "${name}", serif`;
    let narrow = context.measureText("iiiiiiiiii").width;
    let wide = context.measureText("MMMMMMMMMM").width;
    return Math.abs(narrow - wide) < 0.5;
  };
  TwoTonedFonts.installed().then(installed => {
    installed.mono = installed.mono.filter(fixedWidth);
    for (let [kind, select] of Object.entries(selects)) {
      let group = document.createElement("optgroup");
      group.label = "Installed fonts";
      for (let name of installed[kind]) {
        group.append(new Option(name, name));
      }
      select.querySelector("option.missing")?.remove();
      select.append(group);
      show(kind, select);
    }
  }, console.error);
}

/** Settings › New tab. */
// ---- When TwoToned starts ----

function initStartup(updaters) {
  let mode = $("#startup-mode");
  let list = $("#startup-pages");
  let status = $("#startup-status");
  let hints = {
    restore: "The windows and tabs you had open when you last closed TwoToned.",
    newtab: "One window with the TwoToned new tab page.",
    pages: "One window with the pages below.",
    both: "The tabs you had open last time, plus any of the pages below that aren't open already.",
  };
  mode.addEventListener("change", () => TwoTonedStartPages.setMode(mode.value));

  let save = pages => {
    TwoTonedStartPages.setPages(pages);
    status.textContent = "";
  };
  let pageRow = (url, index, pages) => {
    let up = document.createElement("button");
    up.type = "button";
    up.className = "button";
    up.textContent = "↑";
    up.disabled = index == 0;
    up.setAttribute("aria-label", `Move ${url} up`);
    up.addEventListener("click", () => {
      let copy = [...pages];
      [copy[index - 1], copy[index]] = [copy[index], copy[index - 1]];
      save(copy);
    });
    let order = document.createElement("span");
    order.className = "page-order";
    order.append(up);
    return siteRow(url, order, () => save(pages.filter((_, i) => i != index)));
  };

  $("#startup-add-form").addEventListener("submit", event => {
    event.preventDefault();
    let input = $("#startup-add");
    let url = TwoTonedStartPages.clean(input.value);
    let pages = TwoTonedStartPages.pages();
    if (!url) {
      status.textContent = "That doesn't look like a web address. Try something like youtube.com.";
      return;
    }
    if (pages.length >= TwoTonedStartPages.MAX_PAGES) {
      status.textContent = `You can have up to ${TwoTonedStartPages.MAX_PAGES} pages.`;
      return;
    }
    save([...pages, url]);
    input.value = "";
    if (!TwoTonedStartPages.usesPages()) {
      TwoTonedStartPages.setMode("pages");
    }
  });

  $("#startup-use-open").addEventListener("click", () => {
    let win = Services.wm.getMostRecentWindow("navigator:browser");
    let urls = (win?.gBrowser?.tabs ?? [])
      .map(tab => tab.linkedBrowser.currentURI.spec)
      .map(url => TwoTonedStartPages.clean(url))
      .filter(url => url && /^https?:/.test(url));
    if (!urls.length) {
      status.textContent = "None of the tabs in this window are web pages.";
      return;
    }
    let pages = TwoTonedStartPages.setPages(urls);
    if (!TwoTonedStartPages.usesPages()) {
      TwoTonedStartPages.setMode("pages");
    }
    status.textContent = `The list is now the ${pages.length == 1 ? "page" : `${pages.length} pages`} open in this window.`;
  });

  updaters.push(() => {
    let current = TwoTonedStartPages.mode();
    mode.value = current;
    $("#startup-mode-hint").textContent = hints[current];
    $("#startup-pages-row").hidden = !TwoTonedStartPages.usesPages(current);
    let pages = TwoTonedStartPages.pages();
    list.replaceChildren(...pages.map((url, i) => pageRow(url, i, pages)));
  });
}

function initNewTab(updaters) {
  updaters.push(
    bindSwitch(
      "newtab-enabled",
      () => Services.prefs.getBoolPref(NEWTAB_PREFS.enabled, true),
      on => Services.prefs.setBoolPref(NEWTAB_PREFS.enabled, on)
    ),
    bindChoice(
      "newtab-background",
      () => Services.prefs.getStringPref(NEWTAB_PREFS.background, "plain"),
      value => {
        if (value == "image" && !TwoTonedNewTab.imageName) {
          pickImage();
          return;
        }
        Services.prefs.setStringPref(NEWTAB_PREFS.background, value);
      }
    ),
    bindRange("newtab-dim", NEWTAB_PREFS.dim),
    bindSwitch(
      "newtab-search",
      () => Services.prefs.getBoolPref(NEWTAB_PREFS.search, true),
      on => Services.prefs.setBoolPref(NEWTAB_PREFS.search, on)
    ),
    bindChoice(
      "newtab-shortcuts",
      () => Services.prefs.getStringPref(NEWTAB_PREFS.shortcuts, "mixed"),
      value => Services.prefs.setStringPref(NEWTAB_PREFS.shortcuts, value)
    ),
    bindChoice(
      "newtab-footer",
      () => Services.prefs.getStringPref(NEWTAB_PREFS.footer, "noimage"),
      value => Services.prefs.setStringPref(NEWTAB_PREFS.footer, value)
    )
  );

  let error = "";
  function pickImage() {
    let picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(window.browsingContext, "Choose a new tab image", Ci.nsIFilePicker.modeOpen);
    picker.appendFilters(Ci.nsIFilePicker.filterImages);
    picker.open(async result => {
      if (result != Ci.nsIFilePicker.returnOK || !picker.file) {
        update();
        return;
      }
      try {
        error = "";
        await TwoTonedNewTab.setImage(picker.file.path);
      } catch (e) {
        error = e.message || "Couldn't use that image.";
      }
      update();
    });
  }

  $("#newtab-image-choose").addEventListener("click", pickImage);
  $("#newtab-image-remove").addEventListener("click", async () => {
    error = "";
    await TwoTonedNewTab.removeImage();
    update();
  });
  $("#newtab-unblock").addEventListener("click", () => TwoTonedNewTab.unblockAll());

  function update() {
    let enabled = Services.prefs.getBoolPref(NEWTAB_PREFS.enabled, true);
    for (let row of document.querySelectorAll(".newtab-option")) {
      row.hidden = !enabled;
    }
    let background = Services.prefs.getStringPref(NEWTAB_PREFS.background, "plain");
    let name = TwoTonedNewTab.imageName;
    $("#newtab-background").value = background == "image" && !name ? "plain" : background;
    $("#newtab-image-row").hidden ||= background != "image" && !name;
    $("#newtab-dim-row").hidden ||= background != "image";
    $("#newtab-image-status").textContent =
      error ||
      (name
        ? "Your image is copied into your TwoToned profile. It's never uploaded."
        : "No image chosen.");
    $("#newtab-image-remove").hidden = !name;
    let blocked = TwoTonedNewTab.blockedCount;
    $("#newtab-blocked-row").hidden ||= !blocked;
    $("#newtab-blocked-status").textContent =
      blocked == 1 ? "1 most visited site is hidden." : `${blocked} most visited sites are hidden.`;
  }
  updaters.push(update);
  let observer = { observe: update };
  Services.obs.addObserver(observer, NEWTAB_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, NEWTAB_TOPIC));
}

/** Settings › TwoToned menu: order and visibility of its items. */
function initMenu(updaters) {
  let list = $("#menu-items");
  let save = items => {
    Services.prefs.setStringPref(MENU_PREFS.order, items.map(item => item.id).join(","));
    Services.prefs.setStringPref(
      MENU_PREFS.hidden,
      items.filter(item => item.hidden).map(item => item.id).join(",")
    );
  };
  let move = (index, by) => {
    let items = menuItems();
    let target = index + by;
    if (target < 0 || target >= items.length) {
      return;
    }
    [items[index], items[target]] = [items[target], items[index]];
    save(items);
    // Keep the keyboard on the item that moved.
    list.children[target]?.querySelector(by < 0 ? ".up" : ".down")?.focus();
  };

  function update() {
    let items = menuItems();
    let focused = document.activeElement;
    let focusKey = list.contains(focused) ? focused.dataset.key : null;
    list.replaceChildren(
      ...items.map((item, index) => {
        let li = document.createElement("li");
        li.toggleAttribute("data-hidden", item.hidden);
        let label = document.createElement("label");
        let box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !item.hidden;
        box.dataset.key = `${item.id}:show`;
        box.addEventListener("change", () => {
          let all = menuItems();
          all[index].hidden = !box.checked;
          save(all);
        });
        let text = document.createElement("span");
        text.textContent = item.label;
        label.append(box, text);
        let up = document.createElement("button");
        up.type = "button";
        up.className = "button icon up";
        up.textContent = "↑";
        up.title = `Move "${item.label}" up`;
        up.dataset.key = `${item.id}:up`;
        up.disabled = index == 0;
        up.addEventListener("click", () => move(index, -1));
        let down = document.createElement("button");
        down.type = "button";
        down.className = "button icon down";
        down.textContent = "↓";
        down.title = `Move "${item.label}" down`;
        down.dataset.key = `${item.id}:down`;
        down.disabled = index == items.length - 1;
        down.addEventListener("click", () => move(index, 1));
        li.append(label, up, down);
        return li;
      })
    );
    if (focusKey) {
      list.querySelector(`[data-key="${focusKey}"]`)?.focus();
    }
  }
  $("#menu-reset").addEventListener("click", () => {
    Services.prefs.clearUserPref(MENU_PREFS.order);
    Services.prefs.clearUserPref(MENU_PREFS.hidden);
  });
  updaters.push(
    update,
    bindSwitch(
      "extensions-button",
      () => Services.prefs.getBoolPref("extensions.unifiedExtensions.button.always_visible", false),
      on => Services.prefs.setBoolPref("extensions.unifiedExtensions.button.always_visible", on)
    )
  );
}

/** Settings › Firefox account: sign-in moved here from the toolbar. */
function initClaude() {
  let render = async () => {
    let on = TwoTonedClaude.isOn;
    let connected = TwoTonedClaude.connected;
    let shared = TwoTonedClaude.sharedTabs().length;
    $("#claude-status").textContent = TwoTonedClaude.error
      ? TwoTonedClaude.error
      : on
        ? `On until TwoToned closes. ${connected ? "Claude is connected" : "Waiting for Claude to connect"}, ` +
          `${shared ? `${shared} tab${shared == 1 ? "" : "s"} shared` : "no tabs shared"}.`
        : "Off. Claude can't connect.";
    $("#claude-toggle").textContent = on ? "Turn off" : "Turn on";
    let setup = TwoTonedClaude.setup();
    $("#claude-setup").hidden = !setup.supported;
    $("#claude-unsupported").hidden = setup.supported;
    let lists = TwoTonedClaudeSites.lists();
    $("#claude-allowed-list").replaceChildren(
      ...lists.allowed.map(site => siteRow(site, null, () => TwoTonedClaudeSites.setAlwaysAllowed(site, false)))
    );
    $("#claude-blocked-list").replaceChildren(
      ...lists.blocked.map(site => siteRow(site, null, () => TwoTonedClaudeSites.setBlocked(site, false), "Unblock")),
      ...lists.sensitiveAllowed.map(host =>
        siteRow(host, tag("Exception: Claude can read it"), () => TwoTonedClaudeSites.setSensitiveAllowed(host, false))
      )
    );
    $("#claude-code-command").textContent = setup.claudeCode;
    $("#claude-code-where").textContent =
      setup.os == "WINNT"
        ? "Claude Code: run this once in Command Prompt or PowerShell."
        : "Claude Code: run this once in Terminal.";
    $("#claude-desktop-config").textContent = setup.claudeDesktop;
    const STATUS = {
      code: {
        yes: "Connected. New Claude Code sessions can use TwoToned while Claude is on here.",
        no: "Adds TwoToned to Claude Code's settings, like adding any connector.",
      },
      desktop: {
        yes: "Connected. Restart Claude Desktop if it was open.",
        no: "Adds TwoToned to Claude Desktop's settings. Restart Claude Desktop afterwards.",
      },
    };
    for (let app of ["code", "desktop"]) {
      let state = await TwoTonedClaude.isConnected(app);
      let button = $(`#claude-${app}-connect`);
      button.textContent = state == "yes" ? "Disconnect" : "Connect";
      button.dataset.state = state;
      $(`#claude-${app}-status`).textContent =
        state == "other"
          ? "Set up for another TwoToned profile. Connect to use this one instead."
          : state == "unreadable"
            ? "Its settings file couldn't be read, so TwoToned won't change it. Use Set up by hand."
            : STATUS[app][state];
      button.disabled = state == "unreadable";
    }
  };
  for (let button of document.querySelectorAll("[data-app]")) {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        if (button.dataset.state == "yes") {
          await TwoTonedClaude.disconnect(button.dataset.app);
        } else {
          await TwoTonedClaude.connect(button.dataset.app);
        }
      } catch (e) {
        console.error("TwoToned: couldn't change the Claude settings", e);
      }
      button.disabled = false;
      render();
    });
  }
  $("#claude-toggle").addEventListener("click", async () => {
    if (TwoTonedClaude.isOn) {
      TwoTonedClaude.turnOff();
    } else {
      await TwoTonedClaude.turnOn();
    }
    render();
  });
  $("#claude-new-key").addEventListener("click", async () => {
    await TwoTonedClaude.newKey();
    render();
  });
  for (let button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", () => {
      Cc["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Ci.nsIClipboardHelper)
        .copyString($(`#${button.dataset.copy}`).textContent);
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = "Copy"), 1500);
    });
  }
  let observer = { observe: render };
  Services.obs.addObserver(observer, CLAUDE_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, CLAUDE_TOPIC));
  render();
}

function initAccount() {
  let update = () => {
    let state = UIState.get();
    let signedIn = state.status == UIState.STATUS_SIGNED_IN;
    $("#account-status").textContent = signedIn
      ? `Signed in${state.email ? ` as ${state.email}` : ""}.`
      : state.status == UIState.STATUS_NOT_CONFIGURED
        ? "Not signed in. You only need an account for Sync."
        : "Signed in, but the account needs attention.";
    $("#account-open").textContent = signedIn ? "Manage…" : state.status == UIState.STATUS_NOT_CONFIGURED ? "Sign in…" : "Fix…";
  };
  $("#account-open").addEventListener("click", () => {
    window.browsingContext.topChromeWindow.openPreferences("paneSync");
  });
  let observer = { observe: update };
  Services.obs.addObserver(observer, UIState.ON_UPDATE);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, UIState.ON_UPDATE));
  update();
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} bytes`;
  }
  let units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

function formatWhen(ms) {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Runs render now and again (batched) whenever any TwoToned data may have changed. */
function watchData(render) {
  let timer = null;
  let later = () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  };
  let topics = [DATA_TOPIC, NOTES_TOPIC, SITES_TOPIC, ACCOUNTS_TOPIC, SAFETY_TOPIC, SITECHECK_TOPIC, NEWTAB_TOPIC, UPDATE_TOPIC];
  let observer = { observe: later };
  topics.forEach(topic => Services.obs.addObserver(observer, topic));
  Services.prefs.addObserver("twotoned.", observer);
  window.addEventListener("unload", () => {
    topics.forEach(topic => Services.obs.removeObserver(observer, topic));
    Services.prefs.removeObserver("twotoned.", observer);
  });
  render();
}

function setStatus(element, text, error = false) {
  element.textContent = text;
  element.toggleAttribute("error", error);
}

function initData() {
  let status = $("#data-status");
  let render = async () => {
    let entries = await TwoTonedData.list();
    for (let kind of ["yours", "cache"]) {
      $(`#data-${kind}`).replaceChildren(
        ...entries.filter(({ item }) => item.kind == kind).map(({ item, info }) => dataRow(item, info))
      );
    }
  };
  let dataRow = (item, info) => {
    let li = document.createElement("li");
    li.toggleAttribute("empty", !info);
    let label = document.createElement("div");
    label.className = "label";
    let title = document.createElement("span");
    title.className = "title";
    title.textContent = item.title;
    let description = document.createElement("span");
    description.className = "subtle";
    description.textContent = item.description;
    label.append(title, description);
    let meta = document.createElement("div");
    meta.className = "meta";
    if (info) {
      let parts = [info.summary, info.size ? formatBytes(info.size) : null].filter(Boolean);
      meta.append(parts.join(" · ") || "Saved");
      if (info.updated) {
        meta.append(document.createElement("br"), `Updated ${formatWhen(info.updated)}`);
      }
    } else {
      meta.textContent = "Nothing saved";
    }
    li.append(label, meta);
    if (info) {
      let button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      button.textContent = item.clearLabel ?? "Delete";
      button.setAttribute("aria-label", `${button.textContent}: ${item.title}`);
      button.addEventListener("click", async () => {
        if (item.confirm && !window.confirm(item.confirm)) {
          return;
        }
        button.disabled = true;
        try {
          await TwoTonedData.clear(item.id);
          setStatus(status, item.kind == "cache" ? `${item.title}: deleted. It comes back when needed.` : `${item.title}: done.`);
        } catch (e) {
          setStatus(status, `${item.title}: ${e.message}`, true);
        } finally {
          render();
        }
      });
      li.append(button);
    }
    return li;
  };

  $("#firefox-clear-data").addEventListener("click", () => {
    let { Sanitizer } = ChromeUtils.importESModule("resource:///modules/Sanitizer.sys.mjs");
    Sanitizer.showUI(window.browsingContext.topChromeWindow);
  });
  watchData(render);
}

/** A checkbox per entry, for picking what to export or import. */
function choiceBox(id, title, summary, checked = true) {
  let label = document.createElement("label");
  let box = document.createElement("input");
  box.type = "checkbox";
  box.value = id;
  box.checked = checked;
  let text = document.createElement("span");
  text.textContent = title;
  let detail = document.createElement("span");
  detail.className = "subtle";
  detail.textContent = summary;
  label.append(box, text, detail);
  return label;
}

function checkedIds(container) {
  return [...container.querySelectorAll("input:checked")].map(box => box.value);
}

function pickFile(title, mode, defaultName) {
  return new Promise(resolve => {
    let picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(window.browsingContext, title, mode);
    picker.appendFilter("TwoToned export", "*.twotoned");
    picker.appendFilters(Ci.nsIFilePicker.filterAll);
    if (defaultName) {
      picker.defaultString = defaultName;
      picker.defaultExtension = "twotoned";
    }
    picker.open(result => {
      resolve(result == Ci.nsIFilePicker.returnCancel || !picker.file ? null : picker.file.path);
    });
  });
}

function initExport() {
  let choices = $("#export-choices");
  let password = $("#export-password");
  let password2 = $("#export-password2");
  let exportButton = $("#export-button");
  let exportStatus = $("#export-status");

  let unchecked = new Set();
  choices.addEventListener("change", e => {
    if (e.target.checked) {
      unchecked.delete(e.target.value);
    } else {
      unchecked.add(e.target.value);
    }
  });
  let renderChoices = async () => {
    let entries = await TwoTonedData.exportable();
    choices.replaceChildren(
      ...entries.map(({ item, info }) => choiceBox(item.id, item.title, info.summary ?? "", !unchecked.has(item.id)))
    );
    exportButton.disabled = !entries.length;
  };
  watchData(renderChoices);

  exportButton.addEventListener("click", async () => {
    let ids = checkedIds(choices);
    if (!ids.length) {
      setStatus(exportStatus, "Pick at least one thing to export.", true);
      return;
    }
    if (password.value.length < MIN_PASSWORD_LENGTH) {
      setStatus(exportStatus, `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`, true);
      password.focus();
      return;
    }
    if (password.value != password2.value) {
      setStatus(exportStatus, "The two passwords don't match.", true);
      password2.focus();
      return;
    }
    let date = new Date().toISOString().slice(0, 10);
    let path = await pickFile("Export TwoToned data", Ci.nsIFilePicker.modeSave, `TwoToned ${date}.twotoned`);
    if (!path) {
      return;
    }
    exportButton.disabled = true;
    setStatus(exportStatus, "Exporting…");
    try {
      let written = await TwoTonedData.exportTo(path, password.value, ids);
      password.value = password2.value = "";
      setStatus(
        exportStatus,
        `Exported ${written.length == 1 ? "1 item" : `${written.length} items`} to ${PathUtils.filename(path)}. ` +
          "Keep the password somewhere safe: without it, the file can't be opened."
      );
    } catch (e) {
      setStatus(exportStatus, `The export didn't work: ${e.message}`, true);
    } finally {
      exportButton.disabled = false;
    }
  });

  // ---- Import ----
  let chooseButton = $("#import-choose");
  let fileLabel = $("#import-file");
  let unlock = $("#import-unlock");
  let importPassword = $("#import-password");
  let openButton = $("#import-open");
  let importChoices = $("#import-choices");
  let actions = $("#import-actions");
  let importButton = $("#import-button");
  let importStatus = $("#import-status");
  let path = null;
  let opened = null;

  let reset = (message = "") => {
    path = null;
    opened = null;
    fileLabel.textContent = "";
    importPassword.value = "";
    unlock.hidden = true;
    importChoices.hidden = true;
    actions.hidden = true;
    importChoices.replaceChildren();
    setStatus(importStatus, message);
  };

  chooseButton.addEventListener("click", async () => {
    let picked = await pickFile("Import TwoToned data", Ci.nsIFilePicker.modeOpen);
    if (!picked) {
      return;
    }
    reset();
    path = picked;
    fileLabel.textContent = PathUtils.filename(picked);
    unlock.hidden = false;
    importPassword.focus();
  });

  let open = async () => {
    if (!path) {
      return;
    }
    openButton.disabled = true;
    setStatus(importStatus, "Opening…");
    try {
      opened = await TwoTonedData.open(path, importPassword.value);
      importPassword.value = "";
      unlock.hidden = true;
      if (!opened.contents.length) {
        reset("That file has nothing TwoToned can import.");
        return;
      }
      importChoices.replaceChildren(...opened.contents.map(c => choiceBox(c.id, c.title, c.summary)));
      importChoices.hidden = false;
      actions.hidden = false;
      let made = opened.created ? ` It was made on ${formatWhen(opened.created)}.` : "";
      setStatus(importStatus, `Pick what to add.${made}`);
    } catch (e) {
      setStatus(importStatus, e.message, true);
      if (e.wrongPassword) {
        importPassword.select();
      }
    } finally {
      openButton.disabled = false;
    }
  };
  openButton.addEventListener("click", open);
  importPassword.addEventListener("keydown", e => {
    if (e.key == "Enter") {
      open();
    }
  });

  importButton.addEventListener("click", async () => {
    let ids = checkedIds(importChoices);
    if (!opened || !ids.length) {
      setStatus(importStatus, "Pick at least one thing to import.", true);
      return;
    }
    importButton.disabled = true;
    try {
      let results = await TwoTonedData.importItems(opened.items, ids);
      let added = opened.contents
        .filter(c => c.id in results)
        .map(c => `${c.title} (${results[c.id]})`)
        .join(", ");
      reset(`Imported: ${added}.`);
    } catch (e) {
      setStatus(importStatus, `The import didn't work: ${e.message}`, true);
    } finally {
      importButton.disabled = false;
    }
  });
  $("#import-cancel").addEventListener("click", () => reset());

  $("#open-library").addEventListener("click", () => {
    window.browsingContext.topChromeWindow.PlacesCommandHook.showPlacesOrganizer("BookmarksMenu");
  });
  $("#open-passwords").addEventListener("click", () => {
    window.browsingContext.topChromeWindow.openTrustedLinkIn("about:logins", "tab");
  });
}

// ---- Sections ----

/**
 * Turns each section's heading into a button that opens and closes it. All
 * start closed; a link to a section or something in it (about:twotoned#safety)
 * opens that one and scrolls to it.
 */
function initSections() {
  let sections = [...document.querySelectorAll("main > section")];
  let all = $("#sections-toggle-all");
  let updateAll = () => {
    let anyClosed = sections.some(s => s.classList.contains("collapsed"));
    all.textContent = anyClosed ? "Open all" : "Close all";
  };
  for (let section of sections) {
    let heading = section.querySelector(":scope > h2");
    let body = document.createElement("div");
    body.className = "section-body";
    body.id = `${section.id}-body`;
    while (heading.nextSibling) {
      body.append(heading.nextSibling);
    }
    section.append(body);
    let button = document.createElement("button");
    button.className = "section-toggle";
    button.setAttribute("aria-controls", body.id);
    button.append(...heading.childNodes);
    heading.append(button);
    button.addEventListener("click", () => setOpen(section, section.classList.contains("collapsed")));
    setOpen(section, false);
  }

  function setOpen(section, open) {
    section.classList.toggle("collapsed", !open);
    section.querySelector(".section-toggle").setAttribute("aria-expanded", open);
    updateAll();
  }
  all.addEventListener("click", () => {
    let open = sections.some(s => s.classList.contains("collapsed"));
    for (let section of sections) {
      setOpen(section, open);
    }
  });
  updateAll();

  let openFromHash = () => {
    let id = decodeURIComponent(location.hash.slice(1));
    let target = id ? document.getElementById(id) : null;
    let section = target?.closest("main > section");
    if (section) {
      setOpen(section, true);
      target.scrollIntoView({ block: "start" });
    }
  };
  window.addEventListener("hashchange", openFromHash);
  openFromHash();
}

/**
 * The search field at the top: shows only the settings whose text matches
 * every word typed, with their sections open. Clearing it (or Escape) puts
 * the sections back as they were.
 */
function initSettingsSearch() {
  let input = $("#settings-search");
  let main = $("main");
  let sections = [...document.querySelectorAll("main > section")];
  let textOf = el =>
    [el.textContent, ...[...el.querySelectorAll("[placeholder], [aria-label], [title]")].flatMap(e => [
      e.getAttribute("placeholder"),
      e.getAttribute("aria-label"),
      e.getAttribute("title"),
    ])]
      .join(" ")
      .toLowerCase();
  let search = () => {
    let words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    main.classList.toggle("searching", words.length > 0);
    let found = 0;
    for (let section of sections) {
      // A match on the section's name, or on data-search (other words people
      // might search for, like "startup"), shows the whole section, unless
      // some of its settings match on their own: then only those.
      let heading = textOf(section.querySelector(":scope > h2")) + " " + (section.dataset.search ?? "");
      let children = [...section.querySelector(".section-body").children];
      let matches = text => !words.length || words.every(word => text.includes(word));
      let own = children.map(child => matches(textOf(child)));
      let whole = !own.some(Boolean) && matches(heading);
      let shown = 0;
      children.forEach((child, i) => {
        let match = own[i] || whole;
        child.classList.toggle("search-miss", !match);
        shown += match;
      });
      section.classList.toggle("search-miss", !shown);
      found += shown > 0;
    }
    $("#search-empty").hidden = !words.length || found > 0;
  };
  input.addEventListener("input", search);
  input.addEventListener("keydown", event => {
    if (event.key == "Escape" && input.value) {
      event.preventDefault();
      input.value = "";
      search();
    }
  });
}

function init() {
  initSections();
  initSettingsSearch();
  let updaters = [];

  updaters.push(
    bindSegmented(
      "mode",
      () => (Services.prefs.getStringPref(PREFS.mode, "dark") == "light" ? "light" : "dark"),
      mode => Services.prefs.setStringPref(PREFS.mode, mode)
    )
  );
  updaters.push(buildBaseSwatches($("#base-swatches")));
  updaters.push(buildSwatches($("#accent-swatches"), PREFS.color, DEFAULTS.color));
  updaters.push(buildSwatches($("#secondary-swatches"), PREFS.secondary, DEFAULTS.secondary));
  updaters.push(
    bindSwitch(
      "two-tone",
      () => Services.prefs.getBoolPref(PREFS.twoTone, true),
      on => Services.prefs.setBoolPref(PREFS.twoTone, on)
    )
  );
  updaters.push(
    bindSwitch(
      "force-dark",
      () => Services.prefs.getBoolPref(DARK_PREFS.enabled, true),
      on => Services.prefs.setBoolPref(DARK_PREFS.enabled, on)
    )
  );
  updaters.push(() => {
    setDependent("force-dark", Services.prefs.getStringPref(PREFS.mode, "dark") != "light");
  });
  initFonts(updaters);
  updaters.push(
    bindChoice(
      "glow",
      () => Services.prefs.getStringPref(PREFS.glow, "subtle"),
      value => Services.prefs.setStringPref(PREFS.glow, value)
    )
  );
  updaters.push(() => {
    $("#secondary-row").hidden = !Services.prefs.getBoolPref(PREFS.twoTone, true);
  });
  updaters.push(() => {
    let root = document.documentElement;
    let accent = getColor(PREFS.color, DEFAULTS.color);
    let secondary = getColor(PREFS.secondary, DEFAULTS.secondary);
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--on-accent", textOn(accent));
    root.style.setProperty(
      "--accent-2",
      Services.prefs.getBoolPref(PREFS.twoTone, true) ? secondary : accent
    );
  });

  updaters.push(
    bindSegmented(
      "tabs",
      () => (Services.prefs.getBoolPref("sidebar.verticalTabs", true) ? "vertical" : "horizontal"),
      layout => Services.prefs.setBoolPref("sidebar.verticalTabs", layout == "vertical")
    )
  );

  updaters.push(
    bindSwitch(
      "encrypted-dns",
      () => Services.prefs.getIntPref("network.trr.mode", TRR_ON) == TRR_ON,
      on => Services.prefs.setIntPref("network.trr.mode", on ? TRR_ON : TRR_OFF)
    )
  );
  updaters.push(initDNSProvider());
  updaters.push(initPasswords());
  updaters.push(
    bindSwitch(
      "clear-cookies",
      () =>
        Services.prefs.getBoolPref("privacy.sanitize.sanitizeOnShutdown", false) &&
        Services.prefs.getBoolPref("privacy.clearOnShutdown_v2.cookiesAndStorage", false),
      on => {
        if (on) {
          Services.prefs.setBoolPref("privacy.sanitize.sanitizeOnShutdown", true);
        }
        Services.prefs.setBoolPref("privacy.clearOnShutdown_v2.cookiesAndStorage", on);
      }
    )
  );

  updaters.push(
    bindSwitch(
      "history-trusted-only",
      () => Services.prefs.getBoolPref("twotoned.history.trustedOnly", false),
      on => Services.prefs.setBoolPref("twotoned.history.trustedOnly", on)
    )
  );

  updaters.push(
    bindChoice(
      "vpn-guard",
      () => TwoTonedVPN.mode,
      mode => Services.prefs.setStringPref(VPN_PREF, mode)
    )
  );
  let vpnStatus = () => {
    let state = TwoTonedVPN.state;
    $("#vpn-status").textContent =
      TwoTonedVPN.mode == "off" || !state
        ? ""
        : state.connected
          ? `Right now: VPN connected (${state.via}).`
          : "Right now: no VPN found.";
  };
  updaters.push(vpnStatus);
  let vpnObserver = { observe: vpnStatus };
  Services.obs.addObserver(vpnObserver, VPN_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(vpnObserver, VPN_TOPIC));

  updaters.push(
    bindSwitch(
      "auto-check",
      () => Services.prefs.getBoolPref(UPDATE_PREFS.enabled, true),
      on => Services.prefs.setBoolPref(UPDATE_PREFS.enabled, on)
    )
  );
  updaters.push(
    bindSwitch(
      "link-cleaning",
      () => Services.prefs.getBoolPref("privacy.query_stripping.enabled", true),
      on => {
        Services.prefs.setBoolPref("privacy.query_stripping.enabled", on);
        Services.prefs.setBoolPref("privacy.query_stripping.enabled.pbmode", on);
      }
    )
  );
  for (let [id, pref] of [
    ["ubo-cookie-banners", "twotoned.ubo.cookieBanners"],
    ["ubo-home-network", "twotoned.ubo.homeNetwork"],
  ]) {
    // TwoTonedUBO changes uBlock Origin's lists when these change.
    updaters.push(
      bindSwitch(
        id,
        () => Services.prefs.getBoolPref(pref, true),
        on => Services.prefs.setBoolPref(pref, on)
      )
    );
  }
  updaters.push(
    bindSwitch(
      "private-max",
      () => Services.prefs.getBoolPref("privacy.resistFingerprinting.pbmode", true),
      on => Services.prefs.setBoolPref("privacy.resistFingerprinting.pbmode", on)
    )
  );
  updaters.push(
    bindSwitch(
      "letterboxing",
      () => Services.prefs.getBoolPref("privacy.resistFingerprinting.letterboxing", false),
      on => Services.prefs.setBoolPref("privacy.resistFingerprinting.letterboxing", on)
    ),
    () => setDependent("letterboxing", Services.prefs.getBoolPref("privacy.resistFingerprinting.pbmode", true))
  );
  updaters.push(
    bindChoice(
      "fingerprinting-level",
      () => Services.prefs.getStringPref("twotoned.fingerprinting.level", "standard"),
      value => Services.prefs.setStringPref("twotoned.fingerprinting.level", value)
    )
  );
  updaters.push(
    bindSwitch(
      "clipboard-alerts",
      () => Services.prefs.getBoolPref("twotoned.clipboard.alerts", true),
      on => Services.prefs.setBoolPref("twotoned.clipboard.alerts", on)
    )
  );
  updaters.push(
    bindSelect(
      "clipboard-clear",
      () => Services.prefs.getIntPref("twotoned.clipboard.clearAfterSeconds", 0),
      value => Services.prefs.setIntPref("twotoned.clipboard.clearAfterSeconds", value)
    )
  );
  updaters.push(
    bindSelect(
      "permission-expiry",
      () => Services.prefs.getIntPref("twotoned.permissions.expireHours", 168),
      value => Services.prefs.setIntPref("twotoned.permissions.expireHours", value)
    )
  );
  initUpdates();
  initSafety();
  initMaxSafety();
  initNotes();
  updaters.push(
    bindSegmented(
      "notesside",
      () => TwoTonedNotes.side,
      side => Services.prefs.setStringPref(NOTES_PREFS.side, side)
    ),
    bindSegmented(
      "notesstyle",
      () => TwoTonedNotes.style,
      style => Services.prefs.setStringPref(NOTES_PREFS.style, style)
    )
  );
  updaters.push(
    bindChoice(
      "lock-mode",
      () => TwoTonedLock.mode,
      mode => Services.prefs.setStringPref(LOCK_PREFS.mode, mode)
    ),
    bindSelect(
      "lock-after",
      () => TwoTonedLock.after,
      minutes => Services.prefs.setIntPref(LOCK_PREFS.after, minutes)
    ),
    bindSwitch(
      "lock-sleep",
      () => Services.prefs.getBoolPref(LOCK_PREFS.sleep, true),
      on => Services.prefs.setBoolPref(LOCK_PREFS.sleep, on)
    ),
    () => {
      for (let row of document.querySelectorAll(".lock-option")) {
        row.hidden = TwoTonedLock.mode == "off";
      }
    }
  );
  $("#lock-now").addEventListener("click", () => TwoTonedLock.lockNow());
  updaters.push(
    bindSwitch(
      "sync-settings",
      () => Services.prefs.getBoolPref(SYNC_PREFS.settings, true),
      on => Services.prefs.setBoolPref(SYNC_PREFS.settings, on)
    )
  );
  initSiteCheck();
  initSites();
  initSearch(updaters);
  initCustomizations(updaters);
  initStartup(updaters);
  initNewTab(updaters);
  initMenu(updaters);
  initAccount();
  initClaude();
  initData();
  initExport();

  let refresh = () => updaters.forEach(update => update());
  refresh();

  const watched = [
    "twotoned.",
    "browser.startup.",
    "sidebar.verticalTabs",
    "network.trr.mode",
    "privacy.sanitize.sanitizeOnShutdown",
    "privacy.clearOnShutdown_v2.cookiesAndStorage",
    "privacy.query_stripping.enabled",
    "privacy.resistFingerprinting.pbmode",
    "extensions.unifiedExtensions.button.always_visible",
    "browser.tabs.fadeOutExplicitlyUnloadedTabs",
    "media.videocontrols.picture-in-picture.",
  ];
  let observer = { observe: refresh };
  for (let pref of watched) {
    Services.prefs.addObserver(pref, observer);
  }
  window.addEventListener("unload", () => {
    for (let pref of watched) {
      Services.prefs.removeObserver(pref, observer);
    }
  });
}

init();

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * TwoToned's new tab page. A privileged page (chrome://), set as the new tab
 * by TwoTonedUI. Its settings are in about:twotoned#newtab.
 */

const { TwoTonedNewTab, NEWTAB_PREFS, NEWTAB_TOPIC, MAX_SHORTCUTS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedNewTab.sys.mjs"
);
const { TwoTonedSpotlight, SEARCH_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSpotlight.sys.mjs"
);
const { TwoTonedShortcuts, formatShortcut } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedShortcuts.sys.mjs"
);

const $ = id => document.getElementById(id);
const chromeWin = () => window.browsingContext.topChromeWindow;
let imageURL = null;

/** The TwoToned footer, and the glow behind plain and accent backgrounds (not over an image). */
function applySignature() {
  let image = document.body.dataset.background == "image";
  let footer = Services.prefs.getStringPref(NEWTAB_PREFS.footer, "noimage");
  $("signature").hidden = footer == "never" || (footer == "noimage" && image);
  // Over the accent color or an image the glow would only muddy it.
  document.body.toggleAttribute("no-glow", document.body.dataset.background != "plain");
}

async function applyBackground() {
  await setBackground();
  applySignature();
}

async function setBackground() {
  let background = TwoTonedNewTab.background;
  document.body.dataset.background = background;
  let dim = Math.min(80, Math.max(0, Services.prefs.getIntPref(NEWTAB_PREFS.dim, 30)));
  document.body.style.setProperty("--dim", String(dim / 100));
  if (imageURL) {
    URL.revokeObjectURL(imageURL);
    imageURL = null;
  }
  if (background == "image") {
    let blob = await TwoTonedNewTab.imageBlob();
    if (blob) {
      imageURL = URL.createObjectURL(blob);
      document.body.style.backgroundImage = `url("${imageURL}")`;
      return;
    }
    document.body.dataset.background = "plain";
  }
  document.body.style.backgroundImage = "";
}

function applySearch() {
  $("search").hidden = !Services.prefs.getBoolPref(NEWTAB_PREFS.search, true);
  let mode = Services.prefs.getStringPref(SEARCH_PREFS.shortcut, "k");
  let combo = mode == "t" ? "accel|T" : mode == "off" ? "" : TwoTonedShortcuts.get("search");
  $("search-key").textContent = combo ? formatShortcut(combo) : "";
}

function openSearch() {
  let win = chromeWin();
  TwoTonedSpotlight.open(win, { newTab: false });
}

/** Opens a link the way the click asks: this tab, or a new one with Cmd/Ctrl or the middle button. */
function openLink(url, event) {
  let win = chromeWin();
  let where = win.BrowserUtils.whereToOpenLink(event, false, true);
  win.openTrustedLinkIn(url, where);
}

function tile(item) {
  let link = document.createElement("a");
  link.className = "tile";
  link.href = item.url;
  link.title = `${item.title}\n${item.url}`;
  let icon = document.createElement("span");
  icon.className = "icon";
  let letter = (item.title || new URL(item.url).hostname).replace(/^www\./, "").charAt(0).toUpperCase();
  let img = document.createElement("img");
  img.alt = "";
  // TwoToned's own site gets its logo even before you've visited it.
  let host = new URL(item.url).hostname.replace(/^www\./, "");
  img.src = host == "twotonedstudios.com" ? "chrome://browser/content/twotoned/logo.svg" : `page-icon:${item.url}`;
  img.addEventListener("error", () => img.replaceWith(letter));
  icon.append(img);
  let title = document.createElement("span");
  title.className = "title";
  title.textContent = item.title;
  let remove = document.createElement("button");
  remove.className = "remove";
  remove.type = "button";
  remove.title = item.pinned ? "Remove this shortcut" : "Don't show this site";
  remove.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    TwoTonedNewTab.remove(item.url);
  });
  link.append(icon, title, remove);
  link.addEventListener("click", e => {
    e.preventDefault();
    openLink(item.url, e);
  });
  link.addEventListener("auxclick", e => {
    if (e.button == 1) {
      e.preventDefault();
      openLink(item.url, e);
    }
  });
  return link;
}

let renderGeneration = 0;
async function renderShortcuts() {
  let generation = ++renderGeneration;
  let nav = $("shortcuts");
  let mode = Services.prefs.getStringPref(NEWTAB_PREFS.shortcuts, "mixed");
  if (mode == "off") {
    nav.hidden = true;
    nav.replaceChildren();
    return;
  }
  let items = await TwoTonedNewTab.shortcuts();
  if (generation != renderGeneration) {
    return;
  }
  let tiles = items.map(tile);
  if (TwoTonedNewTab.pinned.length < MAX_SHORTCUTS) {
    let add = document.createElement("button");
    add.type = "button";
    add.className = "tile add";
    add.title = "Add a shortcut";
    let icon = document.createElement("span");
    icon.className = "icon";
    icon.textContent = "+";
    let label = document.createElement("span");
    label.className = "title";
    label.textContent = "Add";
    add.append(icon, label);
    add.addEventListener("click", showAddForm);
    tiles.push(add);
  }
  nav.replaceChildren(...tiles);
  nav.hidden = false;
}

function showAddForm() {
  $("add-form").hidden = false;
  $("add-error").hidden = true;
  $("add-name").value = "";
  $("add-url").value = "";
  $("add-url").focus();
}

function hideAddForm() {
  $("add-form").hidden = true;
}

$("add-form").addEventListener("submit", e => {
  e.preventDefault();
  if (TwoTonedNewTab.addPinned($("add-name").value, $("add-url").value)) {
    hideAddForm();
  } else {
    $("add-error").hidden = false;
    $("add-url").focus();
  }
});
$("add-cancel").addEventListener("click", hideAddForm);
$("add-form").addEventListener("keydown", e => {
  if (e.key == "Escape") {
    hideAddForm();
  }
});
$("search").addEventListener("click", openSearch);
$("settings").addEventListener("click", () => {
  chromeWin().switchToTabHavingURI("about:twotoned#newtab", true, {
    ignoreFragment: "whenComparingAndReplace",
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  });
});

const prefObserver = {
  observe(subject, topic, data) {
    if (data == NEWTAB_PREFS.pinned || data == NEWTAB_PREFS.blocked || data == NEWTAB_PREFS.shortcuts) {
      renderShortcuts();
    } else if (data == NEWTAB_PREFS.search || data.startsWith("twotoned.search") || data.startsWith("twotoned.shortcut")) {
      applySearch();
    } else {
      applyBackground();
    }
  },
};
const topicObserver = { observe: () => applyBackground() };
Services.prefs.addObserver("twotoned.newtab.", prefObserver);
Services.prefs.addObserver("twotoned.search.shortcut", prefObserver);
Services.prefs.addObserver("twotoned.shortcut.search", prefObserver);
Services.obs.addObserver(topicObserver, NEWTAB_TOPIC);
window.addEventListener("unload", () => {
  Services.prefs.removeObserver("twotoned.newtab.", prefObserver);
  Services.prefs.removeObserver("twotoned.search.shortcut", prefObserver);
  Services.prefs.removeObserver("twotoned.shortcut.search", prefObserver);
  Services.obs.removeObserver(topicObserver, NEWTAB_TOPIC);
  if (imageURL) {
    URL.revokeObjectURL(imageURL);
  }
});
// Come back to an up-to-date list when switching back to this tab.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState == "visible") {
    renderShortcuts();
  }
});

applyBackground();
applySearch();
renderShortcuts();

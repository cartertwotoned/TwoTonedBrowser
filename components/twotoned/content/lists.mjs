/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Lists (about:twotoned-lists, and the sidebar panel with ?sidebar).

import { DEFAULTS, PREFS, textOn } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";
import { getColor } from "chrome://browser/content/twotoned/widgets.mjs";

// The browser's shared copy, so the page and the browser agree.
const { TwoTonedLists, LISTS_TOPIC, COLORS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedLists.sys.mjs"
);

// Close to Firefox's tab group colors.
const SWATCHES = {
  blue: "#3d82f6",
  purple: "#9b5de5",
  cyan: "#06b6d4",
  green: "#22a55e",
  yellow: "#e5b400",
  orange: "#f97316",
  pink: "#ec4899",
  red: "#ef4444",
  gray: "#8b8f99",
};

const $ = selector => document.querySelector(selector);
const isSidebar = new URLSearchParams(location.search).has("sidebar");
// Which lists are folded, kept while the browser runs (TwoToned's pages have no sessionStorage).
const chromeWin = window.browsingContext?.topChromeWindow;
const collapsed = chromeWin ? (chromeWin.twotonedListsCollapsed ??= new Set()) : new Set();
let pendingRender = false;

function browserWindow() {
  return window.browsingContext?.topChromeWindow ?? Services.wm.getMostRecentWindow("navigator:browser");
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Saves a note a moment after typing stops, and when leaving the field. */
function bindNote(textarea, value, save) {
  textarea.value = value;
  let timer = null;
  let flush = () => {
    clearTimeout(timer);
    timer = null;
    if (textarea.value != value) {
      value = textarea.value;
      save(value);
    }
  };
  textarea.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(flush, 600);
  });
  textarea.addEventListener("blur", flush);
}

function fixup(text) {
  try {
    let { preferredURI } = Services.uriFixup.getFixupURIInfo(text.trim(), Ci.nsIURIFixup.FIXUP_FLAG_NONE);
    return /^https?:$/.test(preferredURI?.scheme + ":") ? preferredURI.spec : null;
  } catch {
    return null;
  }
}

function renderItem(list, item) {
  let li = $("#item-template").content.firstElementChild.cloneNode(true);
  li.querySelector(".favicon").src = `page-icon:${item.url}`;
  let link = li.querySelector(".item-title");
  link.textContent = item.title;
  link.href = item.url;
  link.title = item.url;
  link.addEventListener("click", event => {
    event.preventDefault();
    let win = browserWindow();
    let where = isSidebar && !event.metaKey && !event.ctrlKey && event.button == 0 ? "current" : "tab";
    win.openTrustedLinkIn(item.url, where);
  });
  link.addEventListener("auxclick", event => {
    if (event.button == 1) {
      event.preventDefault();
      browserWindow().openTrustedLinkIn(item.url, "tabshifted");
    }
  });
  li.querySelector(".item-host").textContent = hostOf(item.url);
  bindNote(li.querySelector(".item-note"), item.note, text => TwoTonedLists.setNote(item.guid, text));
  let remove = li.querySelector(".remove");
  remove.setAttribute("aria-label", `Remove ${item.title} from ${list.name}`);
  remove.addEventListener("click", () => TwoTonedLists.removeItem(item.guid).catch(console.error));
  return li;
}

function renderList(list) {
  let section = $("#list-template").content.firstElementChild.cloneNode(true);
  section.dataset.guid = list.guid;
  section.style.setProperty("--list-color", SWATCHES[list.color]);
  section.classList.toggle("collapsed", collapsed.has(list.guid));

  let toggle = section.querySelector(".list-toggle");
  toggle.setAttribute("aria-expanded", !collapsed.has(list.guid));
  section.querySelector(".list-name").textContent = list.name;
  section.querySelector(".count").textContent =
    `${list.items.length} ${list.items.length == 1 ? "site" : "sites"}${list.open ? " · open" : ""}`;
  toggle.addEventListener("click", () => {
    let nowCollapsed = section.classList.toggle("collapsed");
    toggle.setAttribute("aria-expanded", !nowCollapsed);
    if (nowCollapsed) {
      collapsed.add(list.guid);
    } else {
      collapsed.delete(list.guid);
    }
  });

  let open = section.querySelector(".open");
  open.textContent = list.open ? "Go to" : "Open";
  open.title = list.open ? "Go to this list's tab group" : "Open this list as a tab group";
  open.addEventListener("click", () => TwoTonedLists.openList(browserWindow(), list.guid).catch(console.error));

  let copy = section.querySelector(".copy");
  // The sidebar is narrow, so the button says just "Copy" there.
  let copyLabel = isSidebar ? "Copy" : "Copy as text";
  copy.textContent = copyLabel;
  copy.setAttribute("aria-label", `Copy ${list.name} as text`);
  copy.addEventListener("click", () => {
    Cc["@mozilla.org/widget/clipboardhelper;1"]
      .getService(Ci.nsIClipboardHelper)
      .copyString(TwoTonedLists.asText(list));
    copy.textContent = "Copied";
    setTimeout(() => (copy.textContent = copyLabel), 2000);
  });

  let more = section.querySelector(".list-more");
  section.querySelector(".more").addEventListener("click", () => {
    more.hidden = !more.hidden;
  });
  let rename = section.querySelector(".rename");
  rename.value = list.name;
  rename.addEventListener("change", () => TwoTonedLists.renameList(list.guid, rename.value).catch(console.error));
  let colors = section.querySelector(".colors");
  for (let color of COLORS) {
    let swatch = document.createElement("button");
    swatch.type = "button";
    swatch.setAttribute("role", "radio");
    swatch.setAttribute("aria-label", color);
    swatch.setAttribute("aria-checked", color == list.color);
    swatch.style.setProperty("--swatch", SWATCHES[color]);
    swatch.addEventListener("click", () => TwoTonedLists.setColor(list.guid, color));
    colors.append(swatch);
  }
  section.querySelector(".delete").addEventListener("click", () => {
    let sites = list.items.length == 1 ? "1 site" : `${list.items.length} sites`;
    if (Services.prompt.confirm(window, "Delete list", `Delete "${list.name}" and its ${sites}? This can't be undone.`)) {
      TwoTonedLists.deleteList(list.guid).catch(console.error);
    }
  });

  bindNote(section.querySelector(".list-note"), list.note, text => TwoTonedLists.setNote(list.guid, text));
  section.querySelector(".items").replaceChildren(...list.items.map(item => renderItem(list, item)));

  let addForm = section.querySelector(".add-site");
  addForm.addEventListener("submit", async event => {
    event.preventDefault();
    let input = addForm.querySelector("input");
    let url = fixup(input.value);
    if (!url) {
      input.setCustomValidity("That doesn't look like a web address.");
      input.reportValidity();
      return;
    }
    input.setCustomValidity("");
    await TwoTonedLists.addItem(list.guid, url, hostOf(url));
    input.value = "";
  });
  return section;
}

async function render() {
  // Don't rebuild under someone typing; catch up when they leave the field.
  if (document.activeElement?.matches?.("textarea, input")) {
    pendingRender = true;
    return;
  }
  pendingRender = false;
  let lists = await TwoTonedLists.lists();
  $("#lists").replaceChildren(...lists.map(renderList));
  $("#empty").hidden = lists.length > 0;
}

function applyColors() {
  let root = document.documentElement;
  let accent = getColor(PREFS.color, DEFAULTS.color);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--on-accent", textOn(accent));
  root.style.setProperty(
    "--accent-2",
    Services.prefs.getBoolPref(PREFS.twoTone, true) ? getColor(PREFS.secondary, DEFAULTS.secondary) : accent
  );
}

function init() {
  document.body.classList.toggle("sidebar", isSidebar);
  applyColors();
  $("#new-list-form").addEventListener("submit", async event => {
    event.preventDefault();
    let input = $("#new-list-name");
    if (!input.value.trim()) {
      return;
    }
    await TwoTonedLists.createList(input.value);
    input.value = "";
    input.blur();
    render();
  });
  $("#open-page").addEventListener("click", event => {
    event.preventDefault();
    TwoTonedLists.openPage(browserWindow());
  });
  document.addEventListener("focusout", () => {
    setTimeout(() => {
      if (pendingRender) {
        render();
      }
    }, 0);
  });

  let observer = { observe: () => render() };
  Services.obs.addObserver(observer, LISTS_TOPIC);
  let prefObserver = { observe: () => applyColors() };
  Services.prefs.addObserver("twotoned.accent.", prefObserver);
  // Tab groups opening and closing change "open".
  let groupsChanged = () => render();
  let wins = [...Services.wm.getEnumerator("navigator:browser")];
  for (let win of wins) {
    win.addEventListener("TabGroupCreate", groupsChanged);
    win.addEventListener("TabGroupRemoved", groupsChanged);
  }
  window.addEventListener("unload", () => {
    Services.obs.removeObserver(observer, LISTS_TOPIC);
    Services.prefs.removeObserver("twotoned.accent.", prefObserver);
    for (let win of wins) {
      win.removeEventListener("TabGroupCreate", groupsChanged);
      win.removeEventListener("TabGroupRemoved", groupsChanged);
    }
  });
  render();
}

init();

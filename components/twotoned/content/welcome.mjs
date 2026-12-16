/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The welcome tour (about:twotoned-welcome), shown once on a new profile.

import { DEFAULTS, PREFS, textOn } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";
import { buildBaseSwatches, buildSwatches, getColor, serviceRow } from "chrome://browser/content/twotoned/widgets.mjs";

const { TwoTonedStartPages } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedStartPages.sys.mjs"
);
const { SERVICES, TwoTonedSiteCheck } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSiteCheck.sys.mjs"
);

const { TwoTonedPasswords } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedPasswords.sys.mjs"
);

const $ = selector => document.querySelector(selector);
const STEPS = ["hello", "look", "start", "safety", "safebrowsing", "passwords", "done"];
let updaters = [];

// ---- Steps ----

function show(id) {
  for (let step of STEPS) {
    $(`#${step}`).hidden = step != id;
  }
  let index = STEPS.indexOf(id);
  document.querySelectorAll(".steps li").forEach((dot, i) => {
    dot.classList.toggle("current", i == index);
    dot.classList.toggle("past", i < index);
  });
  $(`#${id} h1`).focus();
}

function current() {
  return STEPS.find(step => !$(`#${step}`).hidden);
}

function move(by) {
  let index = STEPS.indexOf(current()) + by;
  show(STEPS[Math.min(Math.max(index, 0), STEPS.length - 1)]);
}

/** This tab's browser and window. */
function tab() {
  let win = window.browsingContext.topChromeWindow;
  let browser = window.browsingContext.embedderElement;
  return { win, tab: win?.gBrowser.getTabForBrowser(browser) };
}

/** Closes the tour, or shows the new tab page if it's the window's only tab. */
function close() {
  let { win, tab: welcome } = tab();
  if (!win || !welcome) {
    window.close();
    return;
  }
  if (win.gBrowser.visibleTabs.length > 1) {
    win.gBrowser.removeTab(welcome);
  } else {
    location.replace("about:newtab");
  }
}

// ---- Look ----

function bindSegmented(attr, getValue, setValue) {
  let buttons = document.querySelectorAll(`[data-${attr}]`);
  for (let button of buttons) {
    button.addEventListener("click", () => setValue(button.dataset[attr]));
  }
  updaters.push(() => {
    let value = getValue();
    for (let button of buttons) {
      button.setAttribute("aria-checked", button.dataset[attr] == value);
    }
  });
}

function initLook() {
  bindSegmented(
    "mode",
    () => (Services.prefs.getStringPref(PREFS.mode, "dark") == "light" ? "light" : "dark"),
    mode => Services.prefs.setStringPref(PREFS.mode, mode)
  );
  bindSegmented(
    "tabs",
    () => (Services.prefs.getBoolPref("sidebar.verticalTabs", true) ? "vertical" : "horizontal"),
    layout => Services.prefs.setBoolPref("sidebar.verticalTabs", layout == "vertical")
  );
  updaters.push(buildBaseSwatches($("#base-swatches"), $("#base-label")));
  updaters.push(buildSwatches($("#accent-swatches"), PREFS.color, DEFAULTS.color));
  updaters.push(buildSwatches($("#secondary-swatches"), PREFS.secondary, DEFAULTS.secondary));
  updaters.push(() => {
    // Hidden if the two-tone highlight was turned off in Settings.
    $("#secondary-row").hidden = !Services.prefs.getBoolPref(PREFS.twoTone, true);
  });
  updaters.push(() => {
    let root = document.documentElement;
    let accent = getColor(PREFS.color, DEFAULTS.color);
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--on-accent", textOn(accent));
    root.style.setProperty(
      "--accent-2",
      Services.prefs.getBoolPref(PREFS.twoTone, true) ? getColor(PREFS.secondary, DEFAULTS.secondary) : accent
    );
  });
}

// ---- When TwoToned starts ----

function initStart() {
  let status = $("#start-status");
  for (let radio of document.querySelectorAll("input[name=start]")) {
    radio.addEventListener("change", () => TwoTonedStartPages.setMode(radio.value));
  }
  $("#start-add-form").addEventListener("submit", event => {
    event.preventDefault();
    let input = $("#start-add");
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
    TwoTonedStartPages.setPages([...pages, url]);
    input.value = "";
    status.textContent = "";
  });
  updaters.push(() => {
    let mode = TwoTonedStartPages.mode();
    for (let radio of document.querySelectorAll("input[name=start]")) {
      radio.checked = radio.value == mode;
    }
    $("#start-pages").hidden = !TwoTonedStartPages.usesPages(mode);
    let pages = TwoTonedStartPages.pages();
    $("#start-pages-list").replaceChildren(
      ...pages.map((url, i) => {
        let li = document.createElement("li");
        let name = document.createElement("span");
        name.className = "site";
        name.textContent = url;
        let remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button";
        remove.textContent = "Remove";
        remove.setAttribute("aria-label", `Remove ${url}`);
        remove.addEventListener("click", () => TwoTonedStartPages.setPages(pages.filter((_, j) => j != i)));
        li.append(name, remove);
        return li;
      })
    );
  });
}

// ---- Passwords ----

function initPasswords() {
  for (let radio of document.querySelectorAll('input[name="passwords"]')) {
    radio.addEventListener("change", () => (TwoTonedPasswords.choice = radio.value));
  }
  $("#welcome-primary").addEventListener("click", () => {
    TwoTonedPasswords.setPrimaryPassword(window.browsingContext.topChromeWindow);
    updaters.forEach(update => update());
  });
  updaters.push(() => {
    let choice = TwoTonedPasswords.choice;
    for (let radio of document.querySelectorAll('input[name="passwords"]')) {
      radio.checked = radio.value == choice;
    }
    $("#welcome-primary-row").hidden = choice != "builtin";
    let set = TwoTonedPasswords.primaryPasswordSet;
    $("#welcome-primary").hidden = set;
    $("#welcome-primary-status").textContent = set ? "Primary Password set." : "";
  });
}

// ---- Untrusted sites in burner tabs ----

function initBurner() {
  const { TwoTonedBurner, BURNER_PREFS } = ChromeUtils.importESModule(
    "resource:///modules/twotoned/TwoTonedBurner.sys.mjs"
  );
  for (let radio of document.querySelectorAll('input[name="burner-untrusted"]')) {
    radio.addEventListener("change", () => Services.prefs.setStringPref(BURNER_PREFS.untrusted, radio.value));
  }
  updaters.push(() => {
    let mode = TwoTonedBurner.untrustedMode;
    for (let radio of document.querySelectorAll('input[name="burner-untrusted"]')) {
      radio.checked = radio.value == mode;
    }
  });
}

// ---- Start ----

function init() {
  initPasswords();
  initLook();
  initStart();
  initBurner();
  $("#safety-services").replaceChildren(...SERVICES.filter(s => s.id != "google").map(serviceRow));
  $("#google-service").replaceChildren(...SERVICES.filter(s => s.id == "google").map(serviceRow));
  updaters.push(() => {
    $("#safebrowsing-status").textContent = TwoTonedSiteCheck.safeBrowsing
      ? "Safe Browsing is on."
      : "Safe Browsing is off: TwoToned's own lists only.";
  });

  for (let button of document.querySelectorAll("[data-next]")) {
    button.addEventListener("click", () => move(1));
  }
  for (let button of document.querySelectorAll("[data-back]")) {
    button.addEventListener("click", () => move(-1));
  }
  for (let button of document.querySelectorAll("[data-close]")) {
    button.addEventListener("click", close);
  }
  $("#open-settings").addEventListener("click", () => location.replace("about:twotoned"));
  for (let heading of document.querySelectorAll(".step h1")) {
    heading.tabIndex = -1;
  }

  let refresh = () => updaters.forEach(update => update());
  refresh();
  const watched = ["twotoned.", "sidebar.verticalTabs", "browser.startup.", "browser.safebrowsing.phishing.enabled"];
  let observer = { observe: refresh };
  for (let pref of watched) {
    Services.prefs.addObserver(pref, observer);
  }
  window.addEventListener("unload", () => {
    for (let pref of watched) {
      Services.prefs.removeObserver(pref, observer);
    }
  });
  show("hello");
}

init();

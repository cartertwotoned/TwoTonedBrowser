/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Controls shared by TwoToned Settings and the welcome tour.

import { BASE_PRESETS, PREFS, sanitizeColor, textOn } from "resource:///modules/twotoned/TwoTonedAccent.sys.mjs";

const { TwoTonedSiteCheck } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSiteCheck.sys.mjs"
);

export const PRESETS = [
  ["TwoToned Blue", "#1FB0E6"],
  ["TwoToned Purple", "#8B4FC9"],
  ["Teal", "#14B8A6"],
  ["Green", "#22C55E"],
  ["Gold", "#EAB308"],
  ["Orange", "#F97316"],
  ["Pink", "#EC4899"],
  ["Red", "#EF4444"],
];

export function getColor(pref, fallback) {
  return sanitizeColor(Services.prefs.getStringPref(pref, ""), fallback);
}

/** Builds a row of preset swatches plus a custom color picker. */
export function buildSwatches(container, pref, fallback) {
  let buttons = PRESETS.map(([name, hex]) => {
    let button = document.createElement("button");
    button.type = "button";
    button.className = "swatch";
    button.setAttribute("role", "radio");
    button.title = name;
    button.setAttribute("aria-label", name);
    button.dataset.color = hex;
    button.style.backgroundColor = hex;
    button.addEventListener("click", () => Services.prefs.setStringPref(pref, hex));
    container.append(button);
    return button;
  });

  let custom = document.createElement("label");
  custom.className = "swatch custom";
  custom.title = "Custom color";
  let input = document.createElement("input");
  input.type = "color";
  input.setAttribute("aria-label", "Custom color");
  input.addEventListener("input", () => Services.prefs.setStringPref(pref, input.value));
  custom.append(input);
  container.append(custom);

  let update = () => {
    let current = getColor(pref, fallback);
    let isPreset = false;
    for (let button of buttons) {
      let selected = button.dataset.color == current;
      isPreset ||= selected;
      button.setAttribute("aria-checked", selected);
      button.style.color = textOn(button.dataset.color);
    }
    custom.toggleAttribute("selected", !isPreset);
    custom.style.backgroundColor = isPreset ? "" : current;
    input.value = current.toLowerCase();
  };
  update();
  return update;
}

/**
 * The browser's main color for the mode in use: TwoToned's own, a few
 * presets, or any color. Dark and light mode each keep their own. The label
 * names the mode being chosen for.
 */
export function buildBaseSwatches(container, label) {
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
    label.textContent = mode == "light" ? "Browser color in light mode" : "Browser color in dark mode";
  };
}

/** A key field for one site-check service, with Show, Test key and how to get one. */
export function serviceRow(service) {
  let row = document.createElement("div");
  row.className = "row column service";

  let label = document.createElement("div");
  label.className = "label";
  let title = document.createElement("label");
  title.className = "title";
  title.htmlFor = `key-${service.id}`;
  title.textContent = service.name;
  let about = document.createElement("span");
  about.className = "subtle";
  about.textContent = `Finds ${service.finds}. ${service.terms}${service.also ? ` ${service.also}` : ""}`;
  label.append(title, about);

  let field = document.createElement("div");
  field.className = "key-field";
  let input = document.createElement("input");
  input.type = "password";
  input.id = `key-${service.id}`;
  input.className = "text";
  input.placeholder = "Paste your key";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.value = TwoTonedSiteCheck.key(service.id);
  let show = document.createElement("button");
  show.type = "button";
  show.className = "button";
  show.textContent = "Show";
  show.addEventListener("click", () => {
    let hidden = input.type == "password";
    input.type = hidden ? "text" : "password";
    show.textContent = hidden ? "Hide" : "Show";
  });
  let test = document.createElement("button");
  test.type = "button";
  test.className = "button";
  test.textContent = "Test key";
  let status = document.createElement("span");
  status.className = "subtle key-status";
  status.setAttribute("role", "status");
  let save = () => {
    if (input.value.trim() != TwoTonedSiteCheck.key(service.id)) {
      TwoTonedSiteCheck.setKey(service.id, input.value);
      status.textContent = input.value.trim() ? "Saved. Sites will be checked with it." : "Removed.";
    }
  };
  input.addEventListener("change", save);
  test.addEventListener("click", async () => {
    let key = input.value.trim();
    if (!key) {
      status.textContent = "Paste a key first.";
      return;
    }
    save();
    test.disabled = true;
    status.textContent = "Testing…";
    let error = await TwoTonedSiteCheck.testKey(service.id, key);
    test.disabled = false;
    status.textContent = error ?? "The key works.";
  });
  field.append(input, show, test);

  let how = document.createElement("details");
  let summary = document.createElement("summary");
  summary.textContent = "How to get a key";
  let steps = document.createElement("ol");
  for (let step of service.steps) {
    let li = document.createElement("li");
    li.textContent = step;
    steps.append(li);
  }
  let links = document.createElement("p");
  links.className = "subtle";
  let link = (href, text) => {
    let a = document.createElement("a");
    a.href = href;
    a.textContent = text;
    // Settings is a privileged page, so a target="_blank" link opens a tab
    // that stays blank. Open it as an ordinary web page in a new tab instead.
    a.addEventListener("click", e => {
      e.preventDefault();
      window.browsingContext.topChromeWindow.openWebLinkIn(href, "tab", { inBackground: false });
    });
    return a;
  };
  links.append(link(service.keyPage, "Get a key"), " · ", link(service.homepage, `About ${service.name}`));
  how.append(summary, steps, links);

  row.append(label, field, status, how);
  return row;
}

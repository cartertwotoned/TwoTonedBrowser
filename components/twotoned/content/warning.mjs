/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * about:twotoned-warning: shown by TwoTonedSafety in place of a page on a
 * dangerous site, a lookalike address or a brand new domain. With ?check=1
 * it first shows "Checking this site" while the services the user added
 * keys for are asked (TwoTonedSiteCheck), then opens the page or warns. The stopped
 * address comes in the query (?url=), but whether and why it's stopped is
 * worked out again here by the browser. Web pages can't open this page
 * themselves.
 *
 * With ?vpn=1 it's the VPN guard's page (TwoTonedVPN): no VPN is connected.
 * It goes on to the page by itself as soon as one connects.
 */

const { TwoTonedSafety, siteOf } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSafety.sys.mjs"
);
const { TwoTonedSiteCheck } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSiteCheck.sys.mjs"
);
const { TwoTonedDomainAge } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedDomainAge.sys.mjs"
);
const { TwoTonedVPN, VPN_TOPIC } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedVPN.sys.mjs"
);

const $ = selector => document.querySelector(selector);

function stoppedURL() {
  let url = new URLSearchParams(location.search).get("url") ?? "";
  try {
    let uri = Services.io.newURI(url);
    return ["http", "https"].includes(uri.scheme) ? uri : null;
  } catch {
    return null;
  }
}

function goBack() {
  if (history.length > 1) {
    history.back();
  } else {
    location.replace("about:home");
  }
}

/** Fills an element with text, with the given names in bold. */
function setText(element, parts) {
  element.replaceChildren(
    ...parts.map(part => {
      if (typeof part == "string") {
        return part;
      }
      let strong = document.createElement("strong");
      strong.textContent = part.bold;
      return strong;
    })
  );
}

/** Shows an address in Unicode (so look-alike letters show as they are). */
function display(host) {
  try {
    return Cc["@mozilla.org/network/idn-service;1"]
      .getService(Ci.nsIIDNService)
      .convertACEtoUTF8(host);
  } catch {
    return host;
  }
}

/** Shows "Checking this site" while the services answer. */
async function runChecks(uri, isPrivate) {
  let host = uri.asciiHost;
  document.body.classList.add("checking");
  document.title = `Checking ${display(host)}`;
  $(".warning-icon").textContent = "…";
  $("#warning-heading").textContent = "Checking this site";
  setText($("#explain"), [
    "Before ",
    { bold: display(host) },
    " opens, TwoToned is asking the services you added keys for whether it's safe. " +
      "Only the site's address is sent to them.",
  ]);
  $("#url").textContent = uri.spec;
  $("#open-anyway").hidden = true;
  $("#go-back").addEventListener("click", goBack);
  $("#footnote").textContent =
    "Sites that pass aren't checked again for 30 days. You can change this in TwoToned Settings › Safety.";

  let rows = new Map();
  for (let service of TwoTonedSiteCheck.active) {
    let li = document.createElement("li");
    let name = document.createElement("span");
    name.textContent = service.name;
    let state = document.createElement("span");
    state.className = "state";
    state.textContent = "Waiting…";
    li.append(name, state);
    rows.set(service.id, state);
  }
  $("#check-list").replaceChildren(...[...rows.values()].map(state => state.parentNode));
  $("#check-list").hidden = false;

  let text = {
    checking: () => "Checking…",
    safe: () => "No problems found",
    unsafe: () => "Reported",
    failed: message => `Couldn't check: ${message}`,
  };
  let progress = (id, state, message) => {
    let row = rows.get(id);
    if (row) {
      row.textContent = text[state](message);
      row.classList.toggle("unsafe", state == "unsafe");
    }
  };

  let site = siteOf(host);
  await Promise.all([
    TwoTonedSiteCheck.check(uri.spec, isPrivate, progress),
    // The new-domain lookup, which would otherwise have held the page.
    TwoTonedSafety.needsAgeLookup(host, site, isPrivate, window.browsingContext.originAttributes.userContextId)
      ? TwoTonedDomainAge.lookUp(site, isPrivate)
      : null,
  ]);
}

async function init() {
  let uri = stoppedURL();
  if (!uri) {
    goBack();
    return;
  }
  let isPrivate = window.browsingContext.usePrivateBrowsing;
  if (new URLSearchParams(location.search).has("vpn")) {
    await showNoVPN(uri, isPrivate);
    return;
  }
  let reason = TwoTonedSafety.assess(uri.spec, isPrivate);
  let checking = new URLSearchParams(location.search).has("check");
  if (!reason && checking && TwoTonedSiteCheck.needsCheck(uri.spec, isPrivate)) {
    await runChecks(uri, isPrivate);
    reason = TwoTonedSafety.assess(uri.spec, isPrivate);
  }
  if (!reason) {
    // Allowed since, or nothing wrong after all.
    location.replace(uri.spec);
    return;
  }
  let browserId = window.browsingContext.top.browserId;
  let open = () => {
    TwoTonedSafety.allow(reason, {
      browserId,
      isPrivate,
      remember: reason.kind != "listed" || $("#remember").checked,
    });
    location.replace(uri.spec);
  };
  let host = display(reason.host);
  let site = display(reason.site);
  $("#url").textContent = uri.spec;
  if (checking) {
    // The checking screen was shown: back to a warning.
    document.body.classList.remove("checking");
    $(".warning-icon").textContent = "!";
    $("#check-list").hidden = true;
    $("#open-anyway").hidden = false;
  } else {
    $("#go-back").addEventListener("click", goBack);
  }

  if (reason.kind == "listed") {
    showListed(reason, host, open, isPrivate);
  } else if (reason.kind == "reported") {
    showReported(reason, host, open);
  } else {
    document.body.classList.add("caution");
    let later = isPrivate
      ? "TwoToned won't warn you about it again until private windows close."
      : "TwoToned won't warn you about it again for 30 days.";
    if (reason.kind == "lookalike") {
      showLookalike(reason, host, site, open, later);
    } else {
      showNew(reason, site, open, later);
    }
  }
  document.querySelector(".buttons:not([hidden]) .primary")?.focus();
}

function showListed(reason, host, open, isPrivate) {
  document.title = `Dangerous site blocked: ${host}`;
  $("#warning-heading").textContent = "This site may be dangerous";
  setText($("#explain"), [
    { bold: host },
    ` is on a list of sites known for malware, phishing or scams (${reason.list.name}). ` +
      "TwoToned stopped the page before anything was sent to the site.",
  ]);
  $("#remember-label").textContent = isPrivate
    ? `Don't warn me about ${reason.domain} again until private windows close`
    : `Don't warn me about ${reason.domain} for 30 days`;
  $("#open-anyway").addEventListener("click", () => {
    $("#first-choice").hidden = true;
    $("#confirm").hidden = false;
    $("#cancel").focus();
  });
  $("#cancel").addEventListener("click", () => {
    $("#confirm").hidden = true;
    $("#first-choice").hidden = false;
    $("#open-anyway").focus();
  });
  $("#open-site").addEventListener("click", open);

  let link = document.createElement("a");
  link.href = reason.list.homepage;
  link.textContent = "the list's maintainer";
  $("#footnote").replaceChildren(
    "Sites are checked against the list on your computer. TwoToned doesn't send the sites " +
      "you visit anywhere. If this site is listed by mistake, you can report it to ",
    link,
    "."
  );
}

function showReported(reason, host, open) {
  document.title = `Dangerous site blocked: ${host}`;
  $("#warning-heading").textContent = "This site was reported as dangerous";
  let parts = [{ bold: host }, " was reported by "];
  reason.reports.forEach(({ name, detail }, i) => {
    if (i) {
      parts.push(i == reason.reports.length - 1 ? " and " : ", ");
    }
    parts.push({ bold: name });
    if (detail) {
      parts.push(` (${detail})`);
    }
  });
  parts.push(". TwoToned stopped the page before anything was sent to the site.");
  setText($("#explain"), parts);
  $("#remember-row").hidden = true;
  $("#open-anyway").addEventListener("click", () => {
    $("#first-choice").hidden = true;
    $("#confirm").hidden = false;
    $("#cancel").focus();
  });
  $("#cancel").addEventListener("click", () => {
    $("#confirm").hidden = true;
    $("#first-choice").hidden = false;
    $("#open-anyway").focus();
  });
  $("#open-site").addEventListener("click", open);
  $("#footnote").textContent =
    "TwoToned checked this site with the services you added keys for in TwoToned Settings › Safety. " +
    "Sites they report warn every time; opening it anyway lasts until this tab goes to another site.";
}

function showLookalike(reason, host, site, open, later) {
  let target = display(reason.target);
  // pаypal.com (Cyrillic а) looks just like paypal.com, so show its real
  // address, xn--pypal-4ve.com, too.
  let real = site != reason.site ? `${site} (${reason.site})` : site;
  document.title = `Lookalike address: ${host}`;
  $("#warning-heading").textContent = `This might not be ${target}`;
  let how = {
    letters: [{ bold: real }, " uses letters that look like the ones in ", { bold: target }, "."],
    typo: [{ bold: site }, " is one letter away from ", { bold: target }, "."],
    prefix: [
      "This address starts with ",
      { bold: target },
      ", but the site is really ",
      { bold: site },
      ".",
    ],
    brand: [{ bold: site }, " uses the name of ", { bold: target }, " but is a different site."],
  }[reason.how];
  setText($("#explain"), [
    ...how,
    " Fake sites use addresses like this to collect passwords and payment details.",
  ]);

  let goTarget = $("#go-back");
  goTarget.textContent = `Go to ${target}`;
  goTarget.replaceWith(goTarget.cloneNode(true)); // drop the Go back handler
  $("#go-back").addEventListener("click", () => location.replace(`https://${reason.target}/`));
  let proceed = $("#open-anyway");
  proceed.textContent = `Continue to ${reason.site}`;
  proceed.addEventListener("click", open);
  $("#footnote").textContent =
    `TwoToned compares addresses with the 10,000 most linked-to sites, on your computer. ${later} ` +
    "You can turn this check off in TwoToned Settings › Safety.";
}

/** The VPN guard: no VPN is connected. */
async function showNoVPN(uri, isPrivate) {
  let userContextId = window.browsingContext.originAttributes.userContextId;
  let proceed = () => location.replace(uri.spec);
  let needed = () => TwoTonedVPN.applies(isPrivate, userContextId) && !TwoTonedVPN.state?.connected;
  if (!TwoTonedVPN.state) {
    document.title = "Checking for a VPN";
    $("#warning-heading").textContent = "Checking for a VPN…";
    $("#first-choice").hidden = true;
    await TwoTonedVPN.check();
    $("#first-choice").hidden = false;
  }
  if (!needed()) {
    proceed();
    return;
  }
  let site = display(siteOf(uri.asciiHost));
  document.body.classList.add("caution");
  document.title = "No VPN connected";
  $("#warning-heading").textContent = "No VPN connected";
  setText($("#explain"), [
    "TwoToned didn't find a VPN. Without one, ",
    { bold: site },
    " sees your real IP address, which shows roughly where you are, and your internet provider can see " +
      "which sites you open. Connect your VPN and this page continues by itself.",
  ]);
  $("#url").textContent = uri.spec;

  let browserId = window.browsingContext.top.browserId;
  $("#go-back").addEventListener("click", goBack);
  let once = $("#open-anyway");
  once.textContent = "Continue without VPN";
  once.addEventListener("click", () => {
    TwoTonedVPN.allowOnce(browserId, siteOf(uri.asciiHost));
    proceed();
  });
  let buttons = $("#first-choice");
  let windowWide = document.createElement("button");
  windowWide.type = "button";
  windowWide.className = "button";
  windowWide.textContent = "Don't ask in this window";
  windowWide.addEventListener("click", () => {
    TwoTonedVPN.allowWindow(window.browsingContext.topChromeWindow);
    proceed();
  });
  let again = document.createElement("button");
  again.type = "button";
  again.className = "button";
  again.textContent = "Check again";
  again.addEventListener("click", async () => {
    again.disabled = true;
    await TwoTonedVPN.check();
    again.disabled = false;
    if (!needed()) {
      proceed();
    }
  });
  buttons.append(again, windowWide);

  // Continue as soon as a VPN connects.
  let observer = {
    observe() {
      if (!needed()) {
        proceed();
      }
    },
  };
  Services.obs.addObserver(observer, VPN_TOPIC);
  window.addEventListener("unload", () => Services.obs.removeObserver(observer, VPN_TOPIC));

  $("#footnote").textContent =
    "This asks before new pages open. It doesn't stop tabs that are already open or the browser's own " +
    "background connections: for that, use your VPN app's kill switch. TwoToned can't see a VPN that runs " +
    "on your router, or iCloud Private Relay. You can change or turn off this check in TwoToned Settings › Privacy.";
  $("#go-back").focus();
}

function showNew(reason, site, open, later) {
  document.title = `New site: ${site}`;
  $("#warning-heading").textContent = "This site is brand new";
  let age =
    reason.days == 0 ? "today" : reason.days == 1 ? "yesterday" : `${reason.days} days ago`;
  setText($("#explain"), [
    { bold: site },
    ` was registered ${age}. Scam and phishing sites are often only days or weeks old. ` +
      "Be careful before entering passwords, payment details or personal information.",
  ]);
  let proceed = $("#open-anyway");
  proceed.textContent = "Continue";
  proceed.addEventListener("click", open);
  $("#footnote").textContent =
    `The date comes from the domain's registry. ${later} ` +
    "You can turn this check off in TwoToned Settings › Safety.";
}

init();

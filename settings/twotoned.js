/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// TwoToned Browser defaults. Applied after arkenfox (settings/arkenfox/user.js),
// so anything here wins. These are defaults: users can change them in Settings.

// ---- Session and history: keep them (arkenfox would start blank) ----
pref("browser.startup.page", 3);                 // restore previous session
pref("browser.sessionstore.resume_from_crash", true);
// Firefox migrates its old clear-on-shutdown prefs on first run, and the old
// "history" default (true) would turn on wiping history and open tabs at quit.
// Mark the migration done so the v2 prefs below are what counts.
pref("privacy.sanitize.clearOnShutdown.hasMigratedToNewPrefs3", true);
pref("privacy.sanitize.cpd.hasMigratedToNewPrefs3", true);
pref("privacy.clearOnShutdown.history", false);
pref("privacy.clearOnShutdown.downloads", false);
pref("privacy.clearOnShutdown_v2.browsingHistoryAndDownloads", false);
pref("privacy.clearOnShutdown_v2.historyFormDataAndDownloads", false);

// ---- Cookies: deleted on close unless the site is allowed (Stage 2 adds the menu toggle) ----
pref("privacy.sanitize.sanitizeOnShutdown", true);
pref("privacy.clearOnShutdown_v2.cookiesAndStorage", true);

// ---- Encrypted connections only (also locked by policy) ----
pref("dom.security.https_only_mode", true);
pref("dom.security.https_only_mode_ever_enabled", true);

// ---- Always-on privacy (no setting; none of these change how sites work) ----
// Encrypted Client Hello: hides the site's name from the network, on sites that publish ECH keys.
pref("network.dns.echconfig.enabled", true);
pref("network.dns.http3_echconfig.enabled", true);
// Bounce tracking protection: deletes data of sites that only bounce you
// through redirects to track you. Trusted sites are exempt (TwoTonedSites).
pref("privacy.bounceTrackingProtection.mode", 1);
// Global Privacy Control: tells sites not to sell or share your data.
pref("privacy.globalprivacycontrol.enabled", true);
pref("privacy.globalprivacycontrol.pbmode.enabled", true);
// No OCSP lookups, which tell the certificate's issuer which sites you visit.
// CRLite (on, from arkenfox) checks revocation on this computer instead;
// stapled OCSP answers sent by the site itself are still used.
pref("security.OCSP.enabled", 0);
pref("security.OCSP.require", false);
pref("security.ssl.enable_ocsp_stapling", true);
// WebRTC (video calls) never shares this computer's local network addresses.
pref("media.peerconnection.ice.no_host", true);

// ---- Encrypted DNS: Quad9 by default (free, no account, blocks known malware domains) ----
pref("network.trr.mode", 3);                     // DNS over HTTPS only, no fallback
// The provider is chosen in TwoToned Settings; TwoTonedDNS sets network.trr.uri,
// custom_uri and bootstrapAddr from it (these are the values before it runs).
pref("network.trr.uri", "https://dns.quad9.net/dns-query");
pref("network.trr.custom_uri", "https://dns.quad9.net/dns-query");
pref("network.trr.bootstrapAddr", "9.9.9.9");
pref("twotoned.dns.provider", "quad9");          // quad9, quad9Unfiltered, cloudflare, nextdns, custom
pref("twotoned.dns.nextdns", "");                // NextDNS configuration ID (not synced)
pref("twotoned.dns.custom", "");                 // custom DNS over HTTPS address (not synced)

// ---- Passwords (TwoTonedPasswords.sys.mjs) ----
pref("twotoned.passwords.choice", "");           // "", separate, builtin
pref("twotoned.passwords.reminded", false);      // the one-time Primary Password reminder was shown
pref("twotoned.passwords.osAuth", 0);            // TwoTonedPasswords turned on asking for the computer password
pref("network.trr.default_provider_uri", "https://dns.quad9.net/dns-query");

// ---- Tracking protection and link cleaning ----
pref("browser.contentblocking.category", "strict");
pref("privacy.query_stripping.enabled", true);
pref("privacy.query_stripping.enabled.pbmode", true);
pref("privacy.fingerprintingProtection", true);   // balanced, in normal windows
pref("privacy.fingerprintingProtection.pbmode", true);
// Private windows: the strongest mode (resist fingerprinting). Settings can turn it off.
pref("privacy.resistFingerprinting.pbmode", true);
pref("privacy.resistFingerprinting.letterboxing", false);   // Settings › Privacy switch
pref("twotoned.fingerprinting.level", "standard");          // normal windows: standard, strong or blend (TwoTonedSites)
// Common tracking parameters, on top of Firefox's own list.
pref("privacy.query_stripping.strip_list", "utm_source utm_medium utm_campaign utm_term utm_content utm_id utm_name utm_reader utm_referrer utm_social utm_brand fbclid gclid gclsrc dclid gbraid wbraid msclkid yclid twclid ttclid li_fat_id igshid mc_cid mc_eid _hsenc _hsmi __hssc __hstc __hsfp hsctatracking oly_anon_id oly_enc_id vero_conv vero_id rb_clickid s_cid _openstat mkt_tok wickedid epik ck_subscriber_id");
// Clipboard alerts on; clearing the clipboard after copies is off (seconds, 0 = off).
pref("twotoned.clipboard.alerts", true);
pref("twotoned.clipboard.clearAfterSeconds", 0);
// Dark mode makes websites dark too: their own dark mode, or darkened by
// TwoToned. twotoned.forceDark.off lists sites shown in their own colors.
pref("twotoned.forceDark.enabled", true);
pref("twotoned.forceDark.off", "");
// Per-site accounts: new tabs open a site in the account used last for it
// (TwoTonedAccounts.sys.mjs, patches/0009-account-switcher.patch).
pref("privacy.containers.switchDuringNavigation.enabled", true);
// Remembered camera, mic, location and screen permissions expire (hours, 0 = never).
pref("twotoned.permissions.expireHours", 168);
// Per-site choices from the TwoToned menu (comma-separated base domains).
// What opens at startup (TwoTonedStartPages): the chosen pages, and which choice.
pref("twotoned.startup.pages", "[]");
pref("twotoned.startup.mode", "newtab");
pref("twotoned.theme.darkBase", ""); // "" = TwoToned's own
pref("twotoned.theme.lightBase", "");
pref("twotoned.history.trustedOnly", false); // keep history only for trusted sites
// Extra uBlock Origin lists (TwoTonedUBO): home network protection, cookie notice hiding.
pref("twotoned.ubo.homeNetwork", true);
pref("twotoned.ubo.cookieBanners", true);
pref("twotoned.ubo.setup", 0);
pref("twotoned.vpn.guard", "off"); // off by default: no VPN checks at all
pref("twotoned.sites.relaxed", "");
pref("twotoned.sites.fixed", "");
// Trusted sites and their toggles, mirrored from site permissions so they sync.
pref("twotoned.sites.synced", "");
// Extra site accounts (names and colors, never logins), mirrored so they sync.
pref("twotoned.accounts.synced", "");
// The toolbar layout without extension buttons, so it syncs (TwoTonedToolbarSync).
pref("twotoned.toolbar.layout", "");

// ---- Look and feel: dark by default, vertical tabs ----
pref("extensions.activeThemeID", "twotoned-dark@twotoned.com");
pref("browser.theme.content-theme", 0);          // 0 = dark
pref("browser.theme.toolbar-theme", 0);
pref("layout.css.prefers-color-scheme.content-override", 0);
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);
pref("sidebar.visibility", "always-show");

// ---- TwoToned appearance (about:twotoned) ----
pref("twotoned.theme.mode", "dark");             // "dark" or "light"
pref("twotoned.accent.color", "#1FB0E6");        // TwoToned blue
pref("twotoned.accent.secondary", "#8B4FC9");    // TwoToned purple
pref("twotoned.accent.twoTone", true);           // blend both into the selected tab

// ---- Mozilla telemetry, studies and promotions off ----
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("toolkit.telemetry.server", "data:,");
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("app.normandy.api_url", "");
pref("browser.discovery.enabled", false);
pref("browser.newtabpage.activity-stream.feeds.telemetry", false);
pref("browser.newtabpage.activity-stream.telemetry", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.default.sites", "");
pref("browser.preferences.moreFromMozilla", false);
pref("browser.aboutwelcome.enabled", false);
pref("browser.shell.checkDefaultBrowser", false);
pref("extensions.getAddons.showPane", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
pref("browser.ml.enable", false);
pref("browser.ml.chat.enabled", false);
pref("browser.tabs.groups.smart.enabled", false);
pref("network.captive-portal-service.enabled", false);
pref("network.connectivity-service.enabled", false);
// Safe Browsing needs a Google key, and TwoToned ships without one. Adding
// your own in Settings turns these on (TwoTonedSiteCheck._applySafeBrowsing).
pref("browser.safebrowsing.malware.enabled", false);
pref("browser.safebrowsing.phishing.enabled", false);
pref("browser.safebrowsing.downloads.enabled", false);
// These follow each device's own Google key (TwoTonedSiteCheck), so they must
// not sync: a device without a key would switch Safe Browsing off on one with.
pref("services.sync.prefs.sync.browser.safebrowsing.malware.enabled", false);
pref("services.sync.prefs.sync.browser.safebrowsing.phishing.enabled", false);
pref("services.sync.prefs.sync.browser.safebrowsing.downloads.enabled", false);

// ---- Maximum safety (TwoTonedMaxSafety.sys.mjs): JIT, WebGL, WebAssembly, fonts ----
pref("twotoned.maxSafety.mode", "off");          // off, private (private windows and burner tabs), untrusted (those and sites you haven't trusted) or everywhere
pref("twotoned.maxSafety.blockWasm", false);     // with it on, also turn off WebAssembly
pref("twotoned.maxSafety.blockFonts", false);    // with it on, fonts sites download are off too

// ---- Safety: dangerous site warnings from a list checked on the device (TwoTonedSafety.sys.mjs) ----
pref("twotoned.safety.enabled", true);
pref("twotoned.safety.allowed", "");
// Addresses that imitate well-known sites (TwoTonedLookalike.sys.mjs), worked out on the device
pref("twotoned.safety.lookalike", true);
// Domains registered in the last 30 days: asks the domain's registry over RDAP (TwoTonedDomainAge.sys.mjs)
pref("twotoned.safety.newDomains", false); // opt-in: asks domain registries
pref("twotoned.safety.dismissed", "");
// Hold downloads from dangerous, lookalike and new sites until allowed (TwoTonedDownloads.sys.mjs)
pref("twotoned.safety.downloads", true);
// Sync TwoToned's settings with Mozilla Sync's "Settings" (TwoTonedSync.sys.mjs)
pref("twotoned.sync.settings", true);
// Claude support (TwoTonedClaude.sys.mjs): off until turned on, each session
pref("twotoned.claude.port", 47390);       // 127.0.0.1 only
// App lock (TwoTonedLock.sys.mjs): Touch ID / password / Windows Hello to see your windows
pref("twotoned.lock.mode", "off");         // off, always, private
pref("twotoned.lock.after", 5);            // minutes away (no mouse or keyboard) before locking; 0 = never
pref("twotoned.lock.onSleep", true);       // lock when the computer goes to sleep
// Site notes (TwoTonedNotes.sys.mjs): one per main domain, in the profile's notes.json
pref("twotoned.notes.side", "right");      // right, left
pref("twotoned.notes.style", "push");      // push (page gets narrower), overlay, floating
pref("twotoned.notes.width", 320);
pref("twotoned.notes.floating", "");

// Search box (TwoTonedSpotlight.sys.mjs)
pref("twotoned.search.shortcut", "k");        // k (Cmd/Ctrl+K), t (replaces Cmd/Ctrl+T), off
pref("twotoned.search.currencyRates", true);  // currency answers; fetches the ECB's daily rates when you convert
pref("twotoned.search.showHints", true);      // keyboard hint line under the results
// Result types (Settings › Search box › Show in results). Web search is always shown.
pref("twotoned.search.show.tabs", true);
pref("twotoned.search.show.bookmarks", true);
pref("twotoned.search.show.history", true);
pref("twotoned.search.show.notes", true);
pref("twotoned.search.show.actions", true);
pref("twotoned.search.show.calculator", true);
pref("twotoned.search.show.units", true);
// Site checks with the user's own API keys (TwoTonedSiteCheck.sys.mjs). Blank: TwoToned ships no keys,
// and nothing is checked until the user adds one in TwoToned Settings › Safety.
pref("twotoned.sitecheck.key.google", "");
pref("twotoned.sitecheck.key.virustotal", "");
pref("twotoned.sitecheck.key.urlhaus", "");

// ---- Updates: Firefox's updater is off; TwoToned has its own (TwoTonedUpdater.sys.mjs) ----
pref("app.update.auto", false);
pref("app.update.enabled", false);
pref("twotoned.update.enabled", true);           // check once a day; installing always asks
pref("twotoned.update.intervalHours", 24);
pref("twotoned.update.feedURL", "");             // empty = GitHub releases; must be signed either way

// ---- Memory: unload tabs when memory is low ----
pref("browser.tabs.unloadOnLowMemory", true);

// Shortcuts (TwoTonedShortcuts.sys.mjs): "modifiers|key", "" turns one off
pref("twotoned.shortcut.search", "accel|K");
pref("twotoned.shortcut.notes", "accel,alt|N");
pref("twotoned.shortcut.burner", "accel,alt|B");

// Search box, more
pref("twotoned.search.openIn", "auto");       // auto (new tab with Cmd+T), current, tab
pref("twotoned.search.results", "normal");    // few, normal, many
pref("twotoned.search.position", "middle");   // middle, top

// Site notes, more
pref("twotoned.notes.fontSize", 14);
pref("twotoned.notes.dot", true);             // dot on the TwoToned button when the site has a note

// Dark websites: levels for pages TwoToned darkens
pref("twotoned.forceDark.brightness", 100);   // percent
pref("twotoned.forceDark.contrast", 100);     // percent
pref("twotoned.forceDark.dimMedia", false);

// Safety, more
pref("twotoned.safety.newDays", 30);          // younger than this many days counts as a new site
pref("twotoned.safety.downloadLevel", "standard"); // dangerous, standard, strict

// Burner tabs
pref("twotoned.burner.color", "");            // "" matches TwoToned's second color
pref("twotoned.burner.newTabs", false);
pref("twotoned.burner.untrusted", "off");      // off, links or all: untrusted sites open in burner tabs

// ---- Sleeping tabs and video pop-out (TwoTonedTabSleep.sys.mjs, TwoTonedPopOut.sys.mjs) ----
pref("twotoned.tabs.sleepAfter", 60);           // minutes unused before a tab sleeps; 0 = never
pref("twotoned.tabs.sleepPinned", false);       // pinned tabs sleep too
pref("twotoned.tabs.awake", "[]");              // sites whose tabs never sleep
pref("media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled", true); // pop out a playing video when you leave its tab

// ---- A cleaner Firefox (TwoTonedUI.sys.mjs, content/ui.css) ----
// The hamburger menu is hidden; its items are in the TwoToned menu (order in Settings).
pref("twotoned.menu.order", "");
pref("twotoned.menu.hidden", "");
// Extensions live in the TwoToned menu; only pinned ones show on the toolbar.
pref("extensions.unifiedExtensions.button.always_visible", false);
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true); // Mozilla's "Drag important tabs here" card
pref("browser.ml.chat.sidebar", false);         // AI chatbot: sidebar, right-click menu, shortcuts
pref("browser.ml.chat.menu", false);
pref("browser.ml.chat.shortcuts", false);
pref("browser.ml.linkPreview.enabled", false);  // AI link previews
pref("browser.bookmarks.addedImportButton", true); // no "Import bookmarks" button on the bookmarks toolbar
pref("ui.new-webcompat-reporter.enabled", false);  // Help › Report broken site (sends to Mozilla)
pref("browser.referrals.enabled", false);
pref("browser.preferences.experimental.hidden", true); // Firefox Labs page in Firefox settings
pref("twotoned.defaultBrowser.asked", false);   // asks once, in the first window

// ---- New tab page (TwoTonedNewTab.sys.mjs, content/newtab.html) ----
pref("browser.startup.homepage", "chrome://browser/content/twotoned/newtab.html");
pref("twotoned.bookmarksBar.show", "newtab");  // bookmarks toolbar, when it has bookmarks: newtab, always, never
pref("twotoned.newtab.enabled", true);          // false = a blank page
pref("twotoned.newtab.background", "plain");    // plain (black, or white in light mode), accent, image
pref("twotoned.newtab.image", "");
pref("twotoned.newtab.dim", 30);                // percent of darkening over an image
pref("twotoned.newtab.search", true);
pref("twotoned.newtab.shortcuts", "mixed");     // mixed (yours, then most visited), own, off
pref("twotoned.newtab.pinned", "[{\"title\":\"TwoToned Studios\",\"url\":\"https://twotonedstudios.com/\"}]"); // removing it saves "[]", so it stays gone
pref("twotoned.newtab.blocked", "[]");
pref("twotoned.newtab.footer", "noimage");     // TwoToned footer: always, noimage (not over your image), never

// ---- Look (TwoTonedAccent.sys.mjs, content/brand.css, content/firefox-pages.css) ----
// Notes and colors for Lists (TwoTonedLists), synced; the lists are bookmarks.
pref("twotoned.lists.meta", "");
pref("twotoned.font.sans", "");                 // browser font: "" TwoToned, "system", or an installed font
pref("twotoned.font.mono", "");                 // code font, the same way
pref("twotoned.glow", "subtle");                // glow behind TwoToned's pages: subtle, strong, off

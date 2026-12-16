// VPN guard rules, clipboard masking, colors, settings import.
const { TwoTonedVPN, VPN_PREF, isLocal } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedVPN.sys.mjs");
const { BURNER_MIN } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedBurner.sys.mjs");
const { masked } = ChromeUtils.importESModule("resource:///modules/twotoned/actors/TwoTonedClipboardParent.sys.mjs");
const { sanitizeColor, baseSheet } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedAccent.sys.mjs");
const { isSettingPref } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedData.sys.mjs");

add_task(async function vpn() {
  Services.prefs.setStringPref(VPN_PREF, "off");
  ok(!TwoTonedVPN.applies(true, 0), "off: applies nowhere");
  Services.prefs.setStringPref(VPN_PREF, "private");
  ok(TwoTonedVPN.applies(true, 0) && TwoTonedVPN.applies(false, BURNER_MIN + 2), "private: private windows and burners");
  ok(!TwoTonedVPN.applies(false, 0), "private: not normal tabs");
  Services.prefs.setStringPref(VPN_PREF, "all");
  TwoTonedVPN._state = { connected: false, via: "" };
  let tab = { host: "example.com", site: "example.com", isPrivate: false, userContextId: 0, browserId: 7 };
  ok(TwoTonedVPN.holds(tab), "no VPN: a site is held");
  ok(!TwoTonedVPN.holds({ ...tab, host: "192.168.1.1" }), "a local address isn't");
  TwoTonedVPN.allowOnce(7, "example.com");
  ok(!TwoTonedVPN.holds(tab), "continue once lets that site through in that tab");
  ok(TwoTonedVPN.holds({ ...tab, host: "other.com", site: "other.com" }), "but not another site");
  ok(TwoTonedVPN.holds(tab), "and the pass ended on leaving");
  TwoTonedVPN._state = { connected: true, via: "utun4" };
  ok(!TwoTonedVPN.holds(tab), "with a VPN nothing is held");
  for (let [host, local] of [["::1", true], ["[::1]", true], ["fd00::5", true], ["fe80::1", true], ["2001:db8::1", false], ["10.0.0.2", true], ["172.32.0.1", false], ["printer.local", true], ["example.com", false]]) {
    equal(isLocal(host), local, `isLocal(${host})`);
  }
  Services.prefs.clearUserPref(VPN_PREF);
});

add_task(async function masking() {
  equal(masked("hunter2hunter2"), "“hun••••••••” (14 characters)", "a quarter at most, then dots");
  equal(masked("abc"), "“•••” (3 characters)", "nothing of a very short one");
  equal(masked("a"), "“•” (1 character)", "one character");
});

add_task(async function colors() {
  equal(sanitizeColor("#12abEF", null), "#12ABEF", "a hex color is kept");
  for (let bad of ["red", "#123", "#12345g", "#123456;}", "url(x)", 5, null]) {
    equal(sanitizeColor(bad, null), null, `refused: ${bad}`);
  }
  let dark = baseSheet("#0F172A", "#1FB0E6");
  ok(dark.includes("--lwt-accent-color: #0F172A !important"), "the sheet uses the base color");
  ok(dark.includes("--lwt-text-color: #E8EAF0"), "light text on a dark base");
  ok(baseSheet("#F5F5F5", "#1FB0E6").includes("--lwt-text-color: #1A1D26"), "dark text on a light base");
  let opens = (dark.match(/{/g) ?? []).length;
  equal((dark.match(/}/g) ?? []).length, opens, "braces balance");
});

add_task(async function import_filter() {
  ok(isSettingPref("twotoned.theme.darkBase"), "a setting can be imported");
  for (let name of ["twotoned.update.lastPublished", "twotoned.update.staleNoticed", "twotoned.history.pending", "twotoned.claude.port", "network.trr.uri", "browser.safebrowsing.phishing.enabled", "twotoned.sitecheck.key.google"]) {
    ok(!isSettingPref(name), `not importable: ${name}`);
  }
});

add_task(async function bot_block() {
  const { isBotBlock } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedBotBlock.sys.mjs");
  ok(isBotBlock(403, "AkamaiGHost"), "Akamai's Access Denied");
  ok(!isBotBlock(200, "AkamaiGHost"), "a normal Akamai page");
  ok(!isBotBlock(403, "nginx"), "another server's 403");
  ok(!isBotBlock(403, ""), "no Server header");
});

add_task(async function always_on_privacy() {
  let d = Services.prefs.getDefaultBranch("");
  ok(d.getBoolPref("network.dns.echconfig.enabled") && d.getBoolPref("network.dns.http3_echconfig.enabled"), "ECH on");
  equal(d.getIntPref("privacy.bounceTrackingProtection.mode"), 1, "bounce tracking protection deletes");
  ok(d.getBoolPref("privacy.globalprivacycontrol.enabled") && d.getBoolPref("privacy.globalprivacycontrol.pbmode.enabled"), "GPC on in both");
  equal(d.getIntPref("security.OCSP.enabled"), 0, "no OCSP lookups");
  ok(d.getBoolPref("security.ssl.enable_ocsp_stapling"), "stapling kept");
  equal(d.getIntPref("security.pki.crlite_mode"), 2, "CRLite enforces");
  ok(d.getBoolPref("media.peerconnection.ice.no_host"), "WebRTC hides local addresses");
});

add_task(async function ubo_selection() {
  const { changeSelection, UBO_LISTS } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedUBO.sys.mjs");
  equal(JSON.stringify(changeSelection(["easylist", "block-lan"], ["adguard-spyware-url"], ["block-lan"])), JSON.stringify(["easylist", "adguard-spyware-url"]), "adds and removes");
  equal(JSON.stringify(changeSelection(["easylist"], ["easylist"])), JSON.stringify(["easylist"]), "no duplicates");
  equal(JSON.stringify(changeSelection(["user-filters", "easylist"], [], UBO_LISTS.cookieBanners)), JSON.stringify(["user-filters", "easylist"]), "other lists untouched");
  ok(Services.prefs.getDefaultBranch("").getBoolPref("twotoned.ubo.homeNetwork") && Services.prefs.getDefaultBranch("").getBoolPref("twotoned.ubo.cookieBanners"), "both switches on by default");
});

add_task(async function dns_provider() {
  const { isValidDoHURL, isValidNextDNSID, resolverFor, PROVIDERS } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedDNS.sys.mjs");
  ok(isValidDoHURL("https://dns.example.com/dns-query"), "https address");
  ok(!isValidDoHURL("http://dns.example.com/dns-query"), "not plain http");
  ok(!isValidDoHURL("https://user:pw@dns.example.com/"), "no logins in the address");
  ok(!isValidDoHURL("https://dns.example.com/q#x") && !isValidDoHURL("https://a b.com/") && !isValidDoHURL("dns.example.com"), "odd addresses refused");
  ok(isValidNextDNSID("abc123") && !isValidNextDNSID("abc12") && !isValidNextDNSID("abc/12"), "NextDNS IDs");
  equal(resolverFor("nextdns", { nextdns: "ABC123" }).url, "https://dns.nextdns.io/abc123", "NextDNS address");
  equal(resolverFor("nextdns", {}), null, "NextDNS without an ID");
  equal(resolverFor("custom", { custom: "javascript:alert(1)" }), null, "custom must be https");
  equal(resolverFor("quad9").bootstrap, "9.9.9.9", "Quad9 has its fixed IP");
  for (let [key, p] of Object.entries(PROVIDERS)) {
    ok(p.url === null || isValidDoHURL(p.url), `${key} address is valid`);
  }
});

add_task(async function password_choice() {
  const { TwoTonedPasswords } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedPasswords.sys.mjs");
  TwoTonedPasswords.choice = "separate";
  TwoTonedPasswords._apply();
  equal(Services.prefs.getBoolPref("signon.rememberSignons"), false, "a separate manager: no save offers");
  TwoTonedPasswords.choice = "builtin";
  TwoTonedPasswords._apply();
  equal(Services.prefs.getBoolPref("signon.rememberSignons"), true, "built-in: save offers back");
  Services.prefs.clearUserPref("twotoned.passwords.choice");
});

add_task(async function fingerprinting_level() {
  const { TwoTonedSites, STRONG_FINGERPRINTING } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedSites.sys.mjs");
  let global = () => Services.prefs.getStringPref("privacy.fingerprintingProtection.overrides", "");
  let granular = () => Services.prefs.getStringPref("privacy.fingerprintingProtection.granularOverrides", "");
  TwoTonedSites._syncExceptions();
  equal(global(), "", "Standard: Firefox's own protections");
  Services.prefs.setStringPref("twotoned.fingerprinting.level", "strong");
  TwoTonedSites._syncExceptions();
  equal(global(), STRONG_FINGERPRINTING, "Strong: every protection but the excluded ones");
  ok(STRONG_FINGERPRINTING.startsWith("+AllTargets") && STRONG_FINGERPRINTING.includes("-CSSPrefersColorScheme") && STRONG_FINGERPRINTING.includes("-JSDateTimeUTC"), "dark mode and local time kept");
  Services.prefs.setStringPref("twotoned.sites.relaxed", "relaxed.example");
  TwoTonedSites._syncExceptions();
  ok(granular().includes('"relaxed.example"') && granular().includes('"-AllTargets"'), "relaxed sites still get none");
  Services.prefs.clearUserPref("twotoned.sites.relaxed");

  // Blend in: everything, with dark websites off.
  const { BLEND_IN_FINGERPRINTING } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedSites.sys.mjs");
  const { TwoTonedDark } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedDark.sys.mjs");
  let darkBefore = TwoTonedDark.active;
  Services.prefs.setStringPref("twotoned.fingerprinting.level", "blend");
  TwoTonedSites._syncExceptions();
  equal(global(), BLEND_IN_FINGERPRINTING, "Blend in: every protection");
  ok(!BLEND_IN_FINGERPRINTING.includes("-CSSPrefersColorScheme") && !BLEND_IN_FINGERPRINTING.includes("-JSDateTimeUTC"), "dark mode and local time hidden too");
  ok(BLEND_IN_FINGERPRINTING.includes("-CanvasImageExtractionPrompt"), "canvas still randomized, not blocked");
  ok(TwoTonedSites.strongFingerprinting, "trusted sites stay on Standard");
  ok(!TwoTonedDark.active && TwoTonedDark.blendIn, "dark websites off");
  Services.prefs.setStringPref("twotoned.fingerprinting.level", "nonsense");
  equal(TwoTonedSites.fingerprintingLevel, "standard", "an unknown level is Standard");

  Services.prefs.clearUserPref("twotoned.fingerprinting.level");
  TwoTonedSites._syncExceptions();
  equal(global(), "", "back to Standard");
  equal(TwoTonedDark.active, darkBefore, "dark websites as before");
});

add_task(async function max_safety() {
  const { TwoTonedMaxSafety } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedMaxSafety.sys.mjs");
  let firefoxIon = Services.prefs.getBoolPref("javascript.options.ion");
  TwoTonedMaxSafety.init();
  ok(!TwoTonedMaxSafety.on, "off by default");
  Services.prefs.setStringPref("twotoned.maxSafety.mode", "everywhere");
  equal(Services.prefs.getBoolPref("javascript.options.ion"), false, "Ion off");
  equal(Services.prefs.getBoolPref("javascript.options.baselinejit"), false, "Baseline off");
  equal(Services.prefs.getBoolPref("javascript.options.jit_trustedprincipals"), true, "the browser keeps its JIT");
  equal(Services.prefs.getBoolPref("webgl.disabled"), true, "WebGL off");
  equal(Services.prefs.getBoolPref("javascript.options.wasm"), true, "WebAssembly stays unless chosen");
  equal(Services.prefs.getBoolPref("gfx.downloadable_fonts.enabled"), true, "fonts stay unless chosen");
  ok(TwoTonedMaxSafety.needsRestart, "open tabs need a restart");
  Services.prefs.setBoolPref("twotoned.maxSafety.blockWasm", true);
  Services.prefs.setBoolPref("twotoned.maxSafety.blockFonts", true);
  equal(Services.prefs.getBoolPref("javascript.options.wasm"), false, "WebAssembly off");
  equal(Services.prefs.getBoolPref("gfx.downloadable_fonts.enabled"), false, "fonts off");
  Services.prefs.clearUserPref("twotoned.maxSafety.blockWasm");
  Services.prefs.clearUserPref("twotoned.maxSafety.blockFonts");
  Services.prefs.clearUserPref("twotoned.maxSafety.mode");
  equal(Services.prefs.getBoolPref("javascript.options.ion"), firefoxIon, "Firefox's value back");
  equal(Services.prefs.getBoolPref("webgl.disabled"), false, "WebGL back");
  ok(!TwoTonedMaxSafety.needsRestart, "nothing to restart");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.isolated"), false, "private and burner tabs as normal");

  // Private windows and burner tabs only: JIT-off processes (patches/0018).
  Services.prefs.setStringPref("twotoned.maxSafety.mode", "private");
  ok(TwoTonedMaxSafety.on && !TwoTonedMaxSafety.everywhere, "private mode");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.isolated"), true, "private and burner processes without the JIT");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.isolatedBlockFonts"), false, "their fonts stay unless chosen");
  equal(Services.prefs.getBoolPref("javascript.options.ion"), firefoxIon, "normal tabs keep the JIT");
  equal(Services.prefs.getBoolPref("webgl.disabled"), false, "and WebGL");
  ok(!TwoTonedMaxSafety.needsRestart, "no restart needed");
  ok(
    TwoTonedMaxSafety.appliesTo({ privateOrBurner: true }) &&
      !TwoTonedMaxSafety.appliesTo({ trusted: false }),
    "applies to private and burner tabs only"
  );
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.untrusted"), false, "not to untrusted sites");
  Services.prefs.setBoolPref("twotoned.maxSafety.blockFonts", true);
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.isolatedBlockFonts"), true, "their fonts off");
  equal(Services.prefs.getBoolPref("gfx.downloadable_fonts.enabled"), true, "normal tabs keep fonts");
  Services.prefs.clearUserPref("twotoned.maxSafety.blockFonts");

  // Sites you haven't trusted: the same JIT-off processes (patches/0019).
  Services.prefs.setStringPref("twotoned.maxSafety.mode", "untrusted");
  ok(TwoTonedMaxSafety.on && !TwoTonedMaxSafety.everywhere, "untrusted mode");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.isolated"), true, "JIT-off processes");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.untrusted"), true, "for untrusted sites too");
  equal(Services.prefs.getBoolPref("javascript.options.ion"), firefoxIon, "trusted sites keep the JIT");
  equal(Services.prefs.getBoolPref("webgl.disabled"), false, "and WebGL");
  ok(!TwoTonedMaxSafety.needsRestart, "no restart needed");
  ok(TwoTonedMaxSafety.appliesTo({ trusted: false }), "applies to untrusted sites");
  ok(!TwoTonedMaxSafety.appliesTo({ trusted: true }), "not to trusted sites");
  ok(TwoTonedMaxSafety.appliesTo({ privateOrBurner: true, trusted: true }), "private and burner tabs stay strict");
  ok(!TwoTonedMaxSafety.appliesTo({}), "not to pages that aren't websites");
  Services.prefs.setStringPref("twotoned.maxSafety.mode", "everywhere");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.untrusted"), false, "Everywhere covers them already");
  ok(TwoTonedMaxSafety.appliesTo({ trusted: true }), "Everywhere includes trusted sites");
  Services.prefs.clearUserPref("twotoned.maxSafety.mode");

  Services.prefs.setStringPref("twotoned.maxSafety.mode", "nonsense");
  ok(!TwoTonedMaxSafety.on, "an unknown value is off");
  Services.prefs.clearUserPref("twotoned.maxSafety.mode");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.isolated"), false, "off again");
  equal(Services.prefs.getBoolPref("twotoned.maxSafety.untrusted"), false, "untrusted sites as normal");
});

add_task(async function untrusted_in_burners() {
  const { TwoTonedBurner, BURNER_PREFS, BURNER_MAX, isSignInPage } = ChromeUtils.importESModule(
    "resource:///modules/twotoned/TwoTonedBurner.sys.mjs"
  );
  const { TwoTonedSites } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedSites.sys.mjs");
  const { TwoTonedAccounts } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedAccounts.sys.mjs");
  let uri = spec => Services.io.newURI(spec);
  let inBurner = id => id >= BURNER_MIN && id < BURNER_MAX;

  ok(isSignInPage(uri("https://accounts.google.com/o/oauth2/auth")), "Google sign-in");
  ok(isSignInPage(uri("https://www.paypal.com/checkoutnow")), "PayPal, subdomain");
  ok(isSignInPage(uri("https://github.com/login/oauth/authorize")), "GitHub sign-in, by path");
  ok(isSignInPage(uri("https://www.facebook.com/v19.0/dialog/oauth")), "Facebook versioned sign-in");
  ok(!isSignInPage(uri("https://github.com/mozilla")), "other GitHub pages");
  ok(!isSignInPage(uri("https://notpaypal.com/")), "a lookalike isn't a subdomain");

  equal(TwoTonedBurner.untrustedMode, "off", "off by default");
  equal(TwoTonedBurner.contextForNavigation(uri("https://example.net/"), 0), null, "off: stays");
  equal(TwoTonedAccounts.containerForNavigation(uri("https://example.net/"), 0), null, "off: accounts hook too");

  Services.prefs.setStringPref(BURNER_PREFS.untrusted, "links");
  ok(inBurner(TwoTonedBurner.contextForNavigation(uri("https://example.net/a"), 0)), "untrusted: a burner");
  ok(inBurner(TwoTonedAccounts.containerForNavigation(uri("https://example.net/a"), 0)), "through the accounts hook");
  ok(
    TwoTonedBurner.contextForNavigation(uri("https://example.net/"), 0) !=
      TwoTonedBurner.contextForNavigation(uri("https://example.net/"), 0),
    "a new burner each time"
  );
  equal(TwoTonedBurner.contextForNavigation(uri("https://example.net/"), BURNER_MIN + 5), null, "a burner stays itself");
  equal(TwoTonedBurner.contextForNavigation(uri("https://example.net/"), 3), null, "a container stays itself");
  equal(TwoTonedBurner.contextForNavigation(uri("https://accounts.google.com/"), 0), null, "sign-in stays");
  equal(TwoTonedBurner.contextForNavigation(uri("about:robots"), 0), null, "not a website");

  TwoTonedSites.setTrusted("example.net", true);
  equal(TwoTonedBurner.contextForNavigation(uri("https://www.example.net/"), 0), null, "trusted stays");
  TwoTonedSites.setTrusted("example.net", false);

  let account = TwoTonedAccounts.add("example.org");
  equal(TwoTonedBurner.contextForNavigation(uri("https://example.org/"), 0), null, "a site with accounts stays");
  TwoTonedAccounts.remove("example.org", account);

  Services.prefs.setStringPref(BURNER_PREFS.untrusted, "bogus");
  equal(TwoTonedBurner.untrustedMode, "off", "an unknown value is off");
  Services.prefs.clearUserPref(BURNER_PREFS.untrusted);
});

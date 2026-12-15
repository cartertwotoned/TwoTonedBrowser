// TwoTonedSync: a setting changed here and not sent yet survives an
// incoming settings record from another device; the rest follows the record.
const { TwoTonedSync } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedSync.sys.mjs");

const DAYS = "twotoned.safety.newDays";
const MENU = "twotoned.menu.order";
const ON = "twotoned.safety.newDomains";
const EDITS = "twotoned.sync.localEdits";

// What the pref observer does (init isn't run here: it needs browser windows).
function local(name, set) {
  set();
  TwoTonedSync.observe(null, "nsPref:changed", name);
}
function incoming(name, set) {
  set();
  TwoTonedSync.observe(null, "nsPref:changed", name);
}

add_task(async function setup() {
  for (let name of [DAYS, MENU, ON, EDITS]) {
    Services.prefs.clearUserPref(name);
  }
  ok(TwoTonedSync._isTracked(DAYS) && TwoTonedSync._isTracked(MENU), "settings are tracked");
  ok(!TwoTonedSync._isTracked(EDITS), "its own record isn't");
});

add_task(async function unsent_edit_survives() {
  local(ON, () => Services.prefs.setBoolPref(ON, true));
  local(DAYS, () => Services.prefs.setIntPref(DAYS, 7));
  ok(Services.prefs.getStringPref(EDITS, "").includes(DAYS), "the change is remembered");

  // Another device's older record arrives: newDays and newDomains back to
  // defaults, and a menu order it did change.
  TwoTonedSync.observe(null, "weave:engine:sync:start", "prefs");
  incoming(DAYS, () => Services.prefs.clearUserPref(DAYS));
  incoming(ON, () => Services.prefs.clearUserPref(ON));
  incoming(MENU, () => Services.prefs.setStringPref(MENU, "notes,lists"));
  TwoTonedSync.observe(null, "weave:engine:sync:finish", "prefs");

  equal(Services.prefs.getIntPref(DAYS), 7, "the unsent age is put back");
  equal(Services.prefs.getBoolPref(ON), true, "the unsent switch is put back");
  equal(Services.prefs.getStringPref(MENU), "notes,lists", "the other device's change is kept");
  ok(!Services.prefs.getStringPref(EDITS, "").includes(MENU), "incoming changes aren't remembered as local");
  equal(Services.prefs.getBoolPref("services.sync.engine.prefs.modified", false), true, "marked to go out");
});

add_task(async function sent_edits_are_forgotten() {
  // The next sync sends them and nothing overwrites them.
  TwoTonedSync.observe(null, "weave:engine:sync:start", "prefs");
  TwoTonedSync.observe(null, "weave:engine:sync:finish", "prefs");
  equal(Services.prefs.getStringPref(EDITS, ""), "", "nothing left to keep");
  // A later incoming change to the same setting now wins.
  TwoTonedSync.observe(null, "weave:engine:sync:start", "prefs");
  incoming(DAYS, () => Services.prefs.setIntPref(DAYS, 90));
  TwoTonedSync.observe(null, "weave:engine:sync:finish", "prefs");
  equal(Services.prefs.getIntPref(DAYS), 90, "the newer incoming value stays");
});

add_task(async function reset_to_default_is_kept_too() {
  local(DAYS, () => Services.prefs.clearUserPref(DAYS));
  TwoTonedSync.observe(null, "weave:engine:sync:start", "prefs");
  incoming(DAYS, () => Services.prefs.setIntPref(DAYS, 7));
  TwoTonedSync.observe(null, "weave:engine:sync:finish", "prefs");
  ok(!Services.prefs.prefHasUserValue(DAYS), "the reset to default is put back");
});

add_task(async function off_when_settings_dont_sync() {
  Services.prefs.clearUserPref(EDITS);
  Services.prefs.setBoolPref("twotoned.sync.settings", false);
  local(DAYS, () => Services.prefs.setIntPref(DAYS, 30));
  equal(Services.prefs.getStringPref(EDITS, ""), "", "not tracked while settings sync is off");
  Services.prefs.clearUserPref("twotoned.sync.settings");
  for (let name of [DAYS, MENU, ON, EDITS, "services.sync.engine.prefs.modified"]) {
    Services.prefs.clearUserPref(name);
  }
});

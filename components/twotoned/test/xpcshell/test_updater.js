// TwoTonedUpdater.check(): what it refuses.
const { TwoTonedUpdater, UPDATE_PREFS } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedUpdater.sys.mjs"
);

const enc = new TextEncoder();
const SHA = "a".repeat(64);

// Serves `manifest` as update.json with a signature of zeros, which only
// passes because _verify is replaced (bad_signature puts the real one back).
function serve(manifest) {
  TwoTonedUpdater._fetchBytes = async url =>
    url.endsWith(".sig") ? enc.encode(btoa(String.fromCharCode(...new Uint8Array(64)))) : enc.encode(JSON.stringify(manifest));
  TwoTonedUpdater._verify = async () => true;
  TwoTonedUpdater._checkFirefox = async () => {};
  TwoTonedUpdater.state = { status: "idle" };
}

function manifest(changes = {}) {
  let platform = TwoTonedUpdater.platform;
  return {
    version: "9.9.9",
    published: "2026-12-01T00:00:00Z",
    assets: { [platform]: { url: `https://github.com/x/y/releases/download/v9.9.9/file`, sha256: SHA } },
    ...changes,
  };
}

async function errorFor(m) {
  serve(m);
  await TwoTonedUpdater.check();
  return TwoTonedUpdater.state.status == "error" ? TwoTonedUpdater.state.error : null;
}

add_task(async function setup() {
  TwoTonedUpdater._realVerify = TwoTonedUpdater._verify;
  Services.prefs.setStringPref(UPDATE_PREFS.version, "1.0.0");
  Services.prefs.clearUserPref(UPDATE_PREFS.lastPublished);
});

add_task(async function bad_signature() {
  serve(manifest());
  TwoTonedUpdater._verify = TwoTonedUpdater._realVerify; // the real key, a zero signature
  await TwoTonedUpdater.check();
  ok(/signature is not valid/.test(TwoTonedUpdater.state.error ?? ""), "a bad signature is refused");
});

add_task(async function good_update() {
  serve(manifest());
  let found = await TwoTonedUpdater.check();
  equal(found?.version, "9.9.9", "a newer signed update is offered");
});

add_task(async function older_published() {
  let error = await errorFor(manifest({ published: "2026-11-01T00:00:00Z" }));
  ok(/older than what TwoToned has already seen/.test(error ?? ""), "an older update.json is refused");
});

add_task(async function missing_date() {
  let error = await errorFor(manifest({ published: undefined }));
  ok(/no valid date/.test(error ?? ""), "a missing date is refused");
});

add_task(async function bad_version() {
  let error = await errorFor(manifest({ version: "9.9" }));
  ok(/no valid version/.test(error ?? ""), "a bad version is refused");
});

add_task(async function http_asset() {
  let m = manifest();
  m.assets[TwoTonedUpdater.platform].url = "http://example.com/file";
  let error = await errorFor(m);
  ok(/no download for this computer/.test(error ?? ""), "a non-https download is refused");
});

add_task(async function bad_sha() {
  let m = manifest();
  m.assets[TwoTonedUpdater.platform].sha256 = "xyz";
  let error = await errorFor(m);
  ok(/no download for this computer/.test(error ?? ""), "a bad SHA-256 is refused");
});

add_task(async function same_version() {
  serve(manifest({ version: "1.0.0", published: "2026-12-02T00:00:00Z" }));
  equal(await TwoTonedUpdater.check(), null, "the installed version isn't offered");
  equal(TwoTonedUpdater.state.status, "uptodate", "and it says up to date");
});

// The banner's button: a failed download can be tried again, and a click
// while downloading does nothing (it used to look like the button was broken).
add_task(async function install_again_after_error() {
  serve(manifest({ published: "2026-12-03T00:00:00Z" }));
  await TwoTonedUpdater.check();
  let downloads = 0;
  let realDownload = TwoTonedUpdater._download;
  TwoTonedUpdater._download = async () => {
    downloads++;
    throw new Error("network down");
  };
  await TwoTonedUpdater.installAndRestart();
  equal(TwoTonedUpdater.state.status, "error", "the failure is shown");
  ok(TwoTonedUpdater._installFailed, "as an install failure");
  equal(TwoTonedUpdater.state.manifest?.version, "9.9.9", "the update is remembered");
  await TwoTonedUpdater.installAndRestart();
  equal(downloads, 2, "Try again downloads again");
  TwoTonedUpdater.state = { status: "downloading", manifest: manifest() };
  await TwoTonedUpdater.installAndRestart();
  equal(downloads, 2, "a click while downloading does nothing");
  TwoTonedUpdater.state = { status: "idle" };
  TwoTonedUpdater._download = realDownload;
});

/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * TwoToned's own updater (Firefox's updater is turned off).
 *
 * 1. Check: download update.json and update.json.sig from the latest GitHub
 *    release. The signature must verify against PUBLIC_KEY, so only someone
 *    holding TwoToned's private signing key can publish an update.
 * 2. Download: fetch the installer for this platform and check its SHA-256
 *    against the signed manifest.
 * 3. Install: a small helper script waits for the browser to quit, backs up
 *    the profile and the current app, puts the new app in place and relaunches.
 *    Profile data is never moved, so history, settings and cookies carry over.
 * 4. Roll back: the helper restores the backed-up app and profile.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AppConstants: "resource://gre/modules/AppConstants.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
});

/** Ed25519 public key for update.json signatures (raw, base64). */
const PUBLIC_KEY = "0ajAUXRMvYPk+A9xIjaxbd/F2rNRZU/GJ05JwaeOB+Y=";

const DEFAULT_FEED =
  "https://github.com/cartertwotoned/TwoTonedBrowser/releases/latest/download/";

export const UPDATE_PREFS = {
  enabled: "twotoned.update.enabled",
  feed: "twotoned.update.feedURL",
  intervalHours: "twotoned.update.intervalHours",
  lastCheck: "twotoned.update.lastCheck",
  version: "twotoned.version",
};

export const UPDATE_TOPIC = "twotoned-update-state";
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const FIRST_CHECK_DELAY_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function b64ToBytes(b64) {
  return Uint8Array.from(atob(b64.trim()), c => c.charCodeAt(0));
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");
}

/** Quotes a string for a POSIX shell. */
function shQuote(s) {
  return `'${String(s).replaceAll("'", `'\\''`)}'`;
}

/** Quotes a string for PowerShell. */
function psQuote(s) {
  return `'${String(s).replaceAll("'", "''")}'`;
}

function isAllowedURL(url, feed) {
  try {
    let u = new URL(url);
    if (u.protocol == "https:") {
      return true;
    }
    // Plain http only for local testing feeds.
    let f = new URL(feed);
    return u.protocol == "http:" && u.hostname == "127.0.0.1" && f.hostname == "127.0.0.1";
  } catch {
    return false;
  }
}

export const TwoTonedUpdater = {
  state: { status: "idle" },
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    lazy.setTimeout(() => this._maybeScheduledCheck(), FIRST_CHECK_DELAY_MS);
    lazy.setInterval(() => this._maybeScheduledCheck(), HOUR_MS);
  },

  get currentVersion() {
    return Services.prefs.getStringPref(UPDATE_PREFS.version, "0.0.0");
  },

  get platform() {
    if (lazy.AppConstants.platform == "macosx") {
      return "macos-arm64";
    }
    if (lazy.AppConstants.platform == "win") {
      return "windows-x64";
    }
    return null;
  },

  get feed() {
    let feed = Services.prefs.getStringPref(UPDATE_PREFS.feed, "") || DEFAULT_FEED;
    return feed.endsWith("/") ? feed : feed + "/";
  },

  /** Folder that holds TwoToned's profiles, e.g. ~/Library/Application Support/TwoToned. */
  get dataDir() {
    return Services.dirsvc.get("UAppData", Ci.nsIFile).path;
  },

  get updatesDir() {
    return PathUtils.join(this.dataDir, "Updates");
  },

  get backupsDir() {
    return PathUtils.join(this.dataDir, "Backups");
  },

  get previousBackupDir() {
    return PathUtils.join(this.backupsDir, "previous");
  },

  /** The installed app: TwoToned.app on macOS, the install folder on Windows. */
  get appPath() {
    let exe = Services.dirsvc.get("XREExeF", Ci.nsIFile);
    if (lazy.AppConstants.platform == "macosx") {
      return exe.parent.parent.parent.path;
    }
    return exe.parent.path;
  },

  _setState(state) {
    this.state = state;
    Services.obs.notifyObservers(null, UPDATE_TOPIC);
  },

  async _maybeScheduledCheck() {
    if (!Services.prefs.getBoolPref(UPDATE_PREFS.enabled, true)) {
      return;
    }
    let hours = Services.prefs.getIntPref(UPDATE_PREFS.intervalHours, 24);
    let last = Services.prefs.getIntPref(UPDATE_PREFS.lastCheck, 0);
    if (Date.now() / 1000 - last < hours * 3600) {
      return;
    }
    let manifest = await this.check();
    if (manifest) {
      this._showInfobars(manifest);
    }
  },

  async _fetchBytes(url) {
    let response = await fetch(url, { cache: "no-store", credentials: "omit" });
    if (!response.ok) {
      throw new Error(`${url} returned ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  },

  async _verify(data, signatureB64) {
    let key = await crypto.subtle.importKey(
      "raw",
      b64ToBytes(PUBLIC_KEY),
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    return crypto.subtle.verify({ name: "Ed25519" }, key, b64ToBytes(signatureB64), data);
  },

  /**
   * Checks the feed. Returns the manifest when a newer version is available,
   * otherwise null. Never throws: errors end up in state.
   */
  async check() {
    if (["checking", "downloading", "installing"].includes(this.state.status)) {
      return this.state.manifest ?? null;
    }
    this._setState({ status: "checking" });
    try {
      let feed = this.feed;
      let [data, sig] = await Promise.all([
        this._fetchBytes(feed + "update.json"),
        this._fetchBytes(feed + "update.json.sig"),
      ]);
      let signature = new TextDecoder().decode(sig);
      if (!(await this._verify(data, signature))) {
        throw new Error("The update's signature is not valid. It was ignored.");
      }
      let manifest = JSON.parse(new TextDecoder().decode(data));
      if (!VERSION_RE.test(manifest.version ?? "")) {
        throw new Error("The update has no valid version.");
      }
      Services.prefs.setIntPref(UPDATE_PREFS.lastCheck, Math.floor(Date.now() / 1000));
      if (Services.vc.compare(manifest.version, this.currentVersion) <= 0) {
        this._setState({ status: "uptodate", checkedAt: Date.now() });
        return null;
      }
      let asset = manifest.assets?.[this.platform];
      if (!asset || !isAllowedURL(asset.url, feed) || !SHA256_RE.test(asset.sha256 ?? "")) {
        throw new Error(`TwoToned ${manifest.version} has no download for this computer.`);
      }
      this._setState({ status: "available", manifest });
      return manifest;
    } catch (e) {
      console.error("TwoToned update check failed", e);
      this._setState({ status: "error", error: String(e.message ?? e) });
      return null;
    }
  },

  async _download(manifest) {
    let asset = manifest.assets[this.platform];
    this._setState({ status: "downloading", manifest });
    let bytes = await this._fetchBytes(asset.url);
    let digest = hex(await crypto.subtle.digest("SHA-256", bytes));
    if (digest != asset.sha256) {
      throw new Error("The download didn't match the signed checksum. It was deleted.");
    }
    await IOUtils.makeDirectory(this.updatesDir, { ignoreExisting: true });
    let name = lazy.AppConstants.platform == "win" ? "TwoToned-setup.exe" : "TwoToned.dmg";
    let file = PathUtils.join(this.updatesDir, name);
    await IOUtils.write(file, bytes);
    return file;
  },

  /** Downloads, verifies, then quits so the helper can install and relaunch. */
  async installAndRestart() {
    let manifest = this.state.manifest;
    if (this.state.status != "available" || !manifest) {
      return;
    }
    try {
      let file = await this._download(manifest);
      this._setState({ status: "installing", manifest });
      await IOUtils.makeDirectory(this.backupsDir, { ignoreExisting: true });
      await IOUtils.writeJSON(PathUtils.join(this.backupsDir, "incoming-info.json"), {
        version: this.currentVersion,
        firefox: Services.appinfo.version,
        date: new Date().toISOString(),
      });
      await this._runHelper("update", { installer: file });
      Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
    } catch (e) {
      console.error("TwoToned update failed", e);
      this._setState({ status: "error", error: String(e.message ?? e) });
    }
  },

  /** Info about the backup a rollback would restore, or null. */
  async getRollbackInfo() {
    try {
      return await IOUtils.readJSON(PathUtils.join(this.previousBackupDir, "info.json"));
    } catch {
      return null;
    }
  },

  async rollbackAndRestart() {
    if (!(await this.getRollbackInfo())) {
      return;
    }
    await this._runHelper("rollback", {});
    Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
  },

  async _runHelper(action, { installer = "" }) {
    let values = {
      ACTION: action,
      PID: String(Services.appinfo.processID),
      APP: this.appPath,
      PROFILE: PathUtils.profileDir,
      BACKUPS: this.backupsDir,
      INSTALLER: installer,
      LOG: PathUtils.join(this.dataDir, "update.log"),
    };
    await IOUtils.makeDirectory(this.updatesDir, { ignoreExisting: true });
    let isWin = lazy.AppConstants.platform == "win";
    let script = PathUtils.join(this.updatesDir, isWin ? "helper.ps1" : "helper.sh");
    let header = Object.entries(values)
      // PowerShell's $PID and $PROFILE are its own (and $PID can't be set),
      // so the Windows names start with TT_.
      .map(([k, v]) => (isWin ? `$TT_${k} = ${psQuote(v)}` : `${k}=${shQuote(v)}`))
      .join("\n");
    let body = isWin ? WINDOWS_HELPER : MAC_HELPER;
    await IOUtils.writeUTF8(script, (isWin ? "" : "#!/bin/sh\n") + header + "\n" + body);

    let process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    if (isWin) {
      let systemRoot = Services.env.get("SystemRoot") || "C:\\Windows";
      let ps = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      ps.initWithPath(`${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`);
      process.init(ps);
      process.startHidden = true;
      let args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script];
      process.runw(false, args, args.length);
    } else {
      let sh = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      sh.initWithPath("/bin/sh");
      process.init(sh);
      process.runw(false, [script], 1);
    }
  },

  _showInfobars(manifest) {
    for (let win of Services.wm.getEnumerator("navigator:browser")) {
      let box = win.gNotificationBox;
      if (!box || box.getNotificationWithValue("twotoned-update")) {
        continue;
      }
      box.appendNotification(
        "twotoned-update",
        {
          label: `TwoToned ${manifest.version} is available. Your data and settings are kept, and a backup is made first.`,
          priority: box.PRIORITY_INFO_MEDIUM,
        },
        [
          {
            label: "Update and restart",
            callback: () => {
              this.installAndRestart();
              return false;
            },
          },
          {
            label: "Details",
            callback: () => {
              win.switchToTabHavingURI("about:twotoned#updates", true, {
                triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
              });
              return true;
            },
          },
        ]
      );
    }
  },
};

// The helper scripts run after the browser quits. The variables above each
// script (ACTION, PID, APP, PROFILE, BACKUPS, INSTALLER, LOG) are filled in by
// _runHelper. Backups/previous holds one backup: the app and profile as they
// were before the last update.

const MAC_HELPER = String.raw`
trap '' HUP
exec >>"$LOG" 2>&1
echo "== TwoToned $ACTION $(date)"
PREV="$BACKUPS/previous"
INCOMING="$BACKUPS/incoming"

i=0
while kill -0 "$PID" 2>/dev/null; do
  sleep 1; i=$((i+1))
  if [ $i -gt 180 ]; then echo "The browser didn't quit; nothing changed."; exit 1; fi
done

# Files this script writes inherit the browser's quarantine flag, and macOS
# calls a quarantined, unnotarized app "damaged". The update was already
# checked against TwoToned's signed checksum, so clear the flag.
unquarantine() { xattr -dr com.apple.quarantine "$1" 2>/dev/null; true; }
relaunch() { unquarantine "$APP"; open -n "$APP" --args -profile "$PROFILE"; }

if [ "$ACTION" = update ]; then
  MNT="$(mktemp -d /tmp/twotoned-update.XXXXXX)"
  if ! hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$MNT" "$INSTALLER"; then
    echo "Couldn't open the update."; relaunch; exit 1
  fi
  NEW="$MNT/TwoToned.app"
  STAGE="$APP.updating"
  rm -rf "$INCOMING" "$STAGE"
  mkdir -p "$INCOMING"
  if [ ! -d "$NEW" ] ||
     ! rsync -a --exclude cache2 --exclude startupCache --exclude thumbnails "$PROFILE/" "$INCOMING/profile/" ||
     ! ditto "$APP" "$INCOMING/TwoToned.app" ||
     ! ditto "$NEW" "$STAGE"; then
    echo "Backup or copy failed; nothing changed."
    hdiutil detach "$MNT"; rm -rf "$INCOMING" "$STAGE"; relaunch; exit 1
  fi
  hdiutil detach "$MNT"
  rm -rf "$APP"
  if ! mv "$STAGE" "$APP"; then
    echo "Install failed; restoring the previous app."
    ditto "$INCOMING/TwoToned.app" "$APP"; relaunch; exit 1
  fi
  mv "$BACKUPS/incoming-info.json" "$INCOMING/info.json" 2>/dev/null
  rm -rf "$PREV" "$BACKUPS/before-rollback"
  mv "$INCOMING" "$PREV"
  rm -f "$INSTALLER"
  echo "Updated."
  relaunch
  exit 0
fi

if [ "$ACTION" = rollback ]; then
  if [ ! -d "$PREV/TwoToned.app" ] || [ ! -d "$PREV/profile" ]; then
    echo "No backup to roll back to."; relaunch; exit 1
  fi
  SAVED="$BACKUPS/before-rollback"
  rm -rf "$SAVED"; mkdir -p "$SAVED"
  mv "$APP" "$SAVED/TwoToned.app" && mv "$PROFILE" "$SAVED/profile"
  if ditto "$PREV/TwoToned.app" "$APP" && ditto "$PREV/profile" "$PROFILE"; then
    rm -rf "$PREV"
    echo "Rolled back. The newer app and profile are in $SAVED."
  else
    echo "Rollback failed; putting things back."
    rm -rf "$APP" "$PROFILE"
    mv "$SAVED/TwoToned.app" "$APP"; mv "$SAVED/profile" "$PROFILE"
  fi
  relaunch
fi
`;

// Untested until Windows builds exist (they wait for v1).
const WINDOWS_HELPER = String.raw`
$ErrorActionPreference = 'Stop'
Start-Transcript -Path $TT_LOG -Append | Out-Null
$PREV = Join-Path $TT_BACKUPS 'previous'
$INCOMING = Join-Path $TT_BACKUPS 'incoming'
$EXE = Join-Path $TT_APP 'twotoned.exe'
function Relaunch { Start-Process $EXE -ArgumentList '-profile', ('"' + $TT_PROFILE + '"') }
try { Wait-Process -Id ([int]$TT_PID) -Timeout 180 -ErrorAction SilentlyContinue } catch {}
if (Get-Process -Id ([int]$TT_PID) -ErrorAction SilentlyContinue) { Write-Output "The browser didn't quit; nothing changed."; exit 1 }

function Copy-Tree($from, $to) {
  robocopy $from $to /E /NFL /NDL /NJH /NJS /XD cache2 startupCache thumbnails | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copy failed: $from" }
}

if ($TT_ACTION -eq 'update') {
  try {
    if (Test-Path $INCOMING) { Remove-Item $INCOMING -Recurse -Force }
    Copy-Tree $TT_PROFILE (Join-Path $INCOMING 'profile')
    Copy-Tree $TT_APP (Join-Path $INCOMING 'app')
  } catch { Write-Output "Backup failed; nothing changed. $_"; Relaunch; exit 1 }
  $p = Start-Process -FilePath $TT_INSTALLER -ArgumentList '/S', "/InstallDirectoryPath=$TT_APP" -Wait -PassThru
  if ($p.ExitCode -ne 0) {
    Write-Output "Installer failed ($($p.ExitCode)); restoring the previous app."
    Copy-Tree (Join-Path $INCOMING 'app') $TT_APP
    Relaunch; exit 1
  }
  Move-Item (Join-Path $TT_BACKUPS 'incoming-info.json') (Join-Path $INCOMING 'info.json') -Force -ErrorAction SilentlyContinue
  foreach ($old in @($PREV, (Join-Path $TT_BACKUPS 'before-rollback'))) { if (Test-Path $old) { Remove-Item $old -Recurse -Force } }
  Move-Item $INCOMING $PREV
  Remove-Item $TT_INSTALLER -Force -ErrorAction SilentlyContinue
  Write-Output 'Updated.'
  Relaunch
  exit 0
}

if ($TT_ACTION -eq 'rollback') {
  if (-not (Test-Path (Join-Path $PREV 'app')) -or -not (Test-Path (Join-Path $PREV 'profile'))) {
    Write-Output 'No backup to roll back to.'; Relaunch; exit 1
  }
  $SAVED = Join-Path $TT_BACKUPS 'before-rollback'
  if (Test-Path $SAVED) { Remove-Item $SAVED -Recurse -Force }
  Copy-Tree $TT_APP (Join-Path $SAVED 'app')
  Copy-Tree $TT_PROFILE (Join-Path $SAVED 'profile')
  Remove-Item $TT_PROFILE -Recurse -Force
  Copy-Tree (Join-Path $PREV 'profile') $TT_PROFILE
  Get-ChildItem $TT_APP | Remove-Item -Recurse -Force
  Copy-Tree (Join-Path $PREV 'app') $TT_APP
  Remove-Item $PREV -Recurse -Force
  Write-Output "Rolled back. The newer app and profile are in $SAVED."
  Relaunch
}
`;

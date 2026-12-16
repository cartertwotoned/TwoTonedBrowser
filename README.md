<p align="center">
  <img src="branding/source/icon-1024.png" width="160" alt="TwoToned Browser icon">
</p>

<h1 align="center">TwoToned Browser</h1>

<p align="center">A privacy-first browser built on Firefox, by TwoToned Studios.</p>

> **For Macs with Apple Silicon and 64-bit Windows.** Download the `.dmg` (Mac) or
> the `-setup.exe` (Windows) from
> [Releases](https://github.com/cartertwotoned/TwoTonedBrowser/releases/latest).

## What it is

TwoToned Browser is Firefox with privacy settings turned up, Mozilla's telemetry
removed, and features other browsers don't have. Privacy comes first: when a
feature and privacy conflict, privacy wins, and every custom feature can be
turned off or changed in Settings.

### Out of the box

- Mozilla telemetry, studies and sponsored content turned off
- No Firefox Home stories, sponsored shortcuts or sample containers; Firefox Settings
  credits Mozilla for Mozilla's services instead of calling them TwoToned's
- Settings based on [arkenfox](https://github.com/arkenfox/user.js), adjusted to keep your history and open tabs
- Encrypted connections only (HTTPS-Only mode, locked on)
- Encrypted DNS through [Quad9](https://quad9.net), which also blocks known malware domains, with no account needed;
  or choose Cloudflare, NextDNS or your own
- Cookies and site data deleted when you close the browser, except for sites you allow
- Strict tracking protection, fingerprinting protection (Standard, or Strong or Blend in if you choose) and tracking-link
  cleaning; Global Privacy Control, Encrypted Client Hello and bounce tracking protection
- [uBlock Origin](https://github.com/gorhill/uBlock) installed on first run
- Dark mode and vertical tabs by default, with light mode and your choice of accent colors,
  and your own main browser color for each mode
- One look everywhere: TwoToned's pages have a soft glow in your accent colors (Subtle,
  Strong or Off) and a small TwoToned footer, and Firefox's own pages (Settings, Add-ons,
  Passwords, error pages) use TwoToned's colors and logo
- TwoToned's font, Geist, in the browser's own windows and pages. Websites can't use or
  detect it, so it doesn't make TwoToned users stand out. You can switch to your system
  font or any installed font in Settings › Appearance
- Dark websites: sites use their own dark mode, and TwoToned darkens the rest
  (in private windows too, without telling sites), with a per-site switch
- A TwoToned menu for each site: trust it, relax fingerprinting protection, or fix a broken page
- Trusted sites keep their cookies and permissions, with per-site choices
- Clipboard alerts when a site copies to your clipboard or changes what you copied,
  showing only the start of it (never text from a password field), with optional
  clearing (off by default)
- Remembered camera, microphone and location permissions expire after 7 days
- Burner tabs (Cmd+Option+B on Mac, Ctrl+Alt+B elsewhere): their own throwaway cookie
  jar, no history, deleted when closed. Links opened from a burner are burners too
  (right-click the + button for a new tab or a new burner tab). Optionally, untrusted sites
  open in burner tabs by themselves, so each visit starts fresh
- Optional: keep history only for sites you trust, and a VPN guard that asks before a
  site opens or a search runs without a VPN (both off unless you turn them on)
- Maximum safety (off unless you turn it on): turns off the fast JavaScript compilers and
  WebGL for web pages, the parts most used in attacks, everywhere, only on sites you haven't
  trusted, or only in private windows and burner tabs. Pages are slower and some won't work
- Password guidance: a separate password manager is recommended, or the built-in one with
  a Primary Password. Seeing saved passwords asks for your computer's password
- Dangerous site warnings: pages on sites known for malware, phishing or scams are
  stopped before anything is sent to them. The check uses
  [HaGeZi's threat list](https://github.com/hagezi/dns-blocklists) and two phishing
  lists, [Phishing Filter](https://gitlab.com/malware-filter/phishing-filter) and
  [Phishing Army](https://phishing.army/), checked for updates every hour or few and
  checked on your computer, so the sites you visit aren't sent anywhere. Well-known
  sites are never blocked by a list, and a list download that's suddenly much smaller
  or bigger is held back in case it's broken
- Lookalike address warnings: addresses made to look like well-known sites (paypa1.com,
  gooogle.com, paypal-login.com, or a Cyrillic а in place of a Latin a), worked out on
  your computer against the 10,000 most linked-to sites from the
  [Majestic Million](https://majestic.com/reports/majestic-million) (CC BY 3.0)
- New site warnings (off unless you turn them on): a warning before opening a site
  registered in the last 30 days. TwoToned asks the domain's registry (RDAP) at most
  once a month per site; well-known sites are never looked up, and private windows and
  burner tabs never ask
- Site checks with your own keys (optional): add a free key for Google Safe Browsing,
  VirusTotal or URLhaus in Settings, with instructions there, and sites that aren't
  well known are checked before they open. A Google key also turns on Firefox's
  built-in Safe Browsing for pages and downloads, which checks on your computer and
  only sends Google a short hash prefix when something might match. TwoToned ships
  with no keys
- Download quarantine: files from dangerous sites, and apps, installers, archives and
  scripts from lookalike or brand new sites, are held until you choose Allow or Delete
- Site notes (Cmd+Option+N on Mac, Ctrl+Alt+N elsewhere): one note per site, shared by
  all its pages and subdomains, in a panel on the left or right that sits beside the
  page, over it, or floats. Kept on your computer
- Search box (Cmd+K, or in place of Cmd+T if you choose; Ctrl elsewhere): go to an
  address, switch to an open tab instead of opening it twice (or open it again anyway),
  find bookmarks, history and site notes, run TwoToned actions, do sums and unit and
  currency conversions, or search the web. Nothing is sent while you type
- A cleaner Firefox: one TwoToned menu holds this site's settings and everything from
  Firefox's main menu (reorder or hide items in Settings). No hamburger menu, account
  button, extensions button or Mozilla promos on screen; pinned extensions still show
- Sleeping tabs: tabs you haven't used for a while (an hour by default) are unloaded to
  free memory and load again when you go back. Tabs playing sound, in a pop-out, using
  the camera or microphone, with unsaved changes, pinned tabs and sites you keep awake stay
  loaded
- Claude support (off by default): Claude Desktop or Claude Code on your computer
  can read the tabs you share with it, with no API key. Off until you turn it on, off again
  when the browser closes, and never private windows or burner tabs. It connects only from
  your own computer, with a key kept in a file only you can read. Banking, payment and
  email sites are blocked unless you make an exception, and if a shared tab moves to a
  site you haven't OK'd, TwoToned asks you before Claude reads it. Claude can also open
  pages, click and type in shared tabs, but only after you click Allow in the Claude
  panel (the icon next to the TwoToned menu). It can never type into password, card or
  code fields, open sites TwoToned flags as unsafe, or do anything while TwoToned is locked.
  Claude reads pages with their headings, lists and tables, can read just one section, can
  scroll, wait for a page to load, go back, press keys like Escape, take a picture of a
  shared tab, and read or add to your site note (your approval needed for each action).
  While you decide, the button or field Claude wants is outlined on the page, and the
  Claude panel keeps a log of everything Claude read and did until TwoToned closes
- App lock (off by default): Touch ID or your Mac password to
  see all windows, or only private windows and burner tabs. Locks when the browser starts,
  after you've been away, when the computer sleeps, or with Lock now. It keeps people at
  your computer out; it doesn't encrypt your data, and nothing leaves your computer
- Video pop-out: from the TwoToned menu, the search box or a shortcut, and automatically
  when you switch away from a playing video
- New tab page: black (white in light mode), your accent color or your own image, with
  the search box and shortcuts (yours, then your most visited sites, worked out on
  your computer). Sites TwoToned warns about are never suggested. The TwoToned footer
  can show always, only when there's no image behind it, or never
- Keyboard shortcuts in Settings: give TwoToned features (trust this site, dark
  website, next account and more) their own keys, and change or turn off Firefox's
  shortcuts. New ones start unset, so nothing you know is taken over
- Saved data in Settings: everything TwoToned keeps, with its size and a Delete
  button. Export your notes, sites, accounts and settings to a password-protected
  file, and import them on another computer
- Accounts: be logged in to one site as different people. Switch the current tab from
  the TwoToned menu; new tabs for the site use the account you used last
- Updates inside the browser: each one is signed, keeps your data, backs up the
  app and your profile first (without cookies, saved passwords or open tabs, and only
  for two weeks), and can be rolled back. An old update file served again is refused,
  and Settings says when a Firefox security release is out that TwoToned hasn't caught
  up with yet

## Installing

TwoToned isn't code-signed: signing would put a person's legal name on every
download. So the first time you open it, your computer asks whether to trust it:

- **Mac:** open the app once, then allow it in System Settings › Privacy & Security.
- **Windows:** choose More info › Run anyway.

### Check your download

Every download on the releases page has a `.minisig` signature made with
TwoToned's signing key, the same key that signs in-browser updates. Checking it
proves the file came from TwoToned and wasn't changed. Install
[minisign](https://jedisct1.github.io/minisign/) (`brew install minisign` on a Mac,
`winget install jedisct1.minisign` on Windows), download the file and its
`.minisig` into the same folder (signatures start with version 1.3.0), then run
this with your file's name in place of `FILE`, for example
`TwoToned-1.3.0-macos-arm64.dmg`:

```bash
minisign -Vm FILE -P RWT+grxYYkaqZtGowFF0TL2D5PgPcSI2sW3fxdqzUWVPxidOScGnjgfm
```

It should say `Signature and comment signature verified`.
Without minisign, compare the file's SHA-256 with the one in the release notes:
`shasum -a 256 FILE` on a Mac, or `Get-FileHash FILE` in PowerShell on Windows.

## Building

You need about 60 GB of free space in a folder whose path has no spaces.

```bash
scripts/fetch-source.sh   # download and verify the Firefox source
scripts/prepare.sh        # apply TwoToned branding, settings and patches
scripts/build.sh          # build and package (an hour or more)
```

By default the work folder is `../build`, next to this repo. Set `TT_WORK` to use
another folder. Python 3.10 or newer is required.

### Building on Windows

1. Install [MozillaBuild](https://ftp.mozilla.org/pub/mozilla/libraries/win32/MozillaBuildSetup-Latest.exe)
   in its default folder, `C:\mozilla-build`.
2. Open `C:\mozilla-build\start-shell.bat` and run everything from that shell.
3. Put this repo in a folder whose path has no spaces, such as `C:\tt\TwoTonedBrowser`
   (the work folder then is `C:\tt\build`).
4. Optional but much faster: add `C:\mozilla-build` and `C:\tt` to Microsoft Defender's
   exclusions (Windows Security › Virus & threat protection › Manage settings › Exclusions).
5. Run the three scripts above. The first build also downloads the compilers, the
   Windows SDK and NSIS (several GB) and takes a few hours.

The installer is `twotoned-<version>.en-US.win64.installer.exe` in the `dist` folder of
the work folder.

See [Installing](#installing) for opening an unsigned build.

## Layout

| Folder | Contents |
|---|---|
| `branding/` | Icons and names. `scripts/make_branding.py` regenerates `branding/twotoned` |
| `settings/` | Default preferences and policies, including vendored arkenfox |
| `mozconfigs/` | Build options per platform |
| `patches/` | Changes to Firefox's source |
| `components/twotoned/` | TwoToned's own features: settings page, accent colors, updater |
| `themes/` | The TwoToned dark and light themes |
| `scripts/` | Fetch, prepare, build, sign and publish releases |
| `.github/workflows/` | Release builds, and a daily check for new Firefox versions |

## Releases and updates

`VERSION` is TwoToned's own version; `firefox-version.txt` is the Firefox it is
built on. When Firefox releases a new version, a daily workflow checks that
TwoToned's patches still apply, then moves `main` to it, starts the Windows build
on GitHub and opens an issue reminding the maintainer to publish. If a patch no
longer applies, it opens an issue naming it instead. Any change to `VERSION` on
`main` also builds the Windows installer on GitHub. The maintainer then runs
`scripts/release.sh` on a Mac, which builds the Mac version, adds the Windows
installer from GitHub, checks the Mac app contains nothing from the computer it
was built on, signs the update feed and, after confirmation, publishes the
release. Its release notes come from that version's section of `CHANGELOG.md`,
so add one before releasing. Every new release starts with a beta note until the
maintainer has tested it on their own devices (see [RELEASING.md](RELEASING.md)). (Set the repository variable `BUILD_MAC` to `true` to build the Mac
version on GitHub too and publish from there instead.)

Each release carries `update.json`, signed with an Ed25519 key that only the
maintainer holds. The browser checks the signature against the public key built
into `components/twotoned/TwoTonedUpdater.sys.mjs` and the installer's SHA-256
against the signed file before installing anything. If you fork the project, make
your own key with `python3 scripts/sign-update.py --keygen KEYFILE`, put the
public key in the updater, and store the private key as the `TWOTONED_UPDATE_KEY`
repository secret.

## License

The code is under the [Mozilla Public License 2.0](LICENSE), the same as Firefox.
arkenfox is MIT licensed (`settings/arkenfox/LICENSE.txt`). The list of well-known
sites (`components/twotoned/data/top-sites.txt`) is from the Majestic Million, licensed
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The Geist and Geist Mono fonts
(`components/twotoned/content/fonts/`) are by the Geist Project Authors, under the
[SIL Open Font License 1.1](components/twotoned/content/fonts/OFL.txt).

The TwoToned name and logo are not covered by the license. If you fork this
project, please use your own name and icon.

TwoToned Browser is not affiliated with or endorsed by Mozilla. Firefox is a
trademark of the Mozilla Foundation.

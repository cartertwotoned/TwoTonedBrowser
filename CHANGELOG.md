# Changelog

What changed in each TwoToned Browser release. `scripts/release.sh` uses the
section for the version being released as its release notes, so add one before
releasing. Changes not released yet go under Unreleased; rename it to the
version number when releasing.

## Unreleased

## 1.4.2

- Firefox 162.0.2, which fixes tabs crashing on some sites, blank pages after
  following a link, reversed Hebrew and Arabic text on some sites, and web
  calls that failed to connect.

Fixed:

- 3D graphics (WebGL) didn't work on any site in 1.4.1. That also left some
  sites, such as printables.com, stuck on "Just a moment..." while checking
  that you're not a bot.

## 1.4.1

New:

- Fingerprinting protection has a Blend in level (TwoToned Settings ›
  Privacy) that makes you look as much like everyone else as it can: sites
  see light mode, UTC time, English and a US keyboard, and TwoToned's dark
  websites are off. Trusted sites stay on Standard.
- Untrusted sites can open in burner tabs (TwoToned Settings › Tabs, off by
  default): either links from other sites, or every untrusted site. Each
  visit starts fresh, so sites can't recognize you from last time. Trusted
  sites, sites with accounts, and sign-in and payment pages open normally,
  and a burner tab's TwoToned menu can trust its site and open it normally.
- Strongest protection and letterboxing now cover burner tabs as well as
  private windows.
- TwoToned's pages, the lock screen and Firefox's own pages show the
  TwoToned Browser logo instead of the TwoToned Studios one.

Fixed:

- The update banner's Update and restart button seemed to do nothing: it
  closed the banner and downloaded with nothing on screen. The banner now
  shows the download, and any error with Try again. Updating from 1.4.0 still
  uses the old banner: if it seems to do nothing, update from TwoToned
  Settings › Updates instead.
- Letterboxing was added to normal windows and trusted sites too, not only
  private windows.

## 1.4.0

New:

- Firefox 162.0.1, with its security fixes.
- The welcome tour lets you choose the browser's main color too, next to the
  accent color.
- Always on: Encrypted Client Hello set explicitly, Global Privacy Control in
  every window, no OCSP lookups (CRLite checks certificates on your computer),
  bounce tracking protection with trusted sites exempt, and WebRTC never shares
  local network addresses, even with the VPN guard off.
- uBlock Origin removes many more tracking codes from links, and two new
  switches in Settings › Privacy, both on: Hide cookie banners, and Protect
  devices on my home network. Lists you change in uBlock Origin yourself stay
  the way you set them.
- Choose your encrypted DNS provider in Settings › Privacy: Quad9 (the
  default), Quad9 without malware blocking, Cloudflare, NextDNS, or your own.
  Each connects to its provider's fixed address, so finding the provider
  doesn't go through your network's DNS.
- Settings says what goes to your Mozilla account when you use Sync, next to
  each thing that syncs (Lists, trusted sites, site accounts, start pages,
  new tab shortcuts, passwords), and what's never synced (site notes, API
  keys). Sync is end-to-end encrypted, but anyone who signs in to your
  account can see it.
- Settings says when encrypted DNS is off because the computer's parental
  controls limit websites (on a Mac, Screen Time's web content limits).
- Passwords, in Settings and the welcome tour: a separate password manager is
  recommended (with links to Bitwarden, 1Password, Proton Pass and KeePassXC),
  or the built-in one with a Primary Password. A one-time reminder appears if
  passwords are saved without one.
- Seeing, copying or exporting saved passwords now asks for your computer's
  password first (Firefox turns this off for new profiles).
- Fingerprinting protection has a Strong level for normal windows (TwoToned
  Settings › Privacy). It also hides your screen size, graphics card, fonts
  and browser version; dark mode, local times, your language and video calls
  aren't affected, and trusted sites stay on Standard.
- Letterboxing in private windows: an optional switch that adds grey margins
  so sites see a common window size.
- Maximum safety (TwoToned Settings › Safety), off by default: turns off the
  fast JavaScript compilers and WebGL for web pages, and optionally
  WebAssembly and fonts that sites download. Pages are slower and some won't
  work; TwoToned itself stays fast. Use it everywhere, only on sites you
  haven't trusted, or only in private windows and burner tabs. Untrusted
  sites, private windows and burner tabs go further: no JavaScript compiler
  at all and no WebAssembly. The TwoToned menu says when it's on.

Fixed:

- Settings you changed could go back to their defaults (like the TwoToned
  menu's order or the new-site age) when another device synced its older
  copy first. Changes made on a device are now kept until they've synced.
- Settings that only apply while another one is on (the new-site age, Files
  to hold, Dark websites) looked like they did nothing when clicked. They're
  now dimmed, with a note saying which setting turns them on.
- When a site's bot protection turns TwoToned away (Akamai's "Access
  Denied", used by many shops), a bar now offers to relax protection for
  that site.
- The browser told websites it was TwoToned (in its user agent), which made
  TwoToned users easy to pick out and could make sites refuse the browser. Websites now see Firefox's name and version, like Firefox users.

## 1.3.0

New:

- VPN guard, off unless you turn it on (Settings › Privacy): before a site opens
  or a search runs without a VPN connected, TwoToned asks first. Choose private
  windows and burner tabs only, or everywhere.
- Keep history only for trusted sites, off unless you turn it on (Settings ›
  Privacy).
- Choose the browser's main color, separately for dark and light mode
  (Settings › Appearance).
- Copy a list as text (its name and one line per site) to send to someone.

Fixed:

- The bookmarks toolbar didn't show, even with bookmarks on it (since
  1.2.0). It now shows on new tabs once it has bookmarks, and a new setting
  (Settings › Tabs › Bookmarks toolbar) can show it on every page instead.
- Dark websites: photos no longer come out inverted or high-contrast. Pictures
  that load late (lazy loading) are checked again once they've loaded, and your
  brightness and contrast levels no longer change pictures.

Security and privacy fixes from a review of the code:

- Dangerous site warnings use two more lists, made from phishing reports and
  checked for updates every hour, so short-lived phishing sites are caught
  sooner. A list can never block a well-known site, and a list download that's
  suddenly much smaller or bigger is held back in case it's broken.
- A Google key in Settings › Safety now also turns on Firefox's built-in Safe
  Browsing for pages and downloads. It checks on your computer and only sends
  Google a short hash prefix when something might match.
- New site warnings are now off unless you turn them on, since they ask domain
  registries about the sites you open. They never ask from private windows or
  burner tabs.
- Update backups no longer keep a copy of your cookies, saved passwords, open
  tabs or website data, are readable only by you, and are deleted two weeks
  after the update. Rolling back keeps your current passwords and cookies.
- An old update file served again is refused, and Settings › Updates says when a
  Firefox security release is out that TwoToned hasn't caught up with yet (with a
  one-time notice after three days).
- Clipboard alerts show only the start of what was copied, with Show for the
  rest, and never text from a password field.
- Downloads on the releases page come with minisign signatures, and the README
  explains how to check them.
- Unsigned add-ons can no longer be placed inside the app.
- The Firefox source is checked against Mozilla's signature when building.

## 1.2.1

- Windows: updating from Settings closed TwoToned and never reopened it or
  installed anything. Fixed for updates from this version on; to get this
  version on Windows, run its installer from GitHub once.
- Settings › Updates links to the releases on GitHub, for when an update fails.
- Sync: settings that start syncing in an update (like the sidebar in 1.2.0)
  now reach devices that already had their own. After updating, each device
  fetches the synced settings once, then shares its own.

## 1.2.0

- Faster on busy pages: dark websites only re-checks new content as a page changes, and the safety check does less work on each image and script when no site-check keys are set.
- Lists: keep sites for later, like a wishlist, with a note on each list and
  each site. A list opens as a tab group and stays linked to it, so tabs you
  add, close or change are saved; "Put away in Lists" in the group's menu
  closes it. Save any tab group to Lists, or add a page or link from the
  TwoToned menu or the right-click menu. Find them in the new Lists sidebar
  icon or at about:twotoned-lists. Lists sync with your Mozilla account
  (stored as hidden bookmarks).
- Choose the browser's font in Settings › Appearance: TwoToned's own (Geist),
  your system font or any installed font, plus a separate font for code.
  Websites keep their own fonts.
- A fourth choice for when TwoToned starts: your tabs from last time plus
  the pages you choose. A page only opens if no tab already shows it, so they
  don't pile up over restarts. The startup choice and pages now sync too.
- No more "place your bookmarks here" strip under the address bar: the
  bookmarks toolbar stays hidden until it has a bookmark.
- Site account tabs use your second color instead of orange, and follow it
  when you change it. You can still pick a color for each account in
  Settings › Sites, and go back with "Use second color".
- Windows: the minimize, maximize and close buttons show their icons again
  instead of empty boxes.
- Windows: the app icon keeps its ring at small sizes, so desktops at 100%
  display scaling show the real TwoToned icon.
- Windows: if the Start menu has no TwoToned shortcut, TwoToned adds one, so
  searching for TwoToned finds the normal browser and not only Private
  Browsing.
- Sync now also carries your trusted sites, the names and colors of your site
  accounts, your sidebar (its tools, side and how it opens), your toolbar
  layout (without extension buttons) and the Firefox settings in TwoToned
  Settings. Logins don't sync: sign in once on each device. Relaxed and fixed
  sites from another device now apply right away.
- Firefox's Settings no longer show settings that TwoToned Settings controls
  (what opens at startup, home page and new tabs, web page light and dark,
  themes, tab layout, Picture-in-Picture, clearing data on close and
  encrypted DNS), so the two can't disagree.
- After signing in to your Mozilla account, TwoToned shows your Sync settings
  instead of Mozilla's page saying you're not using Firefox.
- For maintainers: the daily Firefox update check now opens an issue naming the TwoToned
  patch that no longer fits a new Firefox, instead of failing quietly, and
  keeps trying each day until it can open the update pull request.

## 1.1.0

- A short welcome tour on first launch: pick your mode, accent colors, tab
  layout and what opens at startup, and optionally add keys for the online
  safety checks. Everything can be changed later in TwoToned Settings.
- Choose what opens when TwoToned starts: your tabs from last time, the new
  tab page, or a list of pages you pick (Settings › When TwoToned starts).
- Rename accounts by right-clicking them in the TwoToned menu, including the
  main account.
- TwoToned Settings sections can be opened and closed, and start closed, and
  a search bar at the top finds any setting.
- Dark websites no longer invert colorful small images like profile pictures
  and avatars. Icons are still adjusted so they stay visible.
- Mac: a new app icon in the style of macOS 26, with light, dark, clear and
  tinted looks that follow your Mac's icon settings.
- Built on Firefox 162.
- Windows: the app now includes the Microsoft C++ runtime it needs, so it
  installs and starts on PCs that don't already have it. Before, the installer
  stopped at the last step with an error that MSVCP140.dll was missing.
- Video pop-out finds videos more reliably, including ones in embedded players
  and ones playing without sound, and the app lock closes popped-out videos
  when it locks.

## 1.0.1

- Windows: the installer now calls the app TwoToned Browser everywhere: in its
  title, the install folder (`C:\Program Files\TwoToned Browser`), the Start menu
  and desktop shortcuts, and the list of installed apps. It used Firefox's
  placeholder name before. If you installed 1.0.0 on Windows, uninstall it first;
  your browsing data is kept.
- Mac: no changes apart from the version number. Update from inside the browser.

## 1.0.0

The first release of TwoToned Browser, a privacy-first browser built on Firefox.

- Private by default: Mozilla telemetry and sponsored content removed, strict
  tracking and fingerprinting protection, uBlock Origin, encrypted connections and
  encrypted DNS, and cookies cleared when you close the browser except for sites
  you trust.
- Safety warnings for dangerous sites, lookalike addresses and brand-new sites,
  checked on your computer, and downloads from risky sites held until you choose.
- Burner tabs, site notes, accounts, sleeping tabs and video pop-out.
- One search box for addresses, open tabs, bookmarks, history, notes, actions,
  sums and conversions.
- Dark and light modes, accent colors, dark websites and a custom new tab page.
- Optional app lock and optional Claude support, both off by default.
- Signed updates from inside the browser, with backups and rollback.

See the [README](https://github.com/cartertwotoned/TwoTonedBrowser#readme) for the full list.

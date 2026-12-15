# TwoToned Browser privacy notice

TwoToned Browser collects nothing. There is no telemetry, no analytics, no
crash reporting and no account with TwoToned Studios.

## Connections the browser makes on its own

Even with no telemetry, some features have to contact other services:

| Service | Why | What it sees |
|---|---|---|
| [Quad9](https://quad9.net/privacy/policy/), or the DNS provider you choose | Encrypted DNS. Quad9 also blocks known malware domains | The names of the sites you visit, not the pages |
| addons.mozilla.org | Installing and updating uBlock Origin and other extensions | Your IP address and extension versions |
| Mozilla's settings service | Security lists such as revoked certificates and blocked add-ons | Your IP address and browser version |
| DuckDuckGo (or the search engine you choose) | Searches you type | Your search terms and IP address |
| GitHub, GitLab and phishing.army | Downloading the dangerous sites lists ([HaGeZi](https://github.com/hagezi/dns-blocklists), [Phishing Filter](https://gitlab.com/malware-filter/phishing-filter), [Phishing Army](https://phishing.army/)). TwoToned asks every hour or few whether they changed, and downloads them only when they did | Your IP address. Not the sites you visit |
| Domain registries (found through [IANA's list](https://data.iana.org/rdap/dns.json)), only if you turn on new site warnings | Asking when a site's domain was registered, for new site warnings. Off unless you turn it on in TwoToned Settings › Safety. At most once a month per site, never for well-known sites, and never from private windows or burner tabs | The domain name and your IP address. Not the page, and no cookies |
| European Central Bank | Today's exchange rates for currency conversions in the search box (Cmd+K). Fetched at most once a day, and only after you type a conversion like "20 usd to eur". Can be turned off in TwoToned Settings › Search box | Your IP address. Not what you typed |
| Mozilla accounts and Sync, only if you sign in | Keeping the bookmarks, history, passwords, tabs and settings you choose (including TwoToned's settings) the same on your devices | Your account email and IP address. What's synced is encrypted on your device, so Mozilla can't read it |
| GitHub | Checking once a day for a new TwoToned version, and downloading it when you choose to update | Your IP address and the standard browser identifier (User-Agent). No cookies and no ID |
| Mozilla's list of Firefox versions (product-details.mozilla.org) | Along with each update check: finding out whether a newer Firefox, with security fixes TwoToned doesn't have yet, is out | Your IP address. No cookies and no ID |

You can change the DNS provider (TwoToned Settings › Privacy: Quad9, Quad9
without malware blocking, Cloudflare, NextDNS or your own) and search engine in
Settings, and turn off the daily update check in TwoToned Settings › Updates.
The provider you choose syncs to your other devices; a NextDNS ID or your own
DNS address doesn't.

If your computer's parental controls limit websites (on a Mac, Screen Time's
web content limits), Firefox, and so TwoToned, uses the computer's own DNS
instead, so those limits keep working. TwoToned Settings says so when that's
the case.

## Always on

These have no setting, because none of them changes how sites work:

- **Encrypted Client Hello (ECH)** hides the name of the site you're connecting
  to from your network and internet provider, on sites that publish ECH keys
  (many behind Cloudflare do). It doesn't hide your IP address or the site's,
  or when and how much you connect. Like encrypted DNS, Firefox turns it off
  when your computer has parental controls that restrict websites (on a Mac,
  Screen Time's web content limits).
- **Global Privacy Control** tells every site, in every window, that you don't
  want your data sold or shared. Some places, like California, make sites
  honor it.
- **No OCSP lookups.** Checking whether a site's certificate was revoked by
  asking the company that issued it tells that company which sites you visit.
  TwoToned checks with CRLite instead, a list of revoked certificates kept on
  your computer and updated through Mozilla's settings service. Revocation
  answers a site sends along itself (OCSP stapling) are still used.
- **Bounce tracking protection** deletes the cookies and data of sites that
  only bounce you through redirects to track you. Trusted sites are never
  deleted.
- **WebRTC** (used for video calls) never shares your computer's local network
  addresses with sites.
- **More link cleaning.** uBlock Origin's URL Tracking Protection list removes
  many more tracking codes from links than Firefox's own list does.

uBlock Origin also gets two lists that are on unless you turn them off in
TwoToned Settings › Privacy: one hides cookie banners, and one stops websites
from reaching devices on your home network (your router, printer and so on).
uBlock Origin downloads and updates these lists itself, the same way as its
other lists. You can still turn any of its lists on or off in uBlock Origin's
own settings, and TwoToned won't change them back.

## Features you turn on

- **Firefox Sync** sends your encrypted bookmarks, tabs and settings to Mozilla
  only if you sign in to a Mozilla account.
- **Site checks with your own keys** (TwoToned Settings › Safety) send the
  address of each site you open that isn't well known (`https://example.com/`,
  not the page, and no cookies), with your IP address, to each service you add
  a key for: Google Safe Browsing, VirusTotal or URLhaus. A site that passes
  isn't sent again for 30 days. TwoToned ships with no keys, so this is off
  until you add one.
- **Google Safe Browsing**, with a Google key you add for site checks, also
  turns on Firefox's built-in Safe Browsing. It downloads lists of hash
  prefixes from Google and checks pages and downloads against them on your
  computer. When one might match, it asks Google about that short hash prefix,
  never the address. Firefox's remote check that sends details of downloaded
  files stays off.
- **Claude support** sends what you choose to share with Claude, only while you
  have it turned on.

## Your data

Saved passwords stay on your device (and in Sync, encrypted, if you use it).
Without a Primary Password, a program running on your computer could read
them, so TwoToned recommends a separate password manager or a Primary Password
(TwoToned Settings › Passwords). Seeing or copying them asks for your
computer's password first.

Your history, cookies and settings stay on your device. Cookies and site data
are deleted when you close the browser, except for sites you allow.

The new tab page's most visited sites come from your history on your device, and
an image you choose for it is copied into your profile. Neither is sent anywhere.

TwoToned Settings › Saved data lists everything TwoToned keeps on your device,
with its size and a Delete button: your notes, site lists, accounts and settings,
and what it downloaded or worked out (the dangerous sites lists, site age
lookups, site check results, exchange rates, and update downloads and backups).

Export saves your notes, site lists, accounts, new tab page and settings to a
file you choose, encrypted with a password you pick (AES-256-GCM, with the key
made from your password by PBKDF2-SHA-256). The file never leaves your device
unless you move it, and without the password it can't be read. Logins, cookies,
bookmarks and passwords aren't in it.

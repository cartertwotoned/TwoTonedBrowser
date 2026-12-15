// TwoTonedSafety: list lookups, protected and shared hosts, size checks, lookups from private tabs.
const { TwoTonedSafety, LISTS, hash53, sizeVerdict, isSharedHost } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedSafety.sys.mjs"
);
const { TwoTonedLookalike } = ChromeUtils.importESModule(
  "resource:///modules/twotoned/TwoTonedLookalike.sys.mjs"
);
const { BURNER_MIN } = ChromeUtils.importESModule("resource:///modules/twotoned/TwoTonedBurner.sys.mjs");

add_task(async function lookups() {
  await TwoTonedLookalike.load();
  ok(TwoTonedLookalike.ready, "well-known sites loaded");
  let entries = ["paypal.com", "www.paypal.com", "evil.weebly.com", "bad-example-phish.com", "a.rs6.net", "x1.r.us-east-1.awstrack.me"];
  let hashes = Float64Array.from(entries.map(hash53)).sort();
  TwoTonedSafety._sets.set(LISTS[1].id, hashes);
  equal(TwoTonedSafety.lookup("paypal.com"), null, "a well-known site is never blocked");
  equal(TwoTonedSafety.lookup("www.paypal.com"), null, "nor its www");
  equal(TwoTonedSafety.lookup("evil.weebly.com")?.domain, "evil.weebly.com", "a page on a shared host is");
  equal(TwoTonedSafety.lookup("login.bad-example-phish.com")?.domain, "bad-example-phish.com", "subdomains of a listed site are");
  equal(TwoTonedSafety.lookup("a.rs6.net"), null, "email link redirectors aren't");
  equal(TwoTonedSafety.lookup("x1.r.us-east-1.awstrack.me"), null, "nor click trackers");
  ok(isSharedHost("u123.ct.sendgrid.net") && !isSharedHost("sendgrid.net.evil.com"), "shared hosts match by suffix only");
  TwoTonedSafety._sets.delete(LISTS[1].id);
});

add_task(async function sizes() {
  let now = Date.now();
  equal(sizeVerdict(0, 5000, undefined, now).accept, true, "a first list is taken");
  equal(sizeVerdict(10000, 9000, undefined, now).accept, true, "a normal change is taken");
  let shrunk = sizeVerdict(10000, 3000, undefined, now);
  equal(shrunk.accept, false, "a list under half the size is held back");
  equal(sizeVerdict(10000, 3100, shrunk.suspect, now + 60 * 60 * 1000).accept, false, "still held an hour later");
  equal(sizeVerdict(10000, 3100, shrunk.suspect, now + 13 * 60 * 60 * 1000).accept, true, "taken once it holds for 12 hours");
  equal(sizeVerdict(10000, 40000, undefined, now).accept, false, "a list over three times bigger is held back");
  equal(sizeVerdict(10000, 40000, shrunk.suspect, now + 13 * 60 * 60 * 1000).accept, false, "a different odd size starts over");
});

add_task(async function private_lookups() {
  ok(TwoTonedSafety.mayLookUp(false, 0), "a normal tab may ask registries");
  ok(!TwoTonedSafety.mayLookUp(true, 0), "a private window may not");
  ok(!TwoTonedSafety.mayLookUp(false, BURNER_MIN + 1), "a burner tab may not");
});

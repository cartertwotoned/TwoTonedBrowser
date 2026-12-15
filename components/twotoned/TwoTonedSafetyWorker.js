/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* A ChromeWorker: self, postMessage and onmessage are its globals. */

/**
 * Turns a downloaded domain list into a sorted array of 53-bit hashes for
 * TwoTonedSafety.sys.mjs, off the main thread.
 *
 * Accepts one domain per line, with # or ! comments, and also "*.domain",
 * "||domain^" and hosts-file lines ("0.0.0.0 domain").
 */

"use strict";

// cyrb53 (by bryc, public domain). Keep in step with hash53() in
// TwoTonedSafety.sys.mjs.
function hash53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    let ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

const DOMAIN = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;

onmessage = ({ data }) => {
  let lines = data.text.split("\n");
  let hashes = new Float64Array(lines.length);
  let count = 0;
  for (let line of lines) {
    line = line.trim().toLowerCase();
    if (!line || line[0] == "#" || line[0] == "!") {
      continue;
    }
    let parts = line.split(/\s+/);
    let domain = parts.length > 1 ? parts[1] : parts[0];
    domain = domain.replace(/^\|\||\^$/g, "").replace(/^\*\./, "").replace(/\.$/, "");
    if (DOMAIN.test(domain)) {
      hashes[count++] = hash53(domain);
    }
  }
  let sorted = hashes.subarray(0, count).sort();
  let unique = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (!i || sorted[i] != sorted[unique - 1]) {
      sorted[unique++] = sorted[i];
    }
  }
  let result = sorted.slice(0, unique);
  postMessage({ buffer: result.buffer }, [result.buffer]);
};

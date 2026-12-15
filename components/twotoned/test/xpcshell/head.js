/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A small test harness for TwoToned's modules, run by scripts/run-tests.sh
// with the xpcshell from a TwoToned build (which is built without Firefox's
// own test harness). Each test file calls add_task(); run_tasks() at the end
// of this file's include runs them and quits with 1 if any failed.

const _tasks = [];
let _failures = 0;
let _checks = 0;

function add_task(fn) {
  _tasks.push(fn);
}

function ok(value, message) {
  _checks++;
  if (!value) {
    _failures++;
    dump(`  FAIL ${message}\n`);
  }
}

function equal(actual, expected, message) {
  _checks++;
  let a = JSON.stringify(actual);
  let e = JSON.stringify(expected);
  if (a !== e) {
    _failures++;
    dump(`  FAIL ${message}: got ${a}, expected ${e}\n`);
  }
}

async function rejects(promise, pattern, message) {
  try {
    await promise;
    ok(false, `${message}: didn't fail`);
  } catch (e) {
    ok(pattern.test(String(e?.message ?? e)), `${message}: ${e?.message ?? e}`);
  }
}

function run_tasks() {
  let done = false;
  (async () => {
    for (let task of _tasks) {
      try {
        await task();
      } catch (e) {
        _failures++;
        dump(`  FAIL ${task.name} threw: ${e}\n${e?.stack ?? ""}\n`);
      }
    }
  })().finally(() => (done = true));
  Services.tm.spinEventLoopUntil("TwoToned tests", () => done);
  dump(`  ${_checks} checks, ${_failures} failed\n`);
  quit(_failures ? 1 : 0);
}

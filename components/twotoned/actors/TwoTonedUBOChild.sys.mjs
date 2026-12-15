/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Runs in uBlock Origin's own Filter lists page (TwoTonedUBO opens it out of
 * sight) and changes the list selection through the page's messaging with
 * uBO, the same messages the page's Apply button sends.
 */

import { changeSelection } from "resource:///modules/twotoned/TwoTonedUBO.sys.mjs";

const WAIT_MS = 15000;

export class TwoTonedUBOChild extends JSWindowActorChild {
  async receiveMessage(message) {
    if (message.name != "apply") {
      return false;
    }
    let { add, remove } = message.data;
    let page = this.contentWindow.wrappedJSObject;
    let send = async request =>
      JSON.parse(JSON.stringify((await page.vAPI.messaging.send("dashboard", Cu.cloneInto(request, page))) ?? null));

    for (let waited = 0; !page.vAPI?.messaging; waited += 100) {
      if (waited > WAIT_MS) {
        return false;
      }
      await new Promise(resolve => this.contentWindow.setTimeout(resolve, 100));
    }

    let lists = await send({ what: "getLists" });
    let current = lists?.current;
    if (!current) {
      return false;
    }
    let selected = Object.keys(current).filter(key => current[key].off !== true);
    let known = add.filter(key => key in current);
    let next = changeSelection(selected, known, remove);
    if (next.length == selected.length && next.every(key => selected.includes(key))) {
      return true; // nothing to change
    }
    await send({ what: "applyFilterListSelection", toSelect: next });
    await send({ what: "reloadAllFilters" });
    return true;
  }
}

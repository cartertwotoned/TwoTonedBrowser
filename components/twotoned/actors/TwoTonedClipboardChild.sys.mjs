/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Watches pages for clipboard writes and reports them to the parent:
 * - "script": the page wrote to the clipboard itself (Clipboard API or
 *   execCommand). TwoTonedClipboardWrite is a chrome-only event added by
 *   patches/0007-clipboard-write-event.patch.
 * - "changed": you copied, and the page replaced what you selected.
 * - "copy": an ordinary copy, only used for clearing the clipboard later.
 */

const PREVIEW_LENGTH = 200;

export class TwoTonedClipboardChild extends JSWindowActorChild {
  handleEvent(event) {
    if (!["http:", "https:"].includes(this.document.location?.protocol)) {
      return;
    }
    let kind;
    let text = "";
    // Copied from a password field: the alert never shows the text.
    let field = this.document.activeElement;
    let fromPassword =
      field?.localName == "input" &&
      (field.type == "password" || /\b(current|new)-password\b/.test(field.autocomplete ?? ""));
    if (event.type == "TwoTonedClipboardWrite") {
      kind = "script";
    } else if (event.defaultPrevented) {
      // copy/cut, seen after the page's own listeners: the page called
      // preventDefault() and put its own data on the clipboard.
      kind = "changed";
      try {
        text = (event.clipboardData?.getData("text/plain") ?? "").slice(0, PREVIEW_LENGTH);
      } catch {}
    } else {
      kind = "copy";
    }
    if (fromPassword) {
      text = "";
    }
    this.sendAsyncMessage("TwoToned:Clipboard", { kind, text, fromPassword });
  }
}

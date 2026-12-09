/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Reads a page for Claude (TwoTonedClaude.sys.mjs), and clicks or types in
 * it once the user approves, only for a tab the user shared. Runs in the
 * page's process; the parent treats all of this as untrusted text and takes
 * the address from its own side.
 *
 * Elements Claude can act on get a ref (e1, e2, …) each time the page is
 * read. Refs belong to this page: a new page (a new actor) starts over, so a
 * ref can never point into a page Claude hasn't read.
 */

const MAX_TEXT = 200000;
const MAX_ELEMENTS = 250;

const INTERACTIVE = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "textarea",
  "select",
  "summary",
  "[role=button]",
  "[role=link]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=switch]",
  "[role=tab]",
  "[role=menuitem]",
  "[role=option]",
  "[role=combobox]",
  "[role=textbox]",
  "[role=searchbox]",
  "[contenteditable='']",
  "[contenteditable=true]",
].join(",");

// Never typed into, whatever Claude is asked: passwords, card details, codes.
const PRIVATE_AUTOCOMPLETE = /\b(cc-|current-password|new-password|one-time-code)/;

function oneLine(s, max = 120) {
  s = String(s ?? "").trim().replace(/\s+/g, " ");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export class TwoTonedClaudeChild extends JSWindowActorChild {
  constructor() {
    super();
    this._refs = new Map(); // ref -> WeakRef(element)
    this._nextRef = 1;
  }

  receiveMessage(message) {
    switch (message.name) {
      case "TwoTonedClaude:Read":
        return this._read();
      case "TwoTonedClaude:Describe":
        return this._describe(message.data.ref);
      case "TwoTonedClaude:Click":
        return this._click(message.data.ref);
      case "TwoTonedClaude:Type":
        return this._type(message.data.ref, message.data.text, message.data.submit);
      case "TwoTonedClaude:Scroll":
        return this._scroll(message.data.direction);
      case "TwoTonedClaude:HasText":
        return this._hasText(message.data.text);
      case "TwoTonedClaude:Key":
        return this._key(message.data.key);
      case "TwoTonedClaude:Rect":
        return this._rect(message.data);
    }
    return null;
  }

  _read() {
    let doc = this.document;
    let text = this._markdown().slice(0, MAX_TEXT);
    this._refs.clear();
    let elements = [];
    for (let el of doc.querySelectorAll(INTERACTIVE)) {
      if (elements.length >= MAX_ELEMENTS) {
        break;
      }
      if (!this._visible(el) || el.disabled) {
        continue;
      }
      let info = this._info(el);
      if (!info.name && !["text field", "checkbox", "radio button", "menu"].includes(info.kind)) {
        continue;
      }
      let ref = `e${this._nextRef++}`;
      this._refs.set(ref, new WeakRef(el));
      elements.push({ ref, ...info });
    }
    return {
      title: doc.title,
      text,
      elements,
      selection: String(this.contentWindow.getSelection() ?? "").slice(0, 20000),
    };
  }

  /**
   * The page's visible text as simple Markdown: headings, lists, tables,
   * quotes and code blocks keep their shape. What isn't rendered (display:
   * none and the like) is left out, as with innerText.
   */
  _markdown() {
    let win = this.contentWindow;
    let out = [];
    let budget = 40000; // elements visited, so a huge page can't stall
    let push = s => out.push(s);
    let block = () => push("\n\n");
    let cellText = el => oneLine(el.innerText, 300).replaceAll("|", "\\|");
    let walk = (node, listDepth) => {
      if (budget-- <= 0) {
        return;
      }
      if (node.nodeType == node.TEXT_NODE) {
        let text = node.data.replace(/\s+/g, " ");
        if (text.trim() || (text == " " && out.length)) {
          push(text);
        }
        return;
      }
      if (node.nodeType != node.ELEMENT_NODE) {
        return;
      }
      let el = node;
      let tag = el.localName;
      if (["script", "style", "noscript", "template", "svg", "canvas", "iframe", "head"].includes(tag)) {
        return;
      }
      if (!el.checkVisibility?.({ visibilityProperty: true })) {
        return;
      }
      if (/^h[1-6]$/.test(tag)) {
        let text = oneLine(el.innerText, 300);
        if (text) {
          block();
          push(`${"#".repeat(Number(tag[1]))} ${text}`);
          block();
        }
        return;
      }
      if (tag == "table") {
        let rows = [...el.rows].slice(0, 200).map(row => [...row.cells].map(cellText));
        rows = rows.filter(cells => cells.some(Boolean));
        if (rows.length) {
          let width = Math.max(...rows.map(cells => cells.length));
          let line = cells => "| " + [...cells, ...Array(width - cells.length).fill("")].join(" | ") + " |";
          block();
          push(line(rows[0]));
          push("\n|" + " --- |".repeat(width));
          for (let cells of rows.slice(1)) {
            push("\n" + line(cells));
          }
          block();
        }
        return;
      }
      if (tag == "pre") {
        block();
        push("```\n" + el.innerText.replace(/\n+$/, "") + "\n```");
        block();
        return;
      }
      if (tag == "br") {
        push("\n");
        return;
      }
      if (tag == "img") {
        let alt = oneLine(el.getAttribute("alt"), 120);
        if (alt) {
          push(` [image: ${alt}] `);
        }
        return;
      }
      if (["input", "select", "textarea", "button"].includes(tag)) {
        return; // listed with the page's fields and buttons
      }
      if (tag == "li") {
        let parent = el.parentElement?.localName;
        let marker = parent == "ol" ? `${[...el.parentElement.children].indexOf(el) + 1}.` : "-";
        push("\n" + "  ".repeat(Math.max(0, listDepth - 1)) + marker + " ");
        for (let child of el.childNodes) {
          walk(child, listDepth);
        }
        return;
      }
      let display = win.getComputedStyle(el).display;
      let isBlock = !display.startsWith("inline") && display != "contents";
      if (tag == "ul" || tag == "ol") {
        for (let child of el.childNodes) {
          walk(child, listDepth + 1);
        }
        if (!listDepth) {
          block();
        }
        return;
      }
      if (isBlock) {
        block();
        if (tag == "blockquote") {
          push("> ");
        }
      }
      for (let child of el.childNodes) {
        walk(child, listDepth);
      }
      if (isBlock) {
        block();
      }
    };
    if (this.document.body) {
      walk(this.document.body, 0);
    }
    return out
      .join("")
      .split("\n")
      .map(line => line.replace(/[ \t]+$/g, "").replace(/^ +(?![ \d-])/, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /**
   * Where an element is in the viewport (CSS pixels), for the outline the
   * browser draws over the page while the user decides. The page can't see
   * or change that outline: it's drawn by the browser, not in the page.
   */
  _rect({ ref, focused, scroll }) {
    let el = focused ? this.document.activeElement : this._element(ref);
    if (!el || el == this.document.body || el == this.document.documentElement) {
      return null;
    }
    if (scroll) {
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    }
    let rect = el.getBoundingClientRect();
    if (rect.width < 1 && rect.height < 1) {
      return null;
    }
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }

  _scroll(direction) {
    let win = this.contentWindow;
    let page = win.innerHeight * 0.85;
    switch (direction) {
      case "up":
        win.scrollBy({ top: -page, behavior: "instant" });
        break;
      case "top":
        win.scrollTo({ top: 0, behavior: "instant" });
        break;
      case "bottom":
        win.scrollTo({ top: this.document.documentElement.scrollHeight, behavior: "instant" });
        break;
      default:
        win.scrollBy({ top: page, behavior: "instant" });
    }
    let max = Math.max(1, this.document.documentElement.scrollHeight - win.innerHeight);
    return { percent: Math.round((Math.min(win.scrollY, max) / max) * 100), atBottom: win.scrollY >= max - 2 };
  }

  _hasText(text) {
    let needle = String(text ?? "").toLowerCase();
    return !!needle && (this.document.body?.innerText ?? "").toLowerCase().includes(needle);
  }

  /** One key press, like the user pressing it, to whatever has focus. */
  _key(key) {
    let tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
    if (!tip.beginInputTransactionForTests(this.contentWindow, () => true)) {
      return { error: "The page couldn't take a key press right now." };
    }
    let code = key == " " ? "Space" : key;
    let event = new this.contentWindow.KeyboardEvent("", { key, code });
    tip.keydown(event);
    tip.keyup(event);
    return { ok: true };
  }

  _visible(el) {
    if (!el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true })) {
      return false;
    }
    let rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  _kind(el) {
    let tag = el.localName;
    let role = el.getAttribute("role");
    let type = (el.getAttribute("type") || "").toLowerCase();
    if (tag == "a" || role == "link") {
      return "link";
    }
    if (tag == "select" || role == "combobox") {
      return "menu";
    }
    if (tag == "input") {
      if (type == "checkbox") {
        return "checkbox";
      }
      if (type == "radio") {
        return "radio button";
      }
      if (["submit", "button", "reset", "image"].includes(type)) {
        return "button";
      }
      if (type == "file") {
        return "file picker";
      }
      if (["range", "color", "date", "time", "datetime-local", "month", "week"].includes(type)) {
        return type;
      }
      return "text field";
    }
    if (tag == "textarea" || role == "textbox" || role == "searchbox" || el.isContentEditable) {
      return "text field";
    }
    if (role == "checkbox" || role == "switch") {
      return "checkbox";
    }
    if (role == "radio") {
      return "radio button";
    }
    return role && role != "button" ? role : "button";
  }

  _private(el) {
    let type = (el.getAttribute("type") || "").toLowerCase();
    return type == "password" || PRIVATE_AUTOCOMPLETE.test(el.getAttribute("autocomplete") || "");
  }

  _info(el) {
    let kind = this._kind(el);
    let name =
      el.getAttribute("aria-label") ||
      (el.labels?.length ? [...el.labels].map(l => l.innerText).join(" ") : "") ||
      (kind == "text field" || kind == "menu" ? "" : el.innerText) ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      el.getAttribute("alt") ||
      (el.localName == "input" && kind == "button" ? el.value : "") ||
      el.getAttribute("name") ||
      "";
    let info = { kind, name: oneLine(name) };
    if (kind == "link" && /^https?:/.test(el.href ?? "")) {
      info.url = el.href;
    }
    if (kind == "text field") {
      if (this._private(el)) {
        info.private = true;
      } else {
        let value = el.isContentEditable ? el.innerText : el.value;
        if (value) {
          info.value = oneLine(value, 200);
        }
      }
    }
    if (kind == "checkbox" || kind == "radio button") {
      info.checked = el.checked ?? el.getAttribute("aria-checked") == "true";
    }
    if (kind == "menu" && el.localName == "select") {
      info.value = oneLine(el.selectedOptions?.[0]?.text ?? "");
      info.options = [...el.options].slice(0, 30).map(o => oneLine(o.text, 60));
    }
    if ((el.form ?? el.closest("form")) && (kind == "button" || kind == "text field")) {
      info.inForm = true;
    }
    return info;
  }

  _element(ref) {
    let el = this._refs.get(String(ref))?.deref();
    return el?.isConnected ? el : null;
  }

  _describe(ref) {
    let el = this._element(ref);
    return el ? this._info(el) : { error: "stale" };
  }

  /** A real click (trusted mouse events) in the middle of the element. */
  _click(ref) {
    let el = this._element(ref);
    if (!el || !this._visible(el)) {
      return { error: "That element isn't on the page any more. Read the page again." };
    }
    if (this._kind(el) == "file picker") {
      return { error: "Claude can't pick files." };
    }
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    let rect = el.getBoundingClientRect();
    let x = rect.left + rect.width / 2;
    let y = rect.top + rect.height / 2;
    // Something drawn over it would get the click instead.
    let hit = this.document.elementFromPoint(x, y);
    if (!hit || (hit != el && !el.contains(hit) && !hit.contains(el))) {
      return { error: "Something on the page is covering that element, so it wasn't clicked." };
    }
    let win = this.contentWindow;
    win.synthesizeMouseEvent("mousemove", x, y, { button: 0, buttons: 0, clickCount: 0 });
    win.synthesizeMouseEvent("mousedown", x, y, { button: 0, buttons: 1, clickCount: 1 });
    win.synthesizeMouseEvent("mouseup", x, y, { button: 0, buttons: 0, clickCount: 1 });
    return { ok: true };
  }

  _type(ref, text, submit) {
    let el = this._element(ref);
    if (!el || !this._visible(el)) {
      return { error: "That element isn't on the page any more. Read the page again." };
    }
    if (this._private(el)) {
      return { error: "Claude can't type into password, card or code fields. The user has to fill those in." };
    }
    text = String(text ?? "");
    el.scrollIntoView({ block: "center", behavior: "instant" });
    if (el.localName == "select") {
      let option = [...el.options].find(o => o.text.trim().toLowerCase() == text.trim().toLowerCase());
      if (!option) {
        return { error: "That menu has no option with that text." };
      }
      el.focus();
      el.value = option.value;
      el.dispatchEvent(new this.contentWindow.Event("input", { bubbles: true }));
      el.dispatchEvent(new this.contentWindow.Event("change", { bubbles: true }));
    } else if (el.localName == "input" || el.localName == "textarea") {
      if (this._kind(el) != "text field") {
        return { error: "That isn't a text field." };
      }
      el.focus();
      // As if the user typed it: fires the input events pages listen for.
      el.setUserInput(text);
    } else if (el.isContentEditable || ["textbox", "searchbox"].includes(el.getAttribute("role"))) {
      el.focus();
      this.contentWindow.getSelection().selectAllChildren(el);
      this.document.execCommand("insertText", false, text);
    } else {
      return { error: "That isn't a text field." };
    }
    if (submit) {
      let form = el.form ?? el.closest("form");
      if (form) {
        form.requestSubmit();
      } else {
        this._pressEnter();
      }
    }
    return { ok: true };
  }

  _pressEnter() {
    let tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
    if (!tip.beginInputTransactionForTests(this.contentWindow, () => true)) {
      return;
    }
    let event = new this.contentWindow.KeyboardEvent("", { key: "Enter", code: "Enter", keyCode: 13 });
    tip.keydown(event);
    tip.keyup(event);
  }
}

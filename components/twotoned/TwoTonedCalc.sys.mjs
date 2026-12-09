/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Quick answers for the TwoToned search box: arithmetic, unit conversions
 * and currency conversions. Everything here is plain math on the text you
 * typed. Nothing is sent anywhere; currency rates are passed in by
 * TwoTonedSpotlight, which fetches the ECB's daily table.
 *
 * Arithmetic uses a small parser, never eval.
 *
 * This module has no Firefox dependencies, so it can be tested with node.
 */

// ---------------------------------------------------------------------------
// Numbers

export function formatNumber(n, digits = 12) {
  if (!Number.isFinite(n)) {
    return String(n);
  }
  if (n === 0) {
    return "0";
  }
  let abs = Math.abs(n);
  if (abs >= 1e15 || abs < 1e-6) {
    return n.toPrecision(8).replace(/\.?0+e/, "e");
  }
  return n.toLocaleString("en-US", { maximumSignificantDigits: digits });
}

// The same number without grouping commas, for copying.
export function plainNumber(n) {
  if (!Number.isFinite(n)) {
    return String(n);
  }
  let abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-6)) {
    return n.toPrecision(12).replace(/\.?0+e/, "e");
  }
  return String(Number(n.toPrecision(12)));
}

function parseAmount(text) {
  let clean = text.replace(/,(?=\d{3}(\D|$))/g, "").trim();
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(clean)) {
    return NaN;
  }
  return Number(clean);
}

// ---------------------------------------------------------------------------
// Arithmetic

const FUNCTIONS = {
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
};
const CONSTANTS = { pi: Math.PI, "π": Math.PI, e: Math.E };

function tokenize(text) {
  let tokens = [];
  let i = 0;
  while (i < text.length) {
    let c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    let num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(text.slice(i));
    if (num) {
      tokens.push({ type: "num", value: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    // "3 x 4" and "3x4" mean times
    let last = tokens[tokens.length - 1];
    if (
      (c == "x" || c == "X") &&
      last &&
      (last.type == "num" || last.value == ")") &&
      /^[xX]\s*[\d.(]/.test(text.slice(i))
    ) {
      tokens.push({ type: "op", value: "*" });
      i++;
      continue;
    }
    let word = /^[a-zπ]+/i.exec(text.slice(i));
    if (word) {
      tokens.push({ type: "word", value: word[0].toLowerCase() });
      i += word[0].length;
      continue;
    }
    let op = { "×": "*", "x": "*", "÷": "/", "−": "-", "**": "^" };
    if (text.startsWith("**", i)) {
      tokens.push({ type: "op", value: "^" });
      i += 2;
      continue;
    }
    if ("+-*/^()%!,".includes(c) || op[c]) {
      tokens.push({ type: "op", value: op[c] || c });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    return NaN;
  }
  let r = 1;
  for (let k = 2; k <= n; k++) {
    r *= k;
  }
  return r;
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
    this.operators = 0;
  }
  peek() {
    return this.tokens[this.pos];
  }
  isOp(value) {
    let t = this.peek();
    return t && t.type == "op" && t.value == value;
  }
  next() {
    return this.tokens[this.pos++];
  }
  expect(value) {
    if (!this.isOp(value)) {
      throw new Error("expected " + value);
    }
    this.pos++;
  }
  parse() {
    let v = this.expr();
    if (this.pos != this.tokens.length) {
      throw new Error("trailing input");
    }
    return v;
  }
  expr() {
    let v = this.term();
    while (this.isOp("+") || this.isOp("-")) {
      let op = this.next().value;
      this.operators++;
      let r = this.term();
      v = op == "+" ? v + r : v - r;
    }
    return v;
  }
  term() {
    let v = this.unary();
    for (;;) {
      if (this.isOp("*") || this.isOp("/")) {
        let op = this.next().value;
        this.operators++;
        let r = this.unary();
        v = op == "*" ? v * r : v / r;
      } else if (
        this.isOp("(") ||
        (this.peek() && this.peek().type == "word")
      ) {
        // 2(3+4), 2pi, 3 sqrt(9)
        this.operators++;
        v *= this.unary();
      } else {
        return v;
      }
    }
  }
  unary() {
    if (this.isOp("-")) {
      this.next();
      return -this.unary();
    }
    if (this.isOp("+")) {
      this.next();
      return this.unary();
    }
    return this.power();
  }
  power() {
    let base = this.postfix();
    if (this.isOp("^")) {
      this.next();
      this.operators++;
      return Math.pow(base, this.unary());
    }
    return base;
  }
  postfix() {
    let v = this.primary();
    for (;;) {
      if (this.isOp("!")) {
        this.next();
        this.operators++;
        v = factorial(v);
      } else if (this.isOp("%")) {
        this.next();
        this.operators++;
        v = v / 100;
      } else {
        return v;
      }
    }
  }
  primary() {
    let t = this.next();
    if (!t) {
      throw new Error("unexpected end");
    }
    if (t.type == "num") {
      return t.value;
    }
    if (t.type == "op" && t.value == "(") {
      let v = this.expr();
      this.expect(")");
      return v;
    }
    if (t.type == "word") {
      if (t.value in CONSTANTS) {
        return CONSTANTS[t.value];
      }
      if (t.value in FUNCTIONS) {
        this.operators++;
        this.expect("(");
        let args = [this.expr()];
        while (this.isOp(",")) {
          this.next();
          args.push(this.expr());
        }
        this.expect(")");
        return FUNCTIONS[t.value](...args);
      }
    }
    throw new Error("unexpected " + t.value);
  }
}

/**
 * Works out a sum like "12*(3+4)", "2^10", "15% of 80" or "sqrt(2)".
 * Returns { expression, value, label, copy } or null when the text isn't a
 * sum (a bare number, a word, a date).
 */
export function calculate(text) {
  let input = String(text || "").trim().replace(/=\s*$/, "").trim();
  if (!input || input.length > 200 || /^\d{4}-\d{1,2}-\d{1,2}$/.test(input)) {
    return null;
  }
  // "15% of 80" -> "15% * 80"
  let prepared = input.replace(/%\s*of\s+/gi, "% * ");
  let tokens = tokenize(prepared);
  if (!tokens || !tokens.length) {
    return null;
  }
  let value;
  let parser = new Parser(tokens);
  try {
    value = parser.parse();
  } catch (e) {
    return null;
  }
  if (!parser.operators || !Number.isFinite(value)) {
    return null;
  }
  return {
    kind: "calc",
    expression: input,
    value,
    label: `${input} = ${formatNumber(value)}`,
    copy: plainNumber(value),
  };
}

// ---------------------------------------------------------------------------
// Units

// Each unit: [category, size in the category's base unit, short name, ...names].
const UNIT_LIST = [
  // length (metre)
  ["length", 0.001, "mm", "millimeter", "millimetre"],
  ["length", 0.01, "cm", "centimeter", "centimetre"],
  ["length", 1, "m", "meter", "metre"],
  ["length", 1000, "km", "kilometer", "kilometre", "kms"],
  ["length", 0.0254, "in", "inch", "inches", '"'],
  ["length", 0.3048, "ft", "foot", "feet", "'"],
  ["length", 0.9144, "yd", "yard"],
  ["length", 1609.344, "mi", "mile"],
  ["length", 1852, "nmi", "nautical mile"],
  // mass (kilogram)
  ["mass", 1e-6, "mg", "milligram"],
  ["mass", 0.001, "g", "gram", "gramme"],
  ["mass", 1, "kg", "kilogram", "kilo", "kgs"],
  ["mass", 1000, "t", "tonne", "metric ton"],
  ["mass", 0.028349523125, "oz", "ounce"],
  ["mass", 0.45359237, "lb", "pound", "lbs"],
  ["mass", 6.35029318, "st", "stone"],
  // volume (litre)
  ["volume", 0.001, "ml", "milliliter", "millilitre"],
  ["volume", 0.01, "cl", "centiliter", "centilitre"],
  ["volume", 0.1, "dl", "deciliter", "decilitre"],
  ["volume", 1, "L", "l", "liter", "litre"],
  ["volume", 0.00492892159375, "tsp", "teaspoon"],
  ["volume", 0.01478676478125, "tbsp", "tablespoon"],
  ["volume", 0.0295735295625, "fl oz", "floz", "fluid ounce"],
  ["volume", 0.2365882365, "cup", "cups"],
  ["volume", 0.473176473, "pt", "pint"],
  ["volume", 0.946352946, "qt", "quart"],
  ["volume", 3.785411784, "gal", "gallon"],
  ["volume", 1000, "m³", "m3", "cubic meter", "cubic metre"],
  // area (square metre)
  ["area", 1, "m²", "m2", "sqm", "sq m", "square meter", "square metre"],
  ["area", 1e6, "km²", "km2", "sq km", "square kilometer", "square kilometre"],
  ["area", 0.09290304, "ft²", "ft2", "sqft", "sq ft", "square foot", "square feet"],
  ["area", 2589988.110336, "mi²", "mi2", "sq mi", "square mile"],
  ["area", 4046.8564224, "ac", "acre", "acres"],
  ["area", 10000, "ha", "hectare"],
  // speed (metre per second)
  ["speed", 1, "m/s", "mps", "meters per second", "metres per second"],
  ["speed", 1 / 3.6, "km/h", "kph", "kmh", "kmph", "kilometers per hour", "kilometres per hour"],
  ["speed", 0.44704, "mph", "mi/h", "miles per hour"],
  ["speed", 1852 / 3600, "knots", "knot", "kn", "kt"],
  ["speed", 0.3048, "ft/s", "fps", "feet per second"],
  // time (second)
  ["time", 0.001, "ms", "millisecond"],
  ["time", 1, "s", "sec", "second", "secs"],
  ["time", 60, "min", "minute", "mins"],
  ["time", 3600, "h", "hr", "hour", "hrs"],
  ["time", 86400, "days", "day", "d"],
  ["time", 604800, "weeks", "week", "wk"],
  ["time", 31557600, "years", "year", "yr"],
  // data (byte)
  ["data", 0.125, "bits", "bit"],
  ["data", 1, "B", "byte", "bytes", "b"],
  ["data", 1e3, "KB", "kb", "kilobyte"],
  ["data", 1e6, "MB", "mb", "megabyte"],
  ["data", 1e9, "GB", "gb", "gigabyte"],
  ["data", 1e12, "TB", "tb", "terabyte"],
  ["data", 1024, "KiB", "kib", "kibibyte"],
  ["data", 1024 ** 2, "MiB", "mib", "mebibyte"],
  ["data", 1024 ** 3, "GiB", "gib", "gibibyte"],
  ["data", 1024 ** 4, "TiB", "tib", "tebibyte"],
];

const TEMPERATURES = {
  c: { name: "°C", toK: v => v + 273.15, fromK: v => v - 273.15 },
  f: { name: "°F", toK: v => ((v - 32) * 5) / 9 + 273.15, fromK: v => ((v - 273.15) * 9) / 5 + 32 },
  k: { name: "K", toK: v => v, fromK: v => v },
};
const TEMPERATURE_NAMES = {
  c: "c", "°c": "c", celsius: "c", centigrade: "c",
  f: "f", "°f": "f", fahrenheit: "f",
  k: "k", kelvin: "k", kelvins: "k",
};

const UNITS = new Map();
for (let [category, size, short, ...names] of UNIT_LIST) {
  let unit = { category, size, short };
  for (let name of [short, ...names]) {
    UNITS.set(name.toLowerCase(), unit);
  }
}

function findUnit(name) {
  let n = name.toLowerCase().replace(/\s+/g, " ").replace(/^°\s*/, "°").trim();
  if (n in TEMPERATURE_NAMES || n.replace(/^degrees? /, "") in TEMPERATURE_NAMES) {
    return { category: "temperature", temp: TEMPERATURE_NAMES[n] || TEMPERATURE_NAMES[n.replace(/^degrees? /, "")] };
  }
  if (UNITS.has(n)) {
    return UNITS.get(n);
  }
  // plurals: "miles", "kilometers", "inches" are covered above or by this
  if (n.endsWith("s") && UNITS.has(n.slice(0, -1))) {
    return UNITS.get(n.slice(0, -1));
  }
  return null;
}

// "5 km to mi", "5km in miles", "72 f to c", "3.5 cups = ml"
const CONVERSION = /^(-?[\d.,]+(?:e[+-]?\d+)?)\s*([^\d\s].*?)\s+(?:to|in|into|as|=|->|→)\s+(.+?)\s*\??$/i;

/**
 * Converts between units: "5 km to mi". Returns { label, copy, value } or null.
 */
export function convertUnits(text) {
  let m = CONVERSION.exec(String(text || "").trim());
  if (!m) {
    return null;
  }
  let amount = parseAmount(m[1]);
  let from = findUnit(m[2]);
  let to = findUnit(m[3]);
  if (!Number.isFinite(amount) || !from || !to || from.category != to.category) {
    return null;
  }
  let value, fromName, toName;
  if (from.category == "temperature") {
    let a = TEMPERATURES[from.temp];
    let b = TEMPERATURES[to.temp];
    value = b.fromK(a.toK(amount));
    fromName = a.name;
    toName = b.name;
  } else {
    value = (amount * from.size) / to.size;
    fromName = from.short;
    toName = to.short;
  }
  if (!Number.isFinite(value)) {
    return null;
  }
  let join = n => (n.startsWith("°") ? n : " " + n);
  return {
    kind: "unit",
    value,
    label: `${formatNumber(amount)}${join(fromName)} = ${formatNumber(value, 6)}${join(toName)}`,
    copy: plainNumber(Number(value.toPrecision(10))),
  };
}

// ---------------------------------------------------------------------------
// Currency

// The currencies the European Central Bank publishes a daily rate for.
export const CURRENCIES = [
  "EUR", "USD", "JPY", "BGN", "CZK", "DKK", "GBP", "HUF", "PLN", "RON",
  "SEK", "CHF", "ISK", "NOK", "TRY", "AUD", "BRL", "CAD", "CNY", "HKD",
  "IDR", "ILS", "INR", "KRW", "MXN", "MYR", "NZD", "PHP", "SGD", "THB",
  "ZAR",
];

const CURRENCY_NAMES = {
  "$": "USD", "us$": "USD", dollar: "USD", dollars: "USD", "us dollar": "USD", "us dollars": "USD", bucks: "USD",
  "€": "EUR", euro: "EUR", euros: "EUR",
  "£": "GBP", pound: "GBP", pounds: "GBP", quid: "GBP", sterling: "GBP", "british pound": "GBP", "british pounds": "GBP",
  "¥": "JPY", yen: "JPY",
  "c$": "CAD", "ca$": "CAD", "canadian dollar": "CAD", "canadian dollars": "CAD",
  "a$": "AUD", "au$": "AUD", "australian dollar": "AUD", "australian dollars": "AUD",
  "nz$": "NZD", "new zealand dollar": "NZD", "new zealand dollars": "NZD",
  "hk$": "HKD", "s$": "SGD",
  franc: "CHF", francs: "CHF", "swiss franc": "CHF", "swiss francs": "CHF",
  "₹": "INR", rupee: "INR", rupees: "INR",
  yuan: "CNY", rmb: "CNY", renminbi: "CNY",
  "₩": "KRW", won: "KRW",
  "₺": "TRY", lira: "TRY",
  "₪": "ILS", shekel: "ILS", shekels: "ILS",
  real: "BRL", reais: "BRL", "r$": "BRL",
  rand: "ZAR", baht: "THB", "฿": "THB", peso: "MXN", pesos: "MXN", "mexican peso": "MXN", "mexican pesos": "MXN",
  zloty: "PLN", "zł": "PLN", forint: "HUF", ringgit: "MYR", rupiah: "IDR",
  krona: "SEK", kronor: "SEK", "swedish krona": "SEK", "norwegian krone": "NOK", "danish krone": "DKK",
};

function findCurrency(name) {
  let n = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (CURRENCY_NAMES[n]) {
    return CURRENCY_NAMES[n];
  }
  let code = n.toUpperCase();
  return CURRENCIES.includes(code) ? code : null;
}

/**
 * Reads a currency question: "100 usd to eur", "$50 in gbp", "20 pounds to
 * dollars", "€15 to $". Returns { amount, from, to } or null. It's split from
 * the conversion so the caller only fetches rates when they're needed.
 */
export function parseCurrency(text) {
  let input = String(text || "").trim().replace(/\?$/, "").trim();
  let m = /^(.+?)\s+(?:to|in|into|as|=|->|→)\s+(.+)$/i.exec(input);
  if (!m) {
    return null;
  }
  let left = m[1].trim();
  let to = findCurrency(m[2]);
  if (!to) {
    return null;
  }
  // "$50", "50$", "50 usd", "usd 50"
  let parts =
    /^([^\d\s-]+)\s*(-?[\d.,]+)$/.exec(left) ||
    /^(-?[\d.,]+)\s*([^\d\s].*)$/.exec(left);
  if (!parts) {
    return null;
  }
  let [amountText, fromText] = /^-?[\d.,]+$/.test(parts[1])
    ? [parts[1], parts[2]]
    : [parts[2], parts[1]];
  let amount = parseAmount(amountText);
  let from = findCurrency(fromText);
  if (!Number.isFinite(amount) || !from || from == to) {
    return null;
  }
  return { amount, from, to };
}

/**
 * rates: { date: "2026-12-08", rates: { USD: 1.05, ... } }, per 1 EUR.
 */
export function convertCurrency(query, rates) {
  if (!query || !rates || !rates.rates) {
    return null;
  }
  let rate = code => (code == "EUR" ? 1 : rates.rates[code]);
  let a = rate(query.from);
  let b = rate(query.to);
  if (!a || !b) {
    return null;
  }
  let value = (query.amount / a) * b;
  let money = n => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return {
    kind: "currency",
    value,
    label: `${money(query.amount)} ${query.from} = ${money(value)} ${query.to}`,
    detail: rates.date ? `ECB rate from ${rates.date}` : "ECB rate",
    copy: value.toFixed(2),
  };
}

/**
 * Pulls the rates out of the ECB's eurofxref-daily.xml.
 * Returns { date, rates } or null.
 */
export function parseEcbRates(xml) {
  let date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml);
  let rates = {};
  let re = /currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g;
  let m;
  while ((m = re.exec(xml))) {
    let value = Number(m[2]);
    if (value > 0) {
      rates[m[1]] = value;
    }
  }
  if (!Object.keys(rates).length) {
    return null;
  }
  return { date: date ? date[1] : null, rates };
}

/**
 * Every quick answer for the text, in the order to show them. Currency
 * needs rates; pass null and it's left out.
 */
export function answers(text, rates) {
  let out = [];
  let unit = convertUnits(text);
  if (unit) {
    out.push(unit);
  } else {
    let money = convertCurrency(parseCurrency(text), rates);
    if (money) {
      out.push(money);
    }
  }
  let sum = calculate(text);
  if (sum) {
    out.push(sum);
  }
  return out;
}

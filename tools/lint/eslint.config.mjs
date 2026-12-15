// TwoToned's own code runs with the browser's full privileges, so one slip
// turning text into HTML or code could let a web page take over the browser.
// This fails on any of that: innerHTML, outerHTML, insertAdjacentHTML,
// document.write, setHTML (even the sanitizing kind, to keep one rule:
// build elements and set textContent), eval and its relatives.
//
//   cd tools/lint && npm ci && npm run lint
import noUnsanitized from "eslint-plugin-no-unsanitized";

export default [
  {
    files: ["**/*.mjs", "**/*.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    plugins: { "no-unsanitized": noUnsanitized },
    rules: {
      "no-unsanitized/method": "error",
      "no-unsanitized/property": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Build elements and set textContent instead." },
        { property: "outerHTML", message: "Build elements and set textContent instead." },
        { property: "insertAdjacentHTML", message: "Build elements and set textContent instead." },
        { property: "setHTML", message: "Build elements and set textContent instead." },
        { property: "setHTMLUnsafe", message: "Build elements and set textContent instead." },
        { property: "parseHTMLUnsafe", message: "Build elements and set textContent instead." },
        { property: "createContextualFragment", message: "Build elements and set textContent instead." },
      ],
    },
  },
  {
    files: ["**/TwoTonedSafetyWorker.js"],
    languageOptions: { sourceType: "script" },
  },
];

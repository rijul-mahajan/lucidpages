import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "./package.json" with { type: "json" };

/** Public. Gives copies from outside the Chrome Web Store the same id, which Google sign-in needs. */
const KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7BXROKXOt5Cnvz12x0wTXY6h/8EwfnyALmh5CRVxteNFTWA2Sc7qllORKRlxXUu5nf9f2b4oeQdqGsQA+AQsCOS41ZgU1OAr+pqC2VKygdGEt+ihhEy4nG+09YqVP4oeVbcYjK5F7XsKe9TP8dcGgSlJgqVd3hJWQeMgbVDcITLgMss8ZdY463yFiBC7Qhe5OQcDqCUWdlXQK4LeUlN1lludBl90OhDH6wAgTaakKlmJGZyWirpris/3d1FxLQWOsJqZ+PuAHqsLTKE4ulBtvJd1KoFpK+FQCcKORvd/MiZWxEpxXPICz5O2Fp5+uWOPqFvolNctQ1IlT7hI5GI/4QIDAQAB";

export default defineManifest(({ mode }) => ({
  // The store adds its own.
  ...(mode !== "store" && { key: KEY }),
  manifest_version: 3,
  name: "LucidPages",
  description: "Summarize and question any article, video or PDF, right beside the page.",
  version: pkg.version,
  // The first that can keep content scripts away from storage.local, where API keys are.
  minimum_chrome_version: "140",
  icons: {
    16: "icons/icon-16.png",
    32: "icons/icon-32.png",
    48: "icons/icon-48.png",
    128: "icons/icon-128.png",
  },
  action: { default_title: "Open LucidPages" },
  background: { service_worker: "src/background/index.ts", type: "module" },
  content_scripts: [
    { matches: ["<all_urls>"], js: ["src/content/index.ts"], run_at: "document_idle" },
  ],
  side_panel: { default_path: "src/sidepanel/index.html" },
  options_ui: { page: "src/options/index.html", open_in_tab: true },
  commands: { _execute_action: { suggested_key: { default: "Alt+L" } } },
  permissions: [
    "storage",
    "sidePanel",
    "contextMenus",
    "scripting",
    "unlimitedStorage",
    "identity",
  ],
  host_permissions: ["<all_urls>"],
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'none'; img-src 'self' data:",
  },
}));

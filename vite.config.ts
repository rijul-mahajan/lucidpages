import { readdirSync, readFileSync } from "node:fs";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import manifest from "./manifest.config.ts";

/** Without these tables, many Chinese, Japanese and Korean PDFs look empty. */
const CMAPS = "node_modules/pdfjs-dist/cmaps/";
const cmaps: Plugin = {
  name: "cmaps",
  generateBundle() {
    for (const file of readdirSync(CMAPS))
      this.emitFile({
        type: "asset",
        fileName: `cmaps/${file}`,
        source: readFileSync(CMAPS + file),
      });
  },
};

export default defineConfig({
  plugins: [react(), crx({ manifest }), cmaps],
  build: {
    target: "chrome140",
    modulePreload: false,
    rollupOptions: { input: { welcome: "src/welcome/index.html" } },
  },
  test: { include: ["src/**/*.test.ts", "worker/src/**/*.test.ts"] },
});

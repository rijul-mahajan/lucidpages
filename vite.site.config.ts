import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { defineConfig, loadEnv } from "vite";

const render = (file: string) =>
  renderToStaticMarkup(
    createElement(
      Markdown,
      {
        remarkPlugins: [remarkGfm],
        components: {
          table: ({ children }) =>
            createElement(
              "div",
              { className: "table", tabIndex: 0, role: "region", "aria-label": "Table" },
              createElement("table", null, children),
            ),
        },
      },
      readFileSync(file, "utf8"),
    ),
  ).replace('href="PRIVACY.md"', 'href="./privacy.html"');

export default defineConfig(({ mode }) => {
  const site =
    loadEnv(mode, process.cwd(), "VITE_").VITE_SITE_URL ||
    "https://rijul-mahajan.github.io/lucidpages/";
  return {
    root: "site",
    base: "./",
    plugins: [
      {
        name: "site-url",
        transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", site.replace(/\/*$/, "/")),
      },
      {
        // The policies are written once, in the repository, and can't differ from the site.
        name: "policies",
        transformIndexHtml: {
          order: "pre",
          handler: (html) => html.replace(/<!-- (\w+\.md) -->/, (_, file: string) => render(file)),
        },
      },
    ],
    build: {
      rollupOptions: { input: ["site/index.html", "site/privacy.html", "site/terms.html"] },
      outDir: "../dist-site",
      emptyOutDir: true,
    },
  };
});

import { useSettings, type Theme } from "../core/settings";

const CACHE = "theme";
const systemDark = matchMedia("(prefers-color-scheme: dark)");

let setting: Theme = "system";
let shown: string | undefined;
let latest: ViewTransition | undefined;

/** Crossfades the page as one picture, so no element can change colour before or after another. */
function show() {
  const root = document.documentElement;
  const theme = setting === "system" ? (systemDark.matches ? "dark" : "light") : setting;
  if (theme === shown) return;
  const first = !shown;
  shown = theme;
  if (first) {
    root.dataset.theme = theme;
    return;
  }
  root.classList.add("theme-changing");
  const transition = document.startViewTransition(() => {
    root.dataset.theme = theme;
  });
  latest = transition;
  void transition.finished.finally(() => {
    if (latest === transition) root.classList.remove("theme-changing");
  });
}

/** Applies the theme now, from a synchronous copy, then follows the stored setting and the system. */
export function initTheme() {
  setting = (localStorage.getItem(CACHE) as Theme | null) ?? "system";
  show();
  systemDark.addEventListener("change", show);
  useSettings.subscribe(({ ready, settings }) => {
    if (!ready) return;
    localStorage.setItem(CACHE, settings.theme);
    setting = settings.theme;
    show();
  });
}

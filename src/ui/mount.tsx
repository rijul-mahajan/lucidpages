import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { initSettings, useSettings } from "../core/settings";
import { initTheme } from "./theme";

/** Starts an extension page once settings are loaded, so nothing renders twice. */
export function mount(page: ReactNode) {
  initTheme();
  void initSettings()
    .catch((error: unknown) => {
      console.error("[LucidPages] Settings failed to load", error);
      useSettings.setState({ ready: true });
    })
    .then(() =>
      createRoot(document.getElementById("root")!).render(<StrictMode>{page}</StrictMode>),
    );
}

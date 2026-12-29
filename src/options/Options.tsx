import { useState } from "react";
import { flushSync } from "react-dom";
import { version } from "../../package.json";
import { updateSettings, type Settings } from "../core/settings";
import { Logo } from "../ui/logo";
import { Toaster } from "../ui/toast";
import { Activity } from "./Activity";
import { EngineSettings } from "./EngineSettings";
import { GeneralSettings } from "./GeneralSettings";
import { MemorySettings } from "./MemorySettings";
import { SummarySettings } from "./SummarySettings";

const SECTIONS = {
  engine: { name: "Model", View: EngineSettings },
  summaries: { name: "Summaries", View: SummarySettings },
  memory: { name: "Memory", View: MemorySettings },
  general: { name: "General", View: GeneralSettings },
  activity: { name: "Activity", View: Activity },
};
type Section = keyof typeof SECTIONS;

function fromAddress(): Section {
  const tab = new URLSearchParams(location.search).get("tab");
  return tab && tab in SECTIONS ? (tab as Section) : "engine";
}

export function Options() {
  const [section, setSection] = useState(fromAddress);
  const { name, View } = SECTIONS[section];

  const open = (next: Section, change?: Partial<Settings>) => {
    history.replaceState(null, "", `?tab=${next}`);
    document.startViewTransition(() => {
      flushSync(() => {
        if (change) void updateSettings(change);
        setSection(next);
      });
      // A link inside the old section is gone, and would take the keyboard's place with it.
      document.querySelector<HTMLElement>("nav [aria-current]")?.focus();
    });
  };

  return (
    <>
      <div className="options">
        <nav aria-label="Settings">
          <p className="brand">
            <Logo size={26} /> LucidPages
          </p>
          <ul>
            {(Object.keys(SECTIONS) as Section[]).map((id) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={id === section ? "page" : undefined}
                  onClick={() => open(id)}
                >
                  {SECTIONS[id].name}
                </button>
              </li>
            ))}
          </ul>
          <p className="version">Version {version}. Changes save automatically.</p>
        </nav>
        <main>
          <h1>{name}</h1>
          <View openModel={() => open("engine", { engine: "key" })} />
        </main>
      </div>
      {/* Outside the grid, where even an empty child would add a row and its gap. */}
      <Toaster />
    </>
  );
}

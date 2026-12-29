import { useEffect, useState } from "react";
import { updateControls, updateSettings, useSettings, type Theme } from "../core/settings";
import { Segmented } from "../ui/controls";

const THEMES: readonly Theme[] = ["system", "light", "dark"];

export function GeneralSettings() {
  const { settings, controls } = useSettings();
  return (
    <>
      <section>
        <h2>Appearance</h2>
        <Segmented
          label="Appearance"
          options={THEMES}
          names={{ system: "Match system", light: "Light", dark: "Dark" }}
          value={settings.theme}
          onChange={(theme) => void updateSettings({ theme })}
        />
      </section>
      <section>
        <h2>On web pages</h2>
        <div className="rows">
          <label>
            <span>
              Page button
              <span className="hint">A tab at the edge of the page. Drag it anywhere.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={controls.button}
              onChange={(event) => void updateControls({ button: event.target.checked })}
            />
          </label>
          <label>
            <span>
              Explain or summarize selected text
              <span className="hint">
                Appears next to what you select. Summarize needs 20 or more words.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={controls.selection}
              onChange={(event) => void updateControls({ selection: event.target.checked })}
            />
          </label>
        </div>
      </section>
      <Shortcut />
    </>
  );
}

function Shortcut() {
  const [shortcut, setShortcut] = useState("");
  useEffect(() => {
    void chrome.commands
      .getAll()
      .then((commands) =>
        setShortcut(commands.find((c) => c.name === "_execute_action")?.shortcut ?? ""),
      );
  }, []);
  return (
    <section>
      <h2>Keyboard shortcut</h2>
      <div className="rows">
        <div>
          <span>
            Open the side panel
            <span className="hint">{shortcut || "Not set"}</span>
          </span>
          <button
            type="button"
            className="button secondary small"
            onClick={() => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
          >
            Change
          </button>
        </div>
      </div>
    </section>
  );
}

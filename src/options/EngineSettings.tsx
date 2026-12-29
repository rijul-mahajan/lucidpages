import { useEffect, useState } from "react";
import { deviceStatus, type DeviceStatus } from "../core/device";
import { ownKeyTarget } from "../core/engine";
import { describeError } from "../core/errors";
import { FREE_MODELS, PROVIDERS, type Engine, type Provider } from "../core/models";
import {
  DEFAULT_SETTINGS,
  remainingToday,
  updateKeys,
  updatePass,
  updateSettings,
  useSettings,
} from "../core/settings";
import { streamReply } from "../core/stream";
import { ContinueWithGoogle } from "../ui/account";
import { Confirm, Segmented, TextField } from "../ui/controls";

const ENGINES: { id: Engine; title: string; note: string }[] = [
  {
    id: "free",
    title: "Free cloud models",
    note: "No setup, daily limits. Page text goes to Google through our relay.",
  },
  {
    id: "key",
    title: "Your own key or server",
    note: "No limits from us. Page text goes straight to your provider.",
  },
  {
    id: "device",
    title: "On this device",
    note: "Nothing leaves your computer. Slower, and best on shorter pages.",
  },
];

const PROVIDER_IDS = Object.keys(PROVIDERS) as Provider[];
const PROVIDER_NAMES = Object.fromEntries(
  PROVIDER_IDS.map((id) => [id, PROVIDERS[id].name]),
) as Record<Provider, string>;

export function EngineSettings() {
  const engine = useSettings((state) => state.settings.engine);
  return (
    <>
      <section>
        <EnginePicker />
      </section>
      {engine === "free" && <FreeModels />}
      {engine === "key" && <OwnKey />}
      {engine === "device" && <OnDevice />}
    </>
  );
}

export function EnginePicker() {
  const engine = useSettings((state) => state.settings.engine);
  return (
    <fieldset className="choices">
      <legend className="sr-only">Where summaries are written</legend>
      {ENGINES.map(({ id, title, note }) => (
        <label className="choice" key={id}>
          <input
            type="radio"
            name="engine"
            checked={engine === id}
            onChange={() => void updateSettings({ engine: id })}
          />
          <span className="choice-title">{title}</span>
          <span className="choice-note">{note}</span>
        </label>
      ))}
    </fieldset>
  );
}

function FreeModels() {
  const { settings, pass, usage } = useSettings();
  return (
    <section>
      <h2>Free model</h2>
      <p className="hint">If your choice is busy or used up, the other steps in.</p>
      <fieldset className="choices">
        <legend className="sr-only">Free model</legend>
        {FREE_MODELS.map((model) => (
          <label className="choice" key={model.id}>
            <input
              type="radio"
              name="free-model"
              checked={settings.freeModel === model.id}
              onChange={() => void updateSettings({ freeModel: model.id })}
            />
            <span className="choice-title">{model.name}</span>
            <span className="choice-side">
              {remainingToday(usage, model.id)} of {model.perDay} left today
            </span>
            <span className="choice-note">{model.note}</span>
          </label>
        ))}
      </fieldset>
      <p className="hint">
        {pass
          ? "You're signed in. These are just for you."
          : "Shared across your network. Sign in to get more."}
      </p>
      {pass ? (
        <button
          type="button"
          className="button secondary small"
          onClick={() => void updatePass("")}
        >
          Sign out
        </button>
      ) : (
        <ContinueWithGoogle />
      )}
    </section>
  );
}

export function OwnKey() {
  const { settings, keys } = useSettings();
  const [visible, setVisible] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { provider, models, ollamaUrl } = settings;
  const info = PROVIDERS[provider];

  return (
    <section>
      <h2>Provider</h2>
      <Segmented
        label="Provider"
        options={PROVIDER_IDS}
        names={PROVIDER_NAMES}
        value={provider}
        onChange={(next) => void updateSettings({ provider: next })}
      />
      {/* Keyed so a half-typed value never carries over to another provider. */}
      <div className="fields" key={provider}>
        {provider === "ollama" ? (
          <label>
            Server address
            <TextField
              value={ollamaUrl}
              onCommit={(value) =>
                void updateSettings({ ollamaUrl: value || DEFAULT_SETTINGS.ollamaUrl })
              }
              type="url"
            />
            <span className="hint">
              Start Ollama with <code>OLLAMA_ORIGINS=chrome-extension://*</code> so extensions can
              connect.
            </span>
          </label>
        ) : (
          <label>
            API key
            <span className="with-button">
              <TextField
                value={keys[provider]}
                onCommit={(value) => void updateKeys({ [provider]: value.trim() })}
                type={visible ? "text" : "password"}
                placeholder={info.keyHint}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="button secondary"
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
              >
                {visible ? "Hide" : "Show"}
              </button>
            </span>
            <span className="hint">
              Stored unencrypted in this browser. Sent only to {info.name}.{" "}
              <a href={info.url} target="_blank" rel="noopener noreferrer">
                Get a key
              </a>
            </span>
          </label>
        )}
        <label>
          Model
          <TextField
            value={models[provider]}
            onCommit={(value) =>
              void updateSettings({
                models: { ...models, [provider]: value.trim() || info.defaultModel },
              })
            }
            placeholder={info.defaultModel || "For example llama3.2"}
            spellCheck={false}
          />
          <span className="hint">
            {provider === "ollama" ? (
              <>
                Any model you've pulled.{" "}
                <a href={info.url} target="_blank" rel="noopener noreferrer">
                  Browse models
                </a>
              </>
            ) : (
              "Any text model your key can use. Clear it to restore the default."
            )}
          </span>
        </label>
        <ConnectionTest />
      </div>
      {Object.values(keys).some(Boolean) && (
        <button type="button" className="button danger small" onClick={() => setConfirming(true)}>
          Remove all keys
        </button>
      )}
      <Confirm
        open={confirming}
        title="Remove all API keys?"
        body="This removes them from this browser. They stay valid with your provider."
        action="Remove keys"
        onConfirm={() => void updateKeys({ google: "", openai: "", anthropic: "" })}
        onClose={() => setConfirming(false)}
      />
    </section>
  );
}

function ConnectionTest() {
  const [result, setResult] = useState<"" | "testing" | "ok" | string>("");

  const test = async () => {
    setResult("testing");
    const { settings, keys } = useSettings.getState();
    const prompt = {
      system: "Reply with the word ready.",
      turns: [{ role: "user" as const, content: "Are you ready?" }],
    };
    try {
      const target = ownKeyTarget(settings.provider, settings, keys);
      const reply = streamReply(target, prompt, AbortSignal.timeout(30_000));
      // The first piece of text proves the key, the model name and the connection.
      const { done } = await reply.next();
      await reply.return(undefined);
      setResult(done ? "The model connected but returned nothing." : "ok");
    } catch (error) {
      const { title, body } = describeError(error);
      setResult(`${title}. ${body}`);
    }
  };

  return (
    <div className="test">
      <button
        type="button"
        className="button secondary"
        disabled={result === "testing"}
        // Leaving a text field saves it; wait for that before reading the settings.
        onClick={() => setTimeout(() => void test())}
      >
        {result === "testing" && <span className="spinner" />}
        Test connection
      </button>
      <span role="status" data-ok={result === "ok"}>
        {result === "ok" ? "Connected and ready." : result === "testing" ? "" : result}
      </span>
    </div>
  );
}

const DEVICE_COPY: Record<DeviceStatus, string> = {
  available: "Ready to use.",
  downloadable: "Available. Chrome downloads a few gigabytes on first use.",
  downloading: "Chrome is downloading it.",
  unavailable:
    "Not available here. Needs Chrome on a desktop computer, with enough storage and graphics memory.",
};

function OnDevice() {
  const language = useSettings((state) => state.settings.language);
  const [status, setStatus] = useState<DeviceStatus>();
  useEffect(() => {
    void deviceStatus(language).then(setStatus, () => setStatus("unavailable"));
  }, [language]);
  return (
    <section>
      <h2>Gemini Nano</h2>
      <p role="status">{status ? DEVICE_COPY[status] : "Checking this computer…"}</p>
      <p className="hint">
        Reads about the first 2,500 words of a page. Writes in English, Spanish, Japanese, German
        and French.
      </p>
    </section>
  );
}

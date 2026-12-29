import {
  FORMATS,
  LANGUAGES,
  LENGTHS,
  TONES,
  updateSettings,
  useSettings,
  type Settings,
} from "../core/settings";
import { Dropdown, Segmented, TextField } from "../ui/controls";

const FORMAT_NOTES: Record<Settings["format"], string> = {
  Overview: "A short intro, then the key points.",
  "Key points": "Just the bullets.",
  Headline: "The page in one line.",
  Teaser: "Helps you decide whether to read it.",
};
const TONE_NOTES: Record<Settings["tone"], string> = {
  Professional: "Clear and businesslike",
  Casual: "Relaxed and conversational",
  Academic: "Precise and analytical",
  Creative: "Vivid and expressive",
  Direct: "Blunt, no filler",
  Simple: "Easy enough for a child",
};

export function SummarySettings({ openModel }: { openModel: () => void }) {
  const { settings } = useSettings();
  const ownKey = settings.engine === "key";
  const custom = ownKey && settings.customPrompt.trim() !== "";
  return (
    <>
      {custom && (
        <p className="callout">
          Your custom prompt replaces length, format, tone and language in page summaries.
        </p>
      )}
      <section>
        <h2>Length</h2>
        <Segmented
          label="Length"
          options={LENGTHS}
          value={settings.length}
          disabled={custom}
          onChange={(length) => void updateSettings({ length })}
        />
      </section>
      <section>
        <h2>Format</h2>
        <fieldset className="choices" disabled={custom}>
          <legend className="sr-only">Format</legend>
          {FORMATS.map((format) => (
            <label className="choice" key={format}>
              <input
                type="radio"
                name="format"
                checked={settings.format === format}
                onChange={() => void updateSettings({ format })}
              />
              <span className="choice-title">{format}</span>
              <span className="choice-note">{FORMAT_NOTES[format]}</span>
            </label>
          ))}
        </fieldset>
      </section>
      <section className="pair">
        <label>
          <h2>Tone</h2>
          <Dropdown
            options={TONES}
            value={settings.tone}
            onChange={(tone) => void updateSettings({ tone })}
          />
          <span className="hint">{TONE_NOTES[settings.tone]}</span>
        </label>
        <label>
          <h2>Language</h2>
          <Dropdown
            options={LANGUAGES}
            value={settings.language}
            onChange={(language) => void updateSettings({ language })}
          />
          <span className="hint">For summaries and answers</span>
        </label>
      </section>
      <section>
        {ownKey ? (
          <label>
            <h2>Custom prompt</h2>
            <TextField
              value={settings.customPrompt}
              onCommit={(customPrompt) => void updateSettings({ customPrompt })}
              as="textarea"
              placeholder="For example: List every claim with the evidence given for it."
            />
            <span className="hint">
              Replaces our instructions for page summaries. Leave empty to use the options above.
            </span>
          </label>
        ) : (
          <>
            <h2>Custom prompt</h2>
            <p className="hint">
              Write your own summary instructions. Needs your own key or server.{" "}
              <button type="button" className="link" onClick={openModel}>
                Choose a model
              </button>
            </p>
          </>
        )}
      </section>
    </>
  );
}

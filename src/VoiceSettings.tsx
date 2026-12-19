import { AudioLines, Check, LoaderCircle, LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";

import type { VoiceSettings as SavedSettings, VoiceSettingsInput } from "../shared/voice";
import { api } from "./api";

const initial: VoiceSettingsInput = { endpoint: "", deployment: "gpt-live-1", apiKey: "" };

export function VoiceSettings({ refresh }: { refresh: () => Promise<void> }) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState<SavedSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let current = true;
    void api<{ settings: SavedSettings | null }>("/voice/settings")
      .then(({ settings }) => {
        if (!current) return;
        setSaved(settings);
        if (settings)
          setForm({ endpoint: settings.endpoint, deployment: settings.deployment, apiKey: "" });
      })
      .catch((e) => {
        if (current) setError((e as Error).message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);
  function update<K extends keyof VoiceSettingsInput>(key: K, value: VoiceSettingsInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setNotice("");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { settings } = await api<{ settings: SavedSettings }>("/voice/settings", form, "PUT");
      setSaved(settings);
      setForm({ endpoint: settings.endpoint, deployment: settings.deployment, apiKey: "" });
      setNotice("Saved. Your next conversation will use these settings.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const needsKey = !saved || form.endpoint.replace(/\/$/, "") !== saved.endpoint;
  return (
    <div className="voice-settings">
      <span className="eyebrow">A LITTLE CLOSER</span>
      <h2>A natural connection.</h2>
      <p className="section-description">Connect Azure Foundry to give your agents a voice.</p>
      <div className="voice-provider-card">
        <div className="voice-provider-icon">
          <AudioLines size={25} strokeWidth={1.4} />
        </div>
        <div>
          <h3>Azure Foundry</h3>
          <p>GPT-Live 1 · Full-duplex voice</p>
        </div>
        <span className="voice-provider-badge">{saved ? "Configured" : "Connect"}</span>
      </div>
      {loading ? (
        <p className="loading-note" role="status">
          <LoaderCircle size={17} className="spin" /> Loading your settings
        </p>
      ) : (
        <form className="gateway-form voice-form" onSubmit={save}>
          <label className="field">
            <span>Azure endpoint</span>
            <input
              type="url"
              value={form.endpoint}
              onChange={(e) => update("endpoint", e.target.value)}
              placeholder="https://your-resource.openai.azure.com"
              required
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>Deployment name</span>
            <input
              value={form.deployment}
              onChange={(e) => update("deployment", e.target.value)}
              placeholder="gpt-live-1"
              required
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>
              API key{" "}
              {saved?.hasKey && (
                <span className="saved-secret">
                  <LockKeyhole size={12} /> Saved securely
                </span>
              )}
            </span>
            <input
              type="password"
              value={form.apiKey}
              onChange={(e) => update("apiKey", e.target.value)}
              placeholder={
                needsKey ? "Your Azure resource key" : "Leave empty to keep your saved key"
              }
              required={needsKey}
              autoComplete="new-password"
            />
          </label>
          <p className="field-hint">
            Your key is encrypted on the server and never sent back to your browser.
          </p>
          <div className="voice-save-row">
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />} Save
              voice settings
            </button>
            <span>Saving does not start a call.</span>
          </div>
          {notice && (
            <p className="save-notice" role="status">
              <Check size={16} />
              {notice}
            </p>
          )}
        </form>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      <div className="voice-settings-note">
        <span className="eyebrow">PRESENT, ON YOUR TERMS</span>
        <p>
          Choose a voice and edit the prompt in each agent’s settings. Calls end after 10 minutes,
          or 2 minutes without your voice.
        </p>
      </div>
    </div>
  );
}

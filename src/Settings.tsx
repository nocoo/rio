import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowLeft,
  ArrowUpRight,
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Globe2,
  Laptop,
  Leaf,
  LoaderCircle,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import type { Diagnostic, Gateway, GatewayInput } from "../shared/types";
import { defaultAgentPrompt, liveVoices } from "../shared/voice";
import { api } from "./api";
import { Brand } from "./Brand";
import { VoiceSettings } from "./VoiceSettings";

const blank: GatewayInput = {
  name: "",
  machine: "",
  profile: "default",
  url: "",
  accessClientId: "",
  accessClientSecret: "",
  apiKey: "",
  voice: "marin",
  prompt: defaultAgentPrompt,
  approvalMode: "ask",
};
const approvalModes = { ask: "Ask each time", auto: "Always approve (YOLO)" } as const;
export type SettingsSection = "gateways" | "voice" | "experience" | "guide";

export function Settings({
  open,
  onOpenChange,
  gateways,
  refresh,
  initialSection = "gateways",
  debug,
  setDebug,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gateways: Gateway[];
  refresh: () => Promise<void>;
  initialSection?: SettingsSection;
  debug: boolean;
  setDebug: (value: boolean) => void;
}) {
  const [editing, setEditing] = useState<Gateway | "new" | null>(null);
  const [form, setForm] = useState<GatewayInput>(blank);
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [diagnostic, setDiagnostic] = useState<{ id: string; value: Diagnostic } | null>(null);
  useEffect(() => {
    if (open) setSection(initialSection);
  }, [open, initialSection]);
  function edit(gateway: Gateway | "new") {
    setEditing(gateway);
    setError("");
    setForm(
      gateway === "new"
        ? blank
        : {
            ...blank,
            name: gateway.name,
            machine: gateway.machine,
            profile: gateway.profile,
            url: gateway.url,
            voice: gateway.voice,
            prompt: gateway.prompt,
            approvalMode: gateway.approvalMode,
          },
    );
  }
  function navigate(value: SettingsSection) {
    setSection(value);
    setEditing(null);
    setForm(blank);
    setError("");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending("save");
    setError("");
    try {
      await api(
        editing === "new" ? "/gateways" : `/gateways/${(editing as Gateway).id}`,
        form,
        editing === "new" ? "POST" : "PUT",
      );
      await refresh();
      setEditing(null);
      setForm(blank);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending("");
    }
  }
  async function test(id: string) {
    setPending(id);
    setError("");
    try {
      const data = await api<{ diagnostic: Diagnostic }>(`/gateways/${id}/test`, {});
      setDiagnostic({ id, value: data.diagnostic });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending("");
    }
  }
  const field = (
    key: keyof GatewayInput,
    label: string,
    placeholder: string,
    type = "text",
    required = true,
  ) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <input
        type={type}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        placeholder={placeholder}
        required={required}
        autoComplete={type === "password" ? "new-password" : "off"}
      />
    </label>
  );
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (!value) navigate("gateways");
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="settings-shell">
          <header className="settings-top">
            <button
              type="button"
              className="brand-button"
              aria-label="Rio home"
              onClick={() => onOpenChange(false)}
            >
              <Brand />
            </button>
            <span className="eyebrow">MAKE YOURSELF AT HOME</span>
            <Dialog.Close className="icon-button" aria-label="Close settings">
              <X size={23} />
            </Dialog.Close>
          </header>
          <div className="settings-layout">
            <aside className="settings-aside">
              <div className="settings-intro">
                <span className="eyebrow">YOUR LITTLE CLEARING</span>
                <Dialog.Title>
                  In your
                  <br />
                  <em>element.</em>
                </Dialog.Title>
                <Dialog.Description>
                  A familiar voice.
                  <br />A space that feels like you.
                </Dialog.Description>
              </div>
              <nav className="settings-nav" aria-label="Settings sections">
                <button
                  type="button"
                  className={section === "gateways" ? "selected" : ""}
                  onClick={() => navigate("gateways")}
                >
                  <Globe2 size={18} /> Your agents <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className={section === "voice" ? "selected" : ""}
                  onClick={() => navigate("voice")}
                >
                  <AudioLines size={18} /> Voice connection <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className={section === "experience" ? "selected" : ""}
                  onClick={() => navigate("experience")}
                >
                  <Leaf size={18} /> Experience <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className={section === "guide" ? "selected" : ""}
                  onClick={() => navigate("guide")}
                >
                  <CircleHelp size={18} /> Connection guide <ChevronRight size={16} />
                </button>
              </nav>
              <div className="privacy-note">
                <ShieldCheck size={19} />
                <p>
                  Private connections.
                  <br />
                  Credentials stored securely.
                </p>
              </div>
            </aside>
            <section className="settings-main" key={section}>
              {section === "voice" ? (
                <VoiceSettings refresh={refresh} />
              ) : section === "experience" ? (
                <>
                  <span className="eyebrow">IN THE MOMENT</span>
                  <h2>Find your flow.</h2>
                  <p className="section-description">
                    Keep your conversation as quiet or as detailed as you like.
                  </p>
                  <label className="preference-row">
                    <span>
                      <strong>Show tool activity</strong>
                      <span>See task progress and connection details while you talk.</span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={debug}
                      aria-checked={debug}
                      onChange={(e) => setDebug(e.target.checked)}
                    />
                  </label>
                  <p className="field-hint">
                    This preference stays in this browser. Development sites start with it on.
                    Permissions and errors appear whenever they need your attention.
                  </p>
                  <div className="experience-note">
                    <Leaf size={23} strokeWidth={1.4} />
                    <p>
                      The river follows your voice.
                      <br />
                      Motion respects your device’s accessibility settings.
                    </p>
                  </div>
                </>
              ) : section === "guide" ? (
                <>
                  <span className="eyebrow">FROM YOUR MACHINE, TO ANYWHERE</span>
                  <h2>A familiar connection.</h2>
                  <p className="section-description">
                    Bring each of your Hermes profiles into Rio.
                  </p>
                  <ol className="guide-steps">
                    <li>
                      <span>01</span>
                      <div>
                        <h3>Start your Hermes gateway</h3>
                        <p>
                          Run one gateway process per profile. Bind default to{" "}
                          <code>127.0.0.1:8642</code> and cherry to <code>127.0.0.1:8643</code>.
                          Give each profile its own API key.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span>02</span>
                      <div>
                        <h3>Give it a secure address</h3>
                        <p>
                          Create a named Cloudflare Tunnel for the machine. Route{" "}
                          <code>rio-tun-mongo.hexly.ai</code> to port 8642, and{" "}
                          <code>rio-tun-cherry.hexly.ai</code> to port 8643. Protect each hostname
                          with Cloudflare Access and allow its matching service token.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span>03</span>
                      <div>
                        <h3>Make it your own</h3>
                        <p>
                          Add each HTTPS address with its profile, API key, and Access credentials.
                          Give the agent a name, voice, and prompt. Test the connection, then choose
                          it from the home screen.
                        </p>
                      </div>
                    </li>
                  </ol>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      navigate("gateways");
                      edit("new");
                    }}
                  >
                    Add an agent <ArrowUpRight size={17} />
                  </button>
                </>
              ) : editing ? (
                <>
                  <button type="button" className="back-button" onClick={() => setEditing(null)}>
                    <ArrowLeft size={16} /> Your agents
                  </button>
                  <h2>
                    {editing === "new" ? "Meet someone familiar." : `Make ${editing.name} yours.`}
                  </h2>
                  <p className="section-description">A name, a voice, a way of speaking.</p>
                  <form className="gateway-form" onSubmit={save}>
                    <div className="field-row">
                      {field("name", "Agent name", "Mongo")}
                      <div className="field">
                        <span id="agent-voice-label">Voice</span>
                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger
                            type="button"
                            className="voice-select"
                            aria-labelledby="agent-voice-label"
                          >
                            <AudioLines size={17} />
                            <span>{form.voice}</span>
                            <ChevronDown size={16} />
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.Content
                              className="gateway-menu voice-menu"
                              sideOffset={6}
                              align="end"
                            >
                              {liveVoices.map((voice) => (
                                <DropdownMenu.Item
                                  key={voice}
                                  onSelect={() => setForm((current) => ({ ...current, voice }))}
                                >
                                  <span>{voice}</span>
                                  {voice === form.voice && <Check size={16} />}
                                </DropdownMenu.Item>
                              ))}
                            </DropdownMenu.Content>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                      </div>
                    </div>
                    <div className="prompt-heading">
                      <label htmlFor="agent-prompt">Prompt</label>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          setForm((current) => ({ ...current, prompt: defaultAgentPrompt }))
                        }
                      >
                        Reset to default
                      </button>
                    </div>
                    <div className="prompt-box">
                      <p className="prompt-identity">You are {form.name.trim() || "your agent"}.</p>
                      <textarea
                        id="agent-prompt"
                        className="prompt-editor"
                        rows={8}
                        maxLength={4000}
                        value={form.prompt}
                        onChange={(e) =>
                          setForm((current) => ({ ...current, prompt: e.target.value }))
                        }
                      />
                    </div>
                    <p className="field-hint">
                      Name, voice, and prompt take effect on the next call.
                    </p>
                    <div className="field">
                      <span id="agent-approvals-label">Tool approvals</span>
                      <DropdownMenu.Root>
                        <DropdownMenu.Trigger
                          type="button"
                          className="voice-select approval-select"
                          aria-labelledby="agent-approvals-label"
                          aria-describedby="agent-approvals-hint"
                        >
                          <ShieldCheck size={17} />
                          <span>{approvalModes[form.approvalMode]}</span>
                          <ChevronDown size={16} />
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            className="gateway-menu voice-menu approval-menu"
                            sideOffset={6}
                            align="end"
                          >
                            {(["ask", "auto"] as const).map((mode) => (
                              <DropdownMenu.Item
                                key={mode}
                                onSelect={() =>
                                  setForm((current) => ({ ...current, approvalMode: mode }))
                                }
                              >
                                <span>{approvalModes[mode]}</span>
                                {mode === form.approvalMode && <Check size={16} />}
                              </DropdownMenu.Item>
                            ))}
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    </div>
                    <p className="field-hint" id="agent-approvals-hint">
                      {form.approvalMode === "auto"
                        ? "Automatically approve this agent’s requested actions, including commands and file changes."
                        : "Review each requested action before this agent continues."}{" "}
                      Applies to new text and voice tasks after saving.
                    </p>
                    <details className="connection-fields" open={editing === "new"}>
                      <summary>
                        <Globe2 size={17} /> Connection & credentials <ChevronDown size={16} />
                      </summary>
                      <div className="field-row">
                        {field("machine", "Machine", "MacBook Pro")}
                        {field("profile", "Profile", "default")}
                      </div>
                      {field("url", "Gateway URL", "https://hermes.example.com", "url")}
                      {field(
                        "apiKey",
                        "Hermes API key",
                        editing === "new" ? "Gateway API key" : "Leave empty to keep saved key",
                        "password",
                        editing === "new",
                      )}
                      <div className="field-row">
                        {field(
                          "accessClientId",
                          "Access client ID",
                          editing === "new" ? "Service token ID" : "Leave empty to keep saved ID",
                          "text",
                          editing === "new",
                        )}
                        {field(
                          "accessClientSecret",
                          "Access client secret",
                          editing === "new"
                            ? "Service token secret"
                            : "Leave empty to keep saved secret",
                          "password",
                          editing === "new",
                        )}
                      </div>
                      <p className="field-hint">
                        Each profile uses its own gateway and credentials. Empty credential fields
                        keep the saved values.
                      </p>
                    </details>
                    <button type="submit" className="primary-button" disabled={!!pending}>
                      {pending === "save" ? (
                        <LoaderCircle className="spin" size={17} />
                      ) : (
                        <Check size={17} />
                      )}{" "}
                      Save agent
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">FAMILIAR VOICES</span>
                      <h2>Your agents.</h2>
                    </div>
                    <button type="button" className="subtle-button" onClick={() => edit("new")}>
                      <Plus size={17} /> Add agent
                    </button>
                  </div>
                  <p className="section-description">
                    Give each agent a voice and a way of speaking.
                  </p>
                  <div className="gateway-cards">
                    {gateways.length ? (
                      gateways.map((g) => (
                        <article className="gateway-card" key={g.id}>
                          <div className="gateway-card-top">
                            <span className="agent-monogram">{g.name.charAt(0)}</span>
                            <div>
                              <h3>{g.name}</h3>
                              <span className="gateway-meta">
                                <Laptop size={13} /> {g.machine} <span>·</span> {g.profile}
                              </span>
                            </div>
                            <span className={`connection-badge ${g.status}`}>
                              <span className={`status-dot ${g.status}`} />
                              {g.status === "connected"
                                ? "Connected"
                                : g.status === "unavailable"
                                  ? "Unavailable"
                                  : "Not tested"}
                            </span>
                          </div>
                          <div className="agent-voice-summary">
                            <AudioLines size={15} />
                            <span>{g.voice}</span>
                            <span className="gateway-url">{g.url.replace("https://", "")}</span>
                          </div>
                          <div className="gateway-card-bottom">
                            <button
                              type="button"
                              aria-label={`Edit ${g.name}`}
                              onClick={() => edit(g)}
                            >
                              Agent settings <ArrowUpRight size={14} />
                            </button>
                            <button
                              type="button"
                              disabled={!!pending}
                              onClick={() => void test(g.id)}
                            >
                              {pending === g.id && <LoaderCircle size={14} className="spin" />} Test
                              connection
                            </button>
                          </div>
                          {diagnostic?.id === g.id && (
                            <div className="diagnostic" role="status">
                              <strong>{diagnostic.value.message}</strong>
                              <span>
                                {diagnostic.value.latencyMs} ms ·{" "}
                                {new Date(diagnostic.value.checkedAt).toLocaleTimeString()}
                              </span>
                            </div>
                          )}
                        </article>
                      ))
                    ) : (
                      <div className="empty-gateways">
                        <Globe2 size={30} strokeWidth={1} />
                        <h3>Your agent belongs here.</h3>
                        <p>Connect a Hermes gateway, then make yourself at home.</p>
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => edit("new")}
                        >
                          Connect an agent <ArrowUpRight size={17} />
                        </button>
                      </div>
                    )}
                  </div>
                  <button type="button" className="guide-link" onClick={() => navigate("guide")}>
                    <CircleHelp size={17} /> A little help getting connected{" "}
                    <ArrowUpRight size={15} />
                  </button>
                </>
              )}
              {error && (
                <p className="error-banner" role="alert">
                  {error}
                </p>
              )}
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

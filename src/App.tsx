import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, MessageCircle, Plus, Settings as SettingsIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { voiceIsOpen } from "../shared/voice";
import { Brand } from "./Brand";
import { Rainforest } from "./Rainforest";
import { Settings, type SettingsSection } from "./Settings";
import { TextChat } from "./TextChat";
import { useRio } from "./useRio";
import { useVoice } from "./useVoice";
import { VoiceStage } from "./VoiceStage";

export default function App() {
  const vm = useRio();
  const voice = useVoice(vm.prepareVoiceConversation, (id) => void vm.recoverVoiceConversation(id));
  const [settings, setSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("gateways");
  const [text, setText] = useState(false);
  const [debug, setDebug] = useState(() => {
    const development = ["rio.dev.hexly.ai", "localhost", "127.0.0.1"].includes(location.hostname);
    try {
      const saved = localStorage.getItem("rio.debug-tools");
      return saved === null ? development : saved === "true";
    } catch {
      return development;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("rio.debug-tools", String(debug));
    } catch {
      // Storage may be unavailable in restricted browsing contexts.
    }
  }, [debug]);
  const voiceOpen =
    ["starting", "connected", "closing"].includes(voice.phase) ||
    (!!voice.session && voiceIsOpen(voice.session.status));
  const agent = voiceOpen ? voice.session?.agentName || vm.gateway?.name : vm.gateway?.name;
  function openSettings(section: SettingsSection = "gateways") {
    setText(false);
    setSettingsSection(section);
    setSettings(true);
  }
  async function refresh() {
    await Promise.all([vm.refresh(), voice.refreshSettings()]);
  }

  return (
    <div className={`app ${voiceOpen ? "in-conversation" : ""}`}>
      <Rainforest
        energy={Math.max(
          voice.muted ? 0 : voice.levels.input,
          voice.quiet ? 0 : voice.levels.output,
        )}
      />
      <header className="site-header">
        <a className="brand-button" aria-label="About Rio" href="/">
          <Brand />
        </a>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            className="agent-picker"
            aria-label="Select agent"
            disabled={voiceOpen || vm.loading || vm.sending}
          >
            <span className={`status-dot ${vm.gateway?.status || "unverified"}`} />
            <span>{agent || "Your agent"}</span>
            <ChevronDown size={14} />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="gateway-menu agent-menu"
              align="center"
              sideOffset={12}
            >
              <DropdownMenu.Label>YOUR AGENTS</DropdownMenu.Label>
              {vm.gateways.map((g) => (
                <DropdownMenu.Item
                  key={g.id}
                  onSelect={() => {
                    if (g.id !== vm.gatewayId) {
                      vm.newConversation(g.id);
                      voice.reset();
                    }
                  }}
                >
                  <span className="agent-monogram">{g.name.charAt(0)}</span>
                  <div>
                    <strong>{g.name}</strong>
                    <span>
                      {g.voice} · {g.machine}
                    </span>
                  </div>
                  {g.id === vm.gatewayId ? (
                    <Check size={16} />
                  ) : (
                    <span className={`status-dot ${g.status}`} />
                  )}
                </DropdownMenu.Item>
              ))}
              {!vm.gateways.length && (
                <p className="menu-empty">Bring your first agent into Rio.</p>
              )}
              <DropdownMenu.Separator />
              <DropdownMenu.Item onSelect={() => openSettings()}>
                <Plus size={17} />
                <span>Manage agents</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <nav className="header-actions" aria-label="Main navigation">
          <button
            type="button"
            className="icon-button"
            aria-label="Text conversations"
            title="Text conversations"
            onClick={() => setText(true)}
          >
            <MessageCircle size={21} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Settings"
            title="Settings"
            onClick={() => openSettings()}
          >
            <SettingsIcon size={21} strokeWidth={1.6} />
          </button>
        </nav>
      </header>
      <VoiceStage
        vm={voice}
        gateway={vm.gateway}
        debug={debug}
        loading={vm.loading}
        blocked={vm.busy || !!vm.pending || vm.sending}
        configure={() => openSettings(vm.gateway ? "voice" : "gateways")}
        openText={() => setText(true)}
      />
      {vm.error && !text && !voice.error && (
        <div className="connection-error error-banner" role="alert">
          {vm.error}
        </div>
      )}
      <Settings
        open={settings}
        onOpenChange={setSettings}
        gateways={vm.gateways}
        refresh={refresh}
        initialSection={settingsSection}
        debug={debug}
        setDebug={setDebug}
      />
      <TextChat
        open={text}
        onOpenChange={setText}
        vm={vm}
        voiceOpen={voiceOpen}
        debug={debug}
        configure={() => openSettings()}
      />
    </div>
  );
}

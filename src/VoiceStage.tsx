import {
  ArrowUpRight,
  AudioLines,
  Check,
  LoaderCircle,
  Mic,
  MicOff,
  PhoneOff,
  ShieldCheck,
  Square,
  SquareTerminal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef } from "react";
import type { Gateway } from "../shared/types";
import { voiceIsOpen, voiceTurns } from "../shared/voice";
import type { useVoice } from "./useVoice";

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function VoiceStage({
  vm,
  gateway,
  debug,
  loading,
  blocked,
  configure,
  openText,
}: {
  vm: ReturnType<typeof useVoice>;
  gateway?: Gateway;
  debug: boolean;
  loading: boolean;
  blocked: boolean;
  configure: () => void;
  openText: () => void;
}) {
  const lyrics = useRef<HTMLDivElement>(null);
  const active = vm.phase === "connected";
  const starting = vm.phase === "starting";
  const closing = vm.phase === "closing";
  const ended = vm.phase === "ended";
  const recovered = !vm.owned && !!vm.session && voiceIsOpen(vm.session.status);
  const name =
    active || closing || recovered ? vm.session?.agentName || gateway?.name : gateway?.name;
  const task = vm.session?.run;
  const taskBusy =
    !!task && ["queued", "running", "waiting_for_approval", "stopping"].includes(task.status);
  const taskLabel =
    !task || taskBusy
      ? "Task in progress"
      : task.status === "completed"
        ? "Task complete"
        : task.status === "cancelled"
          ? "Task stopped"
          : "Task needs attention";
  const turns = voiceTurns(vm.fragments).slice(-10);
  const speaking = vm.levels.output > 0.045 && !vm.quiet;
  const error =
    vm.error ||
    vm.session?.error ||
    (task?.status === "failed"
      ? task.error || "This task could not finish. Open the text conversation to review it."
      : "");
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll lyrics whenever transcript fragments update
  useEffect(() => {
    const element = lyrics.current;
    element?.scrollTo({
      top: element.scrollHeight,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [vm.fragments]);

  const status = closing
    ? "Ending your call"
    : starting
      ? `Connecting to ${name || "your agent"}`
      : recovered
        ? "A call is open in another window"
        : ended
          ? "Until next time"
          : active
            ? vm.muted
              ? "Microphone off"
              : speaking
                ? "Speaking"
                : "Listening"
            : loading || vm.phase === "loading"
              ? "Finding your space"
              : name
                ? `${name} is here`
                : "A space for your voice";

  return (
    <main
      className={`voice-stage ${active ? "is-live" : ""} ${turns.length ? "has-lyrics" : ""}`}
      aria-label="Voice conversation"
    >
      <div className="stage-content">
        <div className="voice-presence" role="status">
          <span className={`presence-dot ${active ? "live" : ""}`} />
          <span>{status}</span>
          {active && <span className="call-duration">{clock(vm.elapsed)}</span>}
        </div>
        {turns.length ? (
          <>
            <h1 className="sr-only">Conversation with {name}</h1>
            <div
              className="lyrics"
              ref={lyrics}
              role="log"
              aria-live="off"
              aria-label="Live captions"
            >
              <div className="lyrics-flow">
                {turns.map((turn, index) => (
                  <p
                    key={`${turn.role}:${turn.startMs}`}
                    className={`lyric ${turn.role} ${index === turns.length - 1 ? "current" : ""}`}
                  >
                    {turn.text}
                  </p>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="voice-intro">
            <div className="water-mark" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <h1>
              {active ? (
                <>
                  Go on.
                  <br />
                  <em>I’m here.</em>
                </>
              ) : recovered ? (
                <>
                  Pick up
                  <br />
                  <em>your flow.</em>
                </>
              ) : ended ? (
                <>
                  A little
                  <br />
                  <em>lighter.</em>
                </>
              ) : (
                <>
                  Let it <em>flow.</em>
                </>
              )}
            </h1>
            <p>
              {recovered
                ? "You can end the other call here."
                : closing
                  ? "Bringing this conversation to a close."
                  : starting
                    ? "A moment, and we’re together."
                    : active
                      ? "A thought, a question, anything."
                      : ended
                        ? "Room for another thought, whenever you’re ready."
                        : "A thought, a question, anything. Just say it."}
            </p>
          </div>
        )}
        {active && (
          <div
            className="voice-meter"
            style={
              {
                "--input-level": vm.muted ? 0 : vm.levels.input,
                "--output-level": vm.quiet ? 0 : vm.levels.output,
              } as CSSProperties
            }
            aria-hidden="true"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((slot) => (
              <i
                key={`bar-${slot}`}
                style={{ "--bar": 1 - Math.abs(slot - 4) / 6 } as CSSProperties}
              />
            ))}
          </div>
        )}
      </div>

      <div className="voice-notices">
        {vm.playbackBlocked && (
          <button
            type="button"
            className="playback-prompt"
            onClick={() => void vm.enablePlayback()}
          >
            <Volume2 size={18} /> Tap to hear {name}
          </button>
        )}
        {debug && (task || vm.session?.activity) && (
          <section className="voice-task" aria-label="Tool activity">
            <span className="task-symbol">
              {taskBusy ? (
                <LoaderCircle size={17} className="spin" />
              ) : task?.status === "completed" ? (
                <Check size={17} />
              ) : (
                <Square size={15} />
              )}
            </span>
            <div>
              <strong>
                {vm.session?.agentName || name} · {taskLabel}
              </strong>
              <span>
                {task?.approval
                  ? "Your permission is needed"
                  : vm.session?.activity || task?.status}
              </span>
            </div>
            <span
              className="debug-tag"
              role="img"
              aria-label="Debug activity"
              title="Debug activity"
            >
              <SquareTerminal size={15} strokeWidth={1.5} aria-hidden="true" />
            </span>
          </section>
        )}
        {task?.approval && (
          <div className="approval-card voice-approval">
            <ShieldCheck size={21} />
            <div>
              <h2>A moment for your permission.</h2>
              <p>{task.approval.description || "Review this action before it continues."}</p>
              {task.approval.command && <pre>{task.approval.command}</pre>}
              <div className="approval-actions">
                <button
                  type="button"
                  className="subtle-button"
                  disabled={!!vm.controlPending}
                  aria-busy={vm.controlPending === "deny"}
                  onClick={() => void vm.control("approval", "deny")}
                >
                  {vm.controlPending === "deny" && (
                    <LoaderCircle size={15} className="spin" aria-hidden="true" />
                  )}
                  Deny
                </button>
                <button
                  type="button"
                  className="primary-button"
                  disabled={!!vm.controlPending}
                  aria-busy={vm.controlPending === "once"}
                  onClick={() => void vm.control("approval", "once")}
                >
                  Allow once{" "}
                  {vm.controlPending === "once" ? (
                    <LoaderCircle size={15} className="spin" aria-hidden="true" />
                  ) : (
                    <Check size={15} />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
        {error && (
          <p className="error-banner" role="alert">
            {error}
          </p>
        )}
        {blocked && !active && !starting && !closing && (
          <button type="button" className="playback-prompt" onClick={openText}>
            Your text task is still open. Pick it up <ArrowUpRight size={17} />
          </button>
        )}
      </div>

      <div className="voice-bottom">
        {active ? (
          <div className="call-controls">
            <button
              type="button"
              className={`call-toggle ${vm.muted ? "toggled" : ""}`}
              aria-label={vm.muted ? "Unmute microphone" : "Mute microphone"}
              aria-pressed={vm.muted}
              onClick={vm.toggleMic}
            >
              {vm.muted ? <MicOff /> : <Mic />}
            </button>
            <button
              type="button"
              className="end-call"
              aria-label="End call"
              onClick={() => void vm.end()}
            >
              <PhoneOff size={20} />
              <span>End call</span>
            </button>
            <button
              type="button"
              className={`call-toggle ${vm.quiet ? "toggled" : ""}`}
              aria-label={vm.quiet ? "Unmute speaker" : "Mute speaker"}
              aria-pressed={vm.quiet}
              onClick={vm.toggleSpeaker}
            >
              {vm.quiet ? <VolumeX /> : <Volume2 />}
            </button>
          </div>
        ) : starting || recovered ? (
          <button type="button" className="end-call" onClick={() => void vm.end()}>
            {starting ? <LoaderCircle size={18} className="spin" /> : <PhoneOff size={18} />}
            {starting ? "Cancel connection" : "End open call"}
          </button>
        ) : closing || loading || vm.phase === "loading" ? (
          <div className="call-wait">
            <LoaderCircle size={21} className="spin" />
            {closing ? "Closing your call…" : "One moment…"}
          </div>
        ) : (
          <button
            type="button"
            className="start-call"
            aria-label={
              !gateway
                ? "Connect your agent"
                : !vm.settings
                  ? "Set up your voice"
                  : ended
                    ? "Talk again"
                    : "Start voice conversation"
            }
            disabled={blocked}
            onClick={() => (!gateway || !vm.settings ? configure() : void vm.start())}
          >
            <span className="start-symbol">
              <Mic size={22} strokeWidth={1.7} />
            </span>
            <span>
              {!gateway
                ? "Connect your agent"
                : !vm.settings
                  ? "Set up your voice"
                  : ended
                    ? "Talk again"
                    : "Let’s talk"}
            </span>
            <ArrowUpRight size={20} strokeWidth={1.5} />
          </button>
        )}
        <div className="voice-footnote">
          {active ? (
            <>
              <span>{vm.quiet ? "Sound off" : "Speak freely. Interrupt naturally."}</span>
              {taskBusy && (
                <button
                  type="button"
                  disabled={!!vm.controlPending || task.status === "stopping"}
                  onClick={() => void vm.control("stop")}
                >
                  <Square size={11} fill="currentColor" />
                  {task.status === "stopping" ? "Stopping" : "Stop task"}
                </button>
              )}
            </>
          ) : ended && vm.session ? (
            <>
              <span>
                {debug
                  ? vm.session.usageFinal
                    ? `${clock(vm.session.usageSeconds || 0)} · Voice usage confirmed`
                    : "Final voice usage is unconfirmed"
                  : "Your conversation is saved."}
              </span>
              <button type="button" onClick={openText}>
                View conversation <ArrowUpRight size={13} />
              </button>
            </>
          ) : !starting && !closing ? (
            "Your own agent. A natural conversation."
          ) : (
            "\u00a0"
          )}
        </div>
      </div>
      <footer className="voice-footer">
        <span>
          <span className="tiny-line" /> A LITTLE CLOSER TO NATURE
        </span>
        <AudioLines size={20} strokeWidth={1.2} />
        <span>SPACE TO SPEAK. ROOM TO THINK.</span>
      </footer>
    </main>
  );
}

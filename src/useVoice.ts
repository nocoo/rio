import { useEffect, useRef, useState } from "react";

import type { Conversation } from "../shared/types";
import {
  keepVoiceFragment,
  type VoiceFragment,
  voiceIsOpen,
  type VoiceSession,
  type VoiceSettings,
} from "../shared/voice";
import { api, ApiError } from "./api";

type Phase = "loading" | "ready" | "starting" | "connected" | "closing" | "ended";
interface Media {
  peer: RTCPeerConnection;
  channel: RTCDataChannel;
  audio: HTMLAudioElement;
  microphone: MediaStream | null;
  wakeLock: WakeLockSentinel | null;
  meter: ReturnType<typeof setTimeout> | null;
  id: string | null;
  started: boolean;
}

async function gatherIce(peer: RTCPeerConnection) {
  if (peer.iceGatheringState === "complete") return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          "Audio networking took too long to prepare. Check your connection and try again.",
        ),
      );
    }, 10_000);
    const changed = () => {
      if (peer.iceGatheringState === "complete") {
        cleanup();
        resolve();
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", changed);
    };
    peer.addEventListener("icegatheringstatechange", changed);
  });
}

function mediaError(error: unknown) {
  if (error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name))
    return "Allow microphone access for Rio in your browser, then start the call again.";
  if (error instanceof DOMException && error.name === "NotFoundError")
    return "No microphone is available. Connect one and start the call again.";
  if (error instanceof DOMException && error.name === "NotReadableError")
    return "Your microphone is unavailable. Check that another app is not holding it.";
  return error instanceof Error ? error.message : "The voice connection could not start.";
}

export function useVoice(prepare: () => Promise<Conversation>, onEnded: (id: string) => void) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [settings, setSettings] = useState<VoiceSettings | null>(null);
  const [session, setSession] = useState<VoiceSession | null>(null);
  const [fragments, setFragments] = useState<VoiceFragment[]>([]);
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [levels, setLevels] = useState({ input: 0, output: 0 });
  const [elapsed, setElapsed] = useState(0);
  const [owned, setOwned] = useState(false);
  const [controlPending, setControlPending] = useState<"stop" | "once" | "deny" | null>(null);
  const controlRequest = useRef<string | null>(null);
  const answeredApprovals = useRef(new Set<string>());
  const media = useRef<Media | null>(null);
  const current = useRef<VoiceSession | null>(null);
  const currentPhase = useRef<Phase>("loading");
  const epoch = useRef(0);
  const starting = useRef(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollingId = useRef<string | null>(null);
  const pollFailures = useRef(0);
  const finishedId = useRef<string | null>(null);
  const latest = useRef({ prepare, onEnded });
  latest.current = { prepare, onEnded };

  function phaseTo(value: Phase) {
    currentPhase.current = value;
    setPhase(value);
  }

  function releaseMedia() {
    const m = media.current;
    media.current = null;
    if (!m) return;
    if (m.meter) clearTimeout(m.meter);
    for (const track of m.microphone?.getTracks() ?? []) track.stop();
    m.channel.close();
    m.peer.close();
    m.audio.pause();
    m.audio.srcObject = null;
    void m.wakeLock?.release().catch(() => {});
    setLevels({ input: 0, output: 0 });
  }

  function applySession(value: VoiceSession) {
    if (
      current.current?.id === value.id &&
      !voiceIsOpen(current.current.status) &&
      voiceIsOpen(value.status)
    )
      value = current.current;
    if (
      value.run?.approval &&
      answeredApprovals.current.has(`${value.run.id}:${value.run.approval.request_id}`)
    ) {
      value = {
        ...value,
        run: {
          ...value.run,
          status: value.run.status === "waiting_for_approval" ? "running" : value.run.status,
          approval: undefined,
        },
      };
    }
    current.current = value;
    setSession(value);
    setFragments((previous) => value.transcript.reduce(keepVoiceFragment, previous));
    if (!voiceIsOpen(value.status)) {
      releaseMedia();
      phaseTo("ended");
      pollingId.current = null;
      if (pollTimer.current) clearTimeout(pollTimer.current);
      if (finishedId.current !== value.id) {
        finishedId.current = value.id;
        latest.current.onEnded(value.conversationId);
      }
    } else if (value.status === "closing") {
      phaseTo("closing");
      releaseMedia();
    }
  }

  async function poll(id: string) {
    if (pollingId.current !== id) return;
    try {
      const m = media.current;
      const heartbeat = m?.id === id && !["closing", "ended"].includes(currentPhase.current);
      const result = await api<{ session: VoiceSession }>(
        `/voice/sessions/${id}/${heartbeat ? "heartbeat" : "status"}`,
        heartbeat
          ? {
              connected:
                m.started &&
                m.peer.connectionState === "connected" &&
                m.channel.readyState === "open",
            }
          : undefined,
        "POST",
        AbortSignal.timeout(8_000),
      );
      if (pollingId.current !== id) return;
      pollFailures.current = 0;
      applySession(result.session);
    } catch (e) {
      if (pollingId.current !== id) return;
      if (!(starting.current && e instanceof ApiError && e.status === 404)) pollFailures.current++;
      if (pollFailures.current >= 3) {
        setError(
          "The control connection was lost. Audio has stopped; final voice usage is unconfirmed. The server will close the abandoned call.",
        );
        releaseMedia();
        phaseTo("ended");
        pollingId.current = null;
        void api(`/voice/sessions/${id}/close`, {}, "POST", AbortSignal.timeout(8_000)).catch(
          () => {},
        );
        return;
      }
    }
    if (pollingId.current === id) pollTimer.current = setTimeout(() => void poll(id), 2_000);
  }

  function watch(id: string) {
    if (pollingId.current === id) return;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollingId.current = id;
    pollFailures.current = 0;
    void poll(id);
  }

  async function end() {
    epoch.current++;
    const id = media.current?.id || current.current?.id;
    phaseTo("closing");
    releaseMedia();
    if (!id) {
      phaseTo("ended");
      return;
    }
    watch(id);
    try {
      const result = await api<{ session: VoiceSession }>(
        `/voice/sessions/${id}/close`,
        {},
        "POST",
        AbortSignal.timeout(10_000),
      );
      if (pollingId.current === id) applySession(result.session);
    } catch (e) {
      if (
        pollingId.current === id &&
        !(starting.current && e instanceof ApiError && e.status === 404)
      )
        setError("The close request has not been confirmed yet. Rio is checking the session.");
    }
  }

  useEffect(() => {
    let disposed = false;
    phaseTo("loading");
    setError("");
    setOwned(false);
    setMuted(false);
    setQuiet(false);
    setPlaybackBlocked(false);
    setFragments([]);
    setSession(null);
    current.current = null;
    void Promise.all([
      api<{ settings: VoiceSettings | null }>("/voice/settings"),
      api<{ session: VoiceSession | null }>("/voice/sessions/current"),
    ])
      .then(([configuration, active]) => {
        if (disposed) return;
        setSettings(configuration.settings);
        phaseTo("ready");
        if (active.session) {
          applySession(active.session);
          watch(active.session.id);
        }
      })
      .catch((e) => {
        if (!disposed) {
          setError(mediaError(e));
          phaseTo("ended");
        }
      });
    const leave = () => {
      const m = media.current;
      if (!m) return;
      epoch.current++;
      const id = m.id;
      releaseMedia();
      phaseTo(id ? "closing" : "ended");
      if (id) {
        navigator.sendBeacon(
          `/api/voice/sessions/${id}/close`,
          new Blob(["{}"], { type: "application/json" }),
        );
        if (!disposed) watch(id);
      }
    };
    const visibility = () => {
      if (document.hidden) leave();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- increment live epoch ref to invalidate in-flight async work on unmount
      epoch.current++;
      pollingId.current = null;
      if (pollTimer.current) clearTimeout(pollTimer.current);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", visibility);
      leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialize voice state once per conversation mount
  }, []);

  async function refreshSettings() {
    const { settings } = await api<{ settings: VoiceSettings | null }>("/voice/settings");
    setSettings(settings);
  }

  function reset() {
    if (starting.current || (current.current && voiceIsOpen(current.current.status))) return;
    current.current = null;
    setSession(null);
    setFragments([]);
    setError("");
    setElapsed(0);
    setOwned(false);
    phaseTo("ready");
  }

  async function start() {
    if (
      starting.current ||
      document.hidden ||
      !settings ||
      (current.current && voiceIsOpen(current.current.status))
    )
      return;
    starting.current = true;
    const version = ++epoch.current;
    const valid = () => version === epoch.current;
    controlRequest.current = null;
    answeredApprovals.current.clear();
    setControlPending(null);
    setError("");
    setMuted(false);
    setQuiet(false);
    setPlaybackBlocked(false);
    setFragments([]);
    setSession(null);
    current.current = null;
    setOwned(true);
    setElapsed(0);
    phaseTo("starting");
    let m: Media | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection)
        throw new Error(
          "This browser cannot make a voice call. Open Rio over HTTPS in a current browser.",
        );
      const peer = new RTCPeerConnection();
      const channel = peer.createDataChannel("oai-events");
      const audio = new Audio();
      audio.autoplay = true;
      audio.setAttribute("playsinline", "");
      m = {
        peer,
        channel,
        audio,
        microphone: null,
        wakeLock: null,
        meter: null,
        id: null,
        started: false,
      };
      media.current = m;
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!valid()) {
        for (const track of microphone.getTracks()) track.stop();
        return;
      }
      m.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
        track.enabled = false;
        peer.addTransceiver(track, { direction: "sendrecv", streams: [microphone] });
      }
      const resource = m;
      peer.ontrack = (event) => {
        if (media.current !== resource) return;
        const stream = event.streams[0] || new MediaStream([event.track]);
        audio.srcObject = stream;
        void audio.play().catch(() => {
          if (media.current === resource) setPlaybackBlocked(true);
        });
      };
      peer.onconnectionstatechange = () => {
        if (
          media.current === resource &&
          ["failed", "disconnected"].includes(peer.connectionState) &&
          currentPhase.current !== "closing"
        ) {
          setError("The audio connection was interrupted. Your Hermes task is preserved.");
          void end();
        }
      };
      const activate = () => {
        if (
          media.current !== resource ||
          !valid() ||
          document.hidden ||
          currentPhase.current !== "starting" ||
          current.current?.status !== "active" ||
          !resource.started ||
          channel.readyState !== "open"
        )
          return;
        microphone.getAudioTracks().forEach((track) => {
          track.enabled = true;
        });
        phaseTo("connected");
        void navigator.wakeLock
          ?.request("screen")
          .then((lock) => {
            if (media.current !== resource || currentPhase.current !== "connected") {
              void lock.release().catch(() => {});
              return;
            }
            resource.wakeLock = lock;
          })
          .catch(() => {});
      };
      channel.onopen = activate;
      channel.onmessage = (message) => {
        if (media.current !== resource) return;
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(String(message.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!event || typeof event !== "object" || Array.isArray(event)) return;
        const eventType = typeof event.type === "string" ? event.type : "";
        if (eventType === "session.started") {
          resource.started = true;
          activate();
        }
        if (
          ["session.input_transcript.delta", "session.output_transcript.delta"].includes(
            eventType,
          ) &&
          typeof event.delta === "string" &&
          typeof event.start_ms === "number" &&
          typeof event.end_ms === "number"
        ) {
          setFragments((previous) =>
            keepVoiceFragment(previous, {
              role: eventType === "session.input_transcript.delta" ? "user" : "assistant",
              text: event.delta as string,
              startMs: event.start_ms as number,
              endMs: event.end_ms as number,
            }),
          );
        }
        if (eventType === "session.closed") {
          releaseMedia();
          phaseTo("closing");
        }
      };
      channel.onclose = () => {
        if (media.current === resource && !["closing", "ended"].includes(currentPhase.current))
          void end();
      };
      await peer.setLocalDescription(await peer.createOffer());
      await gatherIce(peer);
      if (!valid()) return;
      const conversation = await latest.current.prepare();
      if (!valid()) return;
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("The browser could not prepare an audio connection.");
      m.id = crypto.randomUUID();
      const result = await api<{ session: VoiceSession; sdp: string | null }>(
        "/voice/sessions",
        { requestId: m.id, conversationId: conversation.id, sdp },
        "POST",
        AbortSignal.timeout(45_000),
      );
      if (!valid()) {
        const closed = await api<{ session: VoiceSession }>(
          `/voice/sessions/${m.id}/close`,
          {},
          "POST",
          AbortSignal.timeout(10_000),
        );
        if (pollingId.current === m.id) applySession(closed.session);
        return;
      }
      applySession(result.session);
      if (result.session.status !== "active" || !result.sdp)
        throw new Error(
          result.session.error ||
            "This voice connection has already ended. Start a new call when you are ready.",
        );
      watch(m.id);
      await peer.setRemoteDescription({ type: "answer", sdp: result.sdp });
      async function measure() {
        if (media.current !== resource) return;
        let input = 0,
          output = 0;
        try {
          const stats = await peer.getStats();
          stats.forEach((stat) => {
            if (stat.kind !== "audio" || !Number.isFinite(stat.audioLevel)) return;
            const level = Math.max(0, Math.min(1, stat.audioLevel * 5));
            if (stat.type === "media-source") input = level;
            if (stat.type === "inbound-rtp") output = level;
          });
        } catch {
          // Peer stats may fail briefly while WebRTC closes.
        }
        if (media.current !== resource) return;
        setLevels((previous) =>
          previous.input === input && previous.output === output ? previous : { input, output },
        );
        setElapsed(Math.max(0, Math.floor((Date.now() - result.session.startedAt) / 1000)));
        resource.meter = setTimeout(() => void measure(), 100);
      }
      void measure();
    } catch (e) {
      if (valid()) {
        setError(mediaError(e));
        if (e instanceof ApiError && [400, 401, 403, 404, 409, 413].includes(e.status)) {
          pollingId.current = null;
          if (pollTimer.current) clearTimeout(pollTimer.current);
          releaseMedia();
          phaseTo("ended");
        } else if (m?.id) await end();
        else {
          releaseMedia();
          phaseTo("ended");
        }
      }
    } finally {
      starting.current = false;
      if (!valid() && media.current === m) releaseMedia();
    }
  }

  function toggleMic() {
    const m = media.current;
    if (!m) return;
    const value = !muted;
    m.microphone?.getAudioTracks().forEach((track) => {
      track.enabled = !value;
    });
    if (m.channel.readyState === "open")
      m.channel.send(
        JSON.stringify({ type: value ? "session.input_audio.mute" : "session.input_audio.unmute" }),
      );
    setMuted(value);
  }

  function toggleSpeaker() {
    const m = media.current;
    if (!m) return;
    m.audio.muted = !quiet;
    setQuiet(!quiet);
  }

  async function enablePlayback() {
    const m = media.current;
    if (!m) return;
    try {
      await m.audio.play();
      setPlaybackBlocked(false);
    } catch {
      setError("Your browser could not play the audio. Check its sound permissions.");
    }
  }

  async function control(action: "stop" | "approval", choice?: "once" | "deny") {
    const run = current.current?.run;
    if (
      !run ||
      controlRequest.current ||
      (action === "approval" && (!choice || !run.approval?.request_id))
    )
      return;
    const sessionId = current.current!.id;
    const key = `${run.id}:${action}:${run.approval?.request_id || ""}`;
    controlRequest.current = key;
    setControlPending(action === "approval" ? choice! : "stop");
    setError("");
    try {
      const result = await api<{ session?: VoiceSession }>(
        `/runs/${run.id}/${action}`,
        action === "approval" ? { requestId: run.approval?.request_id, choice } : {},
        "POST",
        AbortSignal.timeout(25_000),
      );
      if (current.current?.id === sessionId) {
        if (action === "approval")
          answeredApprovals.current.add(`${run.id}:${run.approval!.request_id}`);
        if (result.session) applySession(result.session);
      }
    } catch (e) {
      if (current.current?.id === sessionId) setError(mediaError(e));
    } finally {
      if (controlRequest.current === key) {
        controlRequest.current = null;
        setControlPending(null);
      }
    }
  }

  return {
    phase,
    settings,
    session,
    fragments,
    error,
    muted,
    quiet,
    playbackBlocked,
    levels,
    elapsed,
    owned,
    controlPending,
    start,
    end,
    toggleMic,
    toggleSpeaker,
    enablePlayback,
    control,
    refreshSettings,
    reset,
  };
}

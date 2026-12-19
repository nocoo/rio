import { useCallback, useEffect, useRef, useState } from "react";

import type { Conversation, Gateway, Message, Run, RunEvent } from "../shared/types";
import { api, ApiError } from "./api";
import { type MessageEcho, reconcileMessages } from "./messages";

const active = (run: Run | null) =>
  !!run && ["queued", "running", "waiting_for_approval", "stopping"].includes(run.status);
interface PendingSend {
  conversationId: string;
  input: string;
  requestId: string;
  afterId: string | null;
}
export function useRio() {
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [gatewayId, setGatewayId] = useState(() => {
    try {
      return localStorage.getItem("rio.gateway-id") || "";
    } catch {
      return "";
    }
  });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [stream, setStream] = useState("");
  const [activity, setActivity] = useState("");
  const [approval, setApproval] = useState<RunEvent | null>(null);
  const [approvalPending, setApprovalPending] = useState<"once" | "deny" | null>(null);
  const approvalRequest = useRef<string | null>(null);
  const answeredApprovals = useRef(new Set<string>());
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<PendingSend | null>(null);
  const pendingSends = useRef(new Map<string, PendingSend>());
  const echoes = useRef(new Map<string, MessageEcho[]>());
  const confirmedMessages = useRef(new Map<string, string>());
  const messageLoad = useRef(0);
  const subscribed = useRef(new Set<string>());
  const viewId = useRef<string | null>(null);
  const revision = useRef(0);
  const submitting = useRef(false);
  const refresh = useCallback(async () => {
    const [g, c] = await Promise.all([
      api<{ gateways: Gateway[] }>("/gateways"),
      api<{ conversations: Conversation[] }>("/conversations"),
    ]);
    setGateways(g.gateways);
    setConversations(c.conversations);
    setGatewayId((id) =>
      g.gateways.some((gateway) => gateway.id === id) ? id : g.gateways[0]?.id || "",
    );
  }, []);
  useEffect(() => {
    try {
      if (gateways.some((gateway) => gateway.id === gatewayId))
        localStorage.setItem("rio.gateway-id", gatewayId);
    } catch {
      // Storage may be unavailable in restricted browsing contexts.
    }
  }, [gatewayId, gateways]);
  useEffect(() => {
    void refresh()
      .catch((e) => setError(String(e.message)))
      .finally(() => setLoading(false));
  }, [refresh]);
  const loadMessages = useCallback(async (id: string, version = revision.current) => {
    const load = ++messageLoad.current;
    const data = await api<{ conversation: Conversation; messages: Message[] }>(
      `/conversations/${id}`,
    );
    if (viewId.current === id && revision.current === version && messageLoad.current === load) {
      const merged = reconcileMessages(
        data.messages,
        echoes.current.get(id) || [],
        confirmedMessages.current,
      );
      echoes.current.set(id, merged.pending);
      setConversation(data.conversation);
      setMessages(merged.messages);
    }
    return data;
  }, []);
  useEffect(() => {
    if (!run || !active(run)) return;
    let disposed = false;
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polling = false;
    const currentRun = run;
    const version = revision.current;
    const current = () =>
      !disposed && revision.current === version && viewId.current === currentRun.conversationId;
    const settle = async () => {
      if (!current() || polling) return;
      clearTimeout(timer);
      polling = true;
      try {
        const data = await api<{ run: Run }>(`/runs/${currentRun.id}`);
        if (!current()) return;
        setRun(data.run);
        setApproval(
          data.run.approval &&
            !answeredApprovals.current.has(`${currentRun.id}:${data.run.approval.request_id}`)
            ? data.run.approval
            : null,
        );
        if (active(data.run)) {
          if (data.run.output !== undefined) setStream(data.run.output);
          setActivity(data.run.status === "stopping" ? "Stopping" : "Thinking");
          timer = setTimeout(() => void settle(), 2000);
          return;
        }
        await loadMessages(currentRun.conversationId, version);
        if (!current()) return;
        setStream("");
        setApproval(null);
        setActivity("");
        if (data.run.error) setError(data.run.error);
        await refresh();
      } catch (e) {
        if (current()) {
          setError((e as Error).message);
          timer = setTimeout(() => void settle(), 5000);
        }
      } finally {
        polling = false;
      }
    };
    if (subscribed.current.has(run.id)) void settle();
    else {
      subscribed.current.add(run.id);
      source = new EventSource(`/api/runs/${run.id}/events`);
      source.onmessage = (message) => {
        if (!current()) return;
        let event: RunEvent;
        try {
          event = JSON.parse(message.data) as RunEvent;
        } catch {
          return;
        }
        if (event.event === "message.delta")
          setStream((s) => s + (event.delta || event.text || event.content || ""));
        if (event.event === "tool.started")
          setActivity(`Using ${event.tool_name || event.tool || event.name || "a tool"}`);
        if (event.event === "tool.completed") setActivity("Thinking");
        if (
          event.event === "approval.request" &&
          !answeredApprovals.current.has(`${currentRun.id}:${event.request_id}`)
        ) {
          if (currentRun.approvalMode === "auto") void settle();
          else setApproval(event);
        }
        if (event.event === "approval.responded")
          setApproval((previous) => (previous?.request_id === event.request_id ? null : previous));
        if (
          ["run.completed", "run.failed", "run.cancelled", "run.interrupted"].includes(event.event)
        ) {
          source?.close();
          void settle();
        }
      };
      source.onerror = () => {
        source?.close();
        if (current()) {
          setActivity("Checking task status");
          void settle();
        }
      };
    }
    return () => {
      disposed = true;
      source?.close();
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-subscribe only when active run identity changes
  }, [run?.id, loadMessages, refresh]);
  function clearView(id: string | null) {
    approvalRequest.current = null;
    answeredApprovals.current.clear();
    setApprovalPending(null);
    revision.current++;
    viewId.current = id;
    setMessages([]);
    setRun(null);
    setStream("");
    setApproval(null);
    setError("");
    setActivity("");
    setPending(id ? pendingSends.current.get(id) || null : null);
  }
  function newConversation(id = gatewayId) {
    clearView(null);
    setGatewayId(id);
    setConversation(null);
  }
  async function openConversation(item: Conversation) {
    clearView(item.id);
    setGatewayId(item.gatewayId);
    setConversation(item);
    const version = revision.current;
    try {
      const data = await loadMessages(item.id, version);
      if (data.conversation.activeRunId && revision.current === version) {
        const result = await api<{ run: Run }>(`/runs/${data.conversation.activeRunId}`);
        if (revision.current !== version) return;
        subscribed.current.add(result.run.id);
        setApproval(result.run.approval || null);
        setStream(active(result.run) ? result.run.output || "" : "");
        setRun(result.run);
        if (!active(result.run)) await loadMessages(item.id, version);
      }
    } catch (e) {
      if (revision.current === version) setError((e as Error).message);
    }
  }
  function showAccepted(task: PendingSend, version: number) {
    const id = `sent:${task.requestId}`;
    const pending = echoes.current.get(task.conversationId) || [];
    if (pending.some((message) => message.id === id)) return;
    const message: MessageEcho = { id, role: "user", content: task.input, afterId: task.afterId };
    echoes.current.set(task.conversationId, [...pending, message]);
    if (revision.current === version && viewId.current === task.conversationId)
      setMessages((current) => [...current, message]);
  }
  async function admit(task: PendingSend, version: number) {
    pendingSends.current.set(task.conversationId, task);
    let admitted = false;
    try {
      const result = await api<{ run: Run }>(`/conversations/${task.conversationId}/runs`, {
        input: task.input,
        requestId: task.requestId,
      });
      pendingSends.current.delete(task.conversationId);
      admitted = true;
      showAccepted(task, version);
      void refresh().catch(() => {});
      if (revision.current !== version) return false;
      setPending(null);
      setStream(active(result.run) ? result.run.output || "" : "");
      setApproval(result.run.approval || null);
      if (result.run.replayed) subscribed.current.add(result.run.id);
      setActivity(active(result.run) ? "Thinking" : "");
      setRun(result.run);
      await loadMessages(task.conversationId, version);
      return revision.current === version;
    } catch (e) {
      if (admitted) {
        if (revision.current === version)
          setError("Task accepted. Could not refresh the conversation; reopen it from history.");
        return revision.current === version;
      }
      const uncertain = !(e instanceof ApiError) || e.status >= 500 || e.status === 408;
      if (!uncertain) pendingSends.current.delete(task.conversationId);
      void refresh().catch(() => {});
      if (revision.current === version) {
        setPending(uncertain ? task : null);
        setError((e as Error).message);
      }
      return false;
    }
  }
  async function send(input: string) {
    if (!input.trim() || submitting.current || pending) return false;
    const version = revision.current;
    submitting.current = true;
    setError("");
    setSending(true);
    try {
      if (active(run)) {
        const task = {
          conversationId: run!.conversationId,
          input,
          requestId: crypto.randomUUID(),
          afterId: messages.at(-1)?.id ?? null,
        };
        await api(`/runs/${run!.id}/steer`, { input });
        showAccepted(task, version);
        if (revision.current !== version) return false;
        setActivity("Direction sent");
        return true;
      }
      let current = conversation;
      if (!current) {
        const data = await api<{ conversation: Conversation }>("/conversations", {
          gatewayId,
          title: input.slice(0, 80),
        });
        void refresh().catch(() => {});
        if (revision.current !== version) return false;
        current = data.conversation;
        viewId.current = current.id;
        setConversation(current);
      }
      return await admit(
        {
          conversationId: current.id,
          input,
          requestId: crypto.randomUUID(),
          afterId: messages.at(-1)?.id ?? null,
        },
        version,
      );
    } catch (e) {
      if (revision.current === version) setError((e as Error).message);
      return false;
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }
  async function retry() {
    if (!pending || submitting.current) return false;
    submitting.current = true;
    setSending(true);
    setError("");
    try {
      return await admit(pending, revision.current);
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }
  async function stop() {
    if (!run) return;
    const version = revision.current;
    try {
      await api(`/runs/${run.id}/stop`, {});
      if (revision.current === version) {
        setRun({ ...run, status: "stopping" });
        setActivity("Stopping");
      }
    } catch (e) {
      if (revision.current === version) setError((e as Error).message);
    }
  }
  async function resolveApproval(choice: "once" | "deny") {
    if (!run || !approval?.request_id || approvalRequest.current) return;
    const version = revision.current;
    const requestId = approval.request_id;
    const key = `${run.id}:${requestId}`;
    approvalRequest.current = key;
    setApprovalPending(choice);
    setError("");
    try {
      await api(
        `/runs/${run.id}/approval`,
        { requestId, choice },
        "POST",
        AbortSignal.timeout(25_000),
      );
      if (revision.current === version) {
        answeredApprovals.current.add(key);
        setApproval((previous) => (previous?.request_id === requestId ? null : previous));
      }
    } catch (e) {
      if (revision.current === version) setError((e as Error).message);
    } finally {
      if (approvalRequest.current === key) {
        approvalRequest.current = null;
        setApprovalPending(null);
      }
    }
  }
  async function prepareVoiceConversation() {
    if (submitting.current || pending || active(run))
      throw new Error("Let the current task finish before starting a voice call.");
    if (conversation) return conversation;
    if (!gatewayId) throw new Error("Choose a Hermes gateway before starting a call.");
    const version = revision.current;
    const data = await api<{ conversation: Conversation }>("/conversations", {
      gatewayId,
      title: "A voice conversation",
    });
    if (revision.current !== version)
      throw new Error(
        "The selected conversation changed. Start the call again from your chosen agent.",
      );
    viewId.current = data.conversation.id;
    setConversation(data.conversation);
    void refresh().catch(() => {});
    return data.conversation;
  }
  async function recoverVoiceConversation(id: string) {
    try {
      const item =
        conversation?.id === id
          ? conversation
          : conversations.find((item) => item.id === id) ||
            (await api<{ conversation: Conversation }>(`/conversations/${id}`)).conversation;
      await openConversation(item);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return {
    gateways,
    gatewayId,
    gateway: gateways.find((g) => g.id === gatewayId),
    conversations,
    conversation,
    messages,
    stream,
    run,
    activity,
    approval,
    approvalPending,
    error,
    setError,
    loading,
    sending,
    pending,
    retry,
    busy: active(run),
    refresh,
    newConversation,
    openConversation,
    send,
    stop,
    resolveApproval,
    prepareVoiceConversation,
    recoverVoiceConversation,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Conversation, Gateway, Message, Run, RunEvent } from '../shared/types';
import { api, ApiError } from './api';

const active = (run: Run | null) => !!run && ['queued', 'running', 'waiting_for_approval', 'stopping'].includes(run.status);
interface PendingSend { conversationId: string; input: string; requestId: string }
export function useRio() {
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [gatewayId, setGatewayId] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [stream, setStream] = useState('');
  const [activity, setActivity] = useState('');
  const [approval, setApproval] = useState<RunEvent | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<PendingSend | null>(null);
  const pendingSends = useRef(new Map<string, PendingSend>());
  const subscribed = useRef(new Set<string>());
  const viewId = useRef<string | null>(null);
  const revision = useRef(0);
  const submitting = useRef(false);
  const refresh = useCallback(async () => {
    const [g, c] = await Promise.all([api<{ gateways: Gateway[] }>('/gateways'), api<{ conversations: Conversation[] }>('/conversations')]);
    setGateways(g.gateways); setConversations(c.conversations);
    setGatewayId(id => id || g.gateways[0]?.id || '');
  }, []);
  useEffect(() => { void refresh().catch(e => setError(String(e.message))).finally(() => setLoading(false)); }, [refresh]);
  const loadMessages = useCallback(async (id: string, version = revision.current) => {
    const data = await api<{ conversation: Conversation; messages: Message[] }>(`/conversations/${id}`);
    if (viewId.current === id && revision.current === version) { setConversation(data.conversation); setMessages(data.messages); }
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
    const current = () => !disposed && revision.current === version && viewId.current === currentRun.conversationId;
    const settle = async () => {
      if (!current() || polling) return;
      polling = true;
      try {
        const data = await api<{ run: Run }>(`/runs/${currentRun.id}`);
        if (!current()) return;
        setRun(data.run); setApproval(data.run.approval || null);
        if (active(data.run)) {
          if (data.run.output !== undefined) setStream(data.run.output);
          setActivity(data.run.status === 'stopping' ? 'Stopping' : 'Thinking');
          timer = setTimeout(() => void settle(), 2000); return;
        }
        await loadMessages(currentRun.conversationId, version);
        if (!current()) return;
        setStream(''); setApproval(null); setActivity('');
        if (data.run.error) setError(data.run.error);
        await refresh();
      } catch (e) { if (current()) { setError((e as Error).message); timer = setTimeout(() => void settle(), 5000); } }
      finally { polling = false; }
    };
    if (subscribed.current.has(run.id)) void settle();
    else {
      subscribed.current.add(run.id);
      source = new EventSource(`/api/runs/${run.id}/events`);
      source.onmessage = message => {
        if (!current()) return;
        let event: RunEvent;
        try { event = JSON.parse(message.data) as RunEvent; } catch { return; }
        if (event.event === 'message.delta') setStream(s => s + (event.delta || event.text || event.content || ''));
        if (event.event === 'tool.started') setActivity(`Using ${event.tool_name || event.tool || event.name || 'a tool'}`);
        if (event.event === 'tool.completed') setActivity('Thinking');
        if (event.event === 'approval.request') setApproval(event);
        if (['run.completed', 'run.failed', 'run.cancelled', 'run.interrupted'].includes(event.event)) { source?.close(); void settle(); }
      };
      source.onerror = () => { source?.close(); if (current()) { setActivity('Checking task status'); void settle(); } };
    }
    return () => { disposed = true; source?.close(); clearTimeout(timer); };
  }, [run?.id, loadMessages, refresh]);
  function clearView(id: string | null) {
    revision.current++; viewId.current = id; setMessages([]); setRun(null); setStream(''); setApproval(null); setError(''); setActivity(''); setPending(id ? pendingSends.current.get(id) || null : null);
  }
  function newConversation(id = gatewayId) { clearView(null); setGatewayId(id); setConversation(null); }
  async function openConversation(item: Conversation) {
    clearView(item.id); setGatewayId(item.gatewayId); setConversation(item);
    const version = revision.current;
    try {
      const data = await loadMessages(item.id, version);
      if (data.conversation.activeRunId && revision.current === version) {
        const result = await api<{ run: Run }>(`/runs/${data.conversation.activeRunId}`);
        if (revision.current !== version) return;
        subscribed.current.add(result.run.id);
        setApproval(result.run.approval || null); setStream(active(result.run) ? result.run.output || '' : ''); setRun(result.run);
        if (!active(result.run)) await loadMessages(item.id, version);
      }
    } catch (e) { if (revision.current === version) setError((e as Error).message); }
  }
  async function admit(task: PendingSend, version: number) {
    pendingSends.current.set(task.conversationId, task);
    let admitted = false;
    try {
      const result = await api<{ run: Run }>(`/conversations/${task.conversationId}/runs`, { input: task.input, requestId: task.requestId });
      pendingSends.current.delete(task.conversationId); admitted = true;
      void refresh().catch(() => {});
      if (revision.current !== version) return false;
      setPending(null); setStream(active(result.run) ? result.run.output || '' : ''); setApproval(result.run.approval || null);
      if (result.run.replayed) subscribed.current.add(result.run.id);
      setActivity(active(result.run) ? 'Thinking' : ''); setRun(result.run);
      await loadMessages(task.conversationId, version);
      return revision.current === version;
    } catch (e) {
      if (admitted) { if (revision.current === version) setError('Task accepted. Could not refresh the conversation; reopen it from history.'); return revision.current === version; }
      const uncertain = !(e instanceof ApiError) || e.status >= 500 || e.status === 408;
      if (!uncertain) pendingSends.current.delete(task.conversationId); admitted = true;
      void refresh().catch(() => {});
      if (revision.current === version) { setPending(uncertain ? task : null); setError((e as Error).message); }
      return false;
    }
  }
  async function send(input: string) {
    if (!input.trim() || submitting.current || pending) return false;
    const version = revision.current;
    submitting.current = true; setError(''); setSending(true);
    try {
      if (active(run)) {
        await api(`/runs/${run!.id}/steer`, { input });
        if (revision.current !== version) return false;
        setActivity('Direction sent'); return true;
      }
      let current = conversation;
      if (!current) {
        const data = await api<{ conversation: Conversation }>('/conversations', { gatewayId, title: input.slice(0, 80) });
        void refresh().catch(() => {});
        if (revision.current !== version) return false;
        current = data.conversation; viewId.current = current.id; setConversation(current);
      }
      return await admit({ conversationId: current.id, input, requestId: crypto.randomUUID() }, version);
    } catch (e) { if (revision.current === version) setError((e as Error).message); return false; }
    finally { submitting.current = false; setSending(false); }
  }
  async function retry() {
    if (!pending || submitting.current) return false;
    submitting.current = true; setSending(true); setError('');
    try { return await admit(pending, revision.current); }
    finally { submitting.current = false; setSending(false); }
  }
  async function stop() {
    if (!run) return;
    const version = revision.current;
    try { await api(`/runs/${run.id}/stop`, {}); if (revision.current === version) { setRun({ ...run, status: 'stopping' }); setActivity('Stopping'); } }
    catch (e) { if (revision.current === version) setError((e as Error).message); }
  }
  async function resolveApproval(choice: 'once' | 'deny') {
    if (!run || !approval?.request_id) return;
    const version = revision.current;
    try { await api(`/runs/${run.id}/approval`, { requestId: approval.request_id, choice }); if (revision.current === version) setApproval(null); }
    catch (e) { if (revision.current === version) setError((e as Error).message); }
  }
  async function prepareVoiceConversation() {
    if (submitting.current || pending || active(run)) throw new Error('Let the current task finish before starting a voice call.');
    if (conversation) return conversation;
    if (!gatewayId) throw new Error('Choose a Hermes gateway before starting a call.');
    const version = revision.current;
    const data = await api<{ conversation: Conversation }>('/conversations', { gatewayId, title: 'A voice conversation' });
    if (revision.current !== version) throw new Error('The selected conversation changed. Start the call again from your chosen agent.');
    viewId.current = data.conversation.id; setConversation(data.conversation);
    void refresh().catch(() => {});
    return data.conversation;
  }
  async function recoverVoiceConversation(id: string) {
    try {
      const item = conversation?.id === id ? conversation : conversations.find(item => item.id === id) || (await api<{ conversation: Conversation }>(`/conversations/${id}`)).conversation;
      await openConversation(item);
      await refresh();
    } catch (e) { setError((e as Error).message); }
  }
  return { gateways, gatewayId, gateway: gateways.find(g => g.id === gatewayId), conversations, conversation, messages, stream, run, activity, approval, error, setError, loading, sending, pending, retry, busy: active(run), refresh, newConversation, openConversation, send, stop, resolveApproval, prepareVoiceConversation, recoverVoiceConversation };
}

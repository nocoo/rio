import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  History,
  LoaderCircle,
  MessageCircle,
  Plus,
  ShieldCheck,
  Square,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { useRio } from "./useRio";

export function TextChat({
  open,
  onOpenChange,
  vm,
  voiceOpen,
  debug,
  configure,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vm: ReturnType<typeof useRio>;
  voiceOpen: boolean;
  debug: boolean;
  configure: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState(false);
  const [query, setQuery] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll into view whenever messages, stream, or approval changes
  useEffect(() => {
    if (open) bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, vm.messages, vm.stream, vm.approval]);
  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    if (voiceOpen) return;
    if (!vm.gateway) {
      configure();
      return;
    }
    const input = draft;
    if (await vm.send(input)) {
      setDraft((current) => (current === input ? "" : current));
      if (textarea.current) textarea.current.style.height = "auto";
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="text-shell">
          <header className="text-top">
            <div className="text-identity">
              <span className="agent-monogram">{vm.gateway?.name.charAt(0) || "R"}</span>
              <div>
                <Dialog.Title>{vm.gateway?.name || "Your conversations"}</Dialog.Title>
                <Dialog.Description>Room for a few words.</Dialog.Description>
              </div>
            </div>
            <div className="panel-actions">
              <button
                type="button"
                className="icon-button"
                aria-label={history ? "Back to chat" : "Conversation history"}
                disabled={voiceOpen}
                onClick={() => setHistory(!history)}
              >
                {history ? <ArrowLeft size={20} /> : <History size={20} />}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="New conversation"
                disabled={voiceOpen || vm.sending}
                onClick={() => {
                  vm.newConversation();
                  setHistory(false);
                  setDraft("");
                }}
              >
                <Plus size={21} />
              </button>
              <Dialog.Close className="icon-button" aria-label="Close text conversation">
                <X size={22} />
              </Dialog.Close>
            </div>
          </header>
          {history ? (
            <section className="history-content">
              <h2>Pick up a thread.</h2>
              <label className="sr-only" htmlFor="history-search">
                Search conversations
              </label>
              <input
                className="history-search"
                id="history-search"
                placeholder="Find a conversation…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="history-list">
                {vm.conversations
                  .filter((c) => c.title.toLowerCase().includes(query.toLowerCase()))
                  .map((c) => (
                    <button
                      type="button"
                      className="history-item"
                      key={c.id}
                      onClick={() => {
                        void vm.openConversation(c);
                        setHistory(false);
                        setDraft("");
                      }}
                    >
                      <MessageCircle size={18} />
                      <div>
                        <strong>{c.title}</strong>
                        <span>
                          {vm.gateways.find((g) => g.id === c.gatewayId)?.name || "Your agent"} ·{" "}
                          {new Date(c.updatedAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </div>
                      <ArrowRight size={17} />
                    </button>
                  ))}
              </div>
              {!vm.conversations.length && (
                <p className="history-empty">Your conversations will find a home here.</p>
              )}
              {!!vm.conversations.length &&
                !vm.conversations.some((c) =>
                  c.title.toLowerCase().includes(query.toLowerCase()),
                ) && <p className="history-empty">No conversations match that search.</p>}
            </section>
          ) : (
            <>
              <section className="conversation" aria-label="Conversation">
                {!vm.messages.length && !vm.stream && (
                  <div className="text-welcome">
                    <span className="eyebrow">A QUIETER CORNER</span>
                    <h2>
                      Put it
                      <br />
                      <em>into words.</em>
                    </h2>
                    <p>{vm.gateway?.name || "Your agent"} is just a message away.</p>
                  </div>
                )}
                {vm.messages.map((m) => (
                  <article key={m.id} className={`message ${m.role}`}>
                    {m.role === "assistant" && (
                      <div className="message-label">{vm.gateway?.name}</div>
                    )}
                    <div className="message-content">
                      <Markdown remarkPlugins={[remarkGfm]}>{m.content}</Markdown>
                    </div>
                  </article>
                ))}
                {vm.stream && (
                  <article className="message assistant streaming">
                    <div className="message-label">{vm.gateway?.name}</div>
                    <div className="message-content">
                      <Markdown remarkPlugins={[remarkGfm]}>{vm.stream}</Markdown>
                    </div>
                  </article>
                )}
                {vm.busy && (
                  <div className="run-activity" role="status">
                    <span className="thinking-dot" />
                    {vm.approval
                      ? "Your permission is needed"
                      : debug
                        ? vm.activity || "Thinking"
                        : "Thinking"}
                    <button
                      type="button"
                      disabled={vm.run?.status === "stopping"}
                      onClick={() => void vm.stop()}
                    >
                      <Square size={11} fill="currentColor" />
                      {vm.run?.status === "stopping" ? "Stopping" : "Stop task"}
                    </button>
                  </div>
                )}
                {vm.approval && (
                  <div className="approval-card">
                    <ShieldCheck size={21} />
                    <div>
                      <h3>A moment for your permission.</h3>
                      <p>{vm.approval.description || "Review this action before it continues."}</p>
                      {vm.approval.command && <pre>{vm.approval.command}</pre>}
                      <div className="approval-actions">
                        <button
                          type="button"
                          className="subtle-button"
                          disabled={!!vm.approvalPending}
                          aria-busy={vm.approvalPending === "deny"}
                          onClick={() => void vm.resolveApproval("deny")}
                        >
                          {vm.approvalPending === "deny" && (
                            <LoaderCircle size={15} className="spin" aria-hidden="true" />
                          )}
                          Deny
                        </button>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={!!vm.approvalPending}
                          aria-busy={vm.approvalPending === "once"}
                          onClick={() => void vm.resolveApproval("once")}
                        >
                          Allow once{" "}
                          {vm.approvalPending === "once" ? (
                            <LoaderCircle size={15} className="spin" aria-hidden="true" />
                          ) : (
                            <Check size={15} />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {vm.run &&
                  !vm.busy &&
                  ["cancelled", "interrupted", "failed"].includes(vm.run.status) && (
                    <p className="terminal-status">
                      {vm.run.status === "cancelled"
                        ? "Task stopped. Pick up here whenever you like."
                        : vm.run.status === "interrupted"
                          ? "This task was interrupted. Send a message to continue."
                          : "This task could not finish. Review it before trying again."}
                    </p>
                  )}
                <div ref={bottom} />
              </section>
              <div className="composer-wrap">
                {vm.error && (
                  <div className="error-banner" role="alert">
                    <span>{vm.error}</span>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Dismiss error"
                      onClick={() => vm.setError("")}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}
                {voiceOpen && (
                  <p className="composer-notice">
                    Your voice conversation is open. Text will be here when it ends.
                  </p>
                )}
                {vm.pending && (
                  <div className="pending-send" role="status">
                    <div>
                      <strong>Let’s check that your message arrived.</strong>
                      <p>The connection dropped before admission was confirmed.</p>
                      <blockquote>{vm.pending.input}</blockquote>
                    </div>
                    <button
                      type="button"
                      className="subtle-button"
                      disabled={vm.sending || voiceOpen}
                      onClick={() => {
                        const input = vm.pending!.input;
                        void vm.retry().then((ok) => {
                          if (ok) setDraft((current) => (current === input ? "" : current));
                        });
                      }}
                    >
                      {vm.sending ? (
                        <LoaderCircle size={15} className="spin" />
                      ) : (
                        <ArrowRight size={15} />
                      )}{" "}
                      Retry same task
                    </button>
                  </div>
                )}
                <form className="composer" onSubmit={(e) => void submit(e)}>
                  <label className="sr-only" htmlFor="message">
                    {vm.busy ? "Steer the current task" : "Message agent"}
                  </label>
                  <textarea
                    id="message"
                    ref={textarea}
                    rows={1}
                    value={draft}
                    disabled={voiceOpen}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      e.target.style.height = "auto";
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 150)}px`;
                    }}
                    placeholder={
                      vm.busy
                        ? "Add a little direction…"
                        : `Message ${vm.gateway?.name || "your agent"}…`
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing &&
                        matchMedia("(min-width: 701px)").matches
                      ) {
                        e.preventDefault();
                        void submit();
                      }
                    }}
                  />
                  <button
                    className="send-button"
                    aria-label={
                      vm.busy ? "Send direction" : vm.gateway ? "Send message" : "Connect an agent"
                    }
                    disabled={
                      voiceOpen ||
                      !!vm.pending ||
                      vm.sending ||
                      vm.loading ||
                      (!!vm.gateway && !draft.trim())
                    }
                    type="submit"
                  >
                    {vm.sending || vm.loading ? (
                      <LoaderCircle size={20} className="spin" />
                    ) : (
                      <ArrowRight size={21} />
                    )}
                  </button>
                </form>
                <p className="composer-hint">
                  {vm.busy
                    ? "A new message guides the current task."
                    : "A direct line to your own agent."}
                </p>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

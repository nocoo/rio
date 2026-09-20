import { useEffect, useRef, type CSSProperties } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, AudioLines, Check, LoaderCircle, Mic, MicOff, PhoneOff, Settings2, ShieldCheck, Square, Volume2, VolumeX, X } from 'lucide-react';
import type { Conversation, Gateway } from '../shared/types';
import { voiceIsOpen, voiceTurns } from '../shared/voice';
import { Wave } from './Settings';
import { useVoice } from './useVoice';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function endedReason(reason: string | null) {
  if (reason === 'duration_limit') return 'Ten minutes, well spent. Start another call whenever you like.';
  if (reason === 'idle_limit') return 'A little quiet. Your call ended automatically.';
  if (['client_disconnected', 'connection_lost', 'coordinator_restarted'].includes(reason || '')) return 'The connection ended. Your Hermes conversation is still here.';
  return 'A little more clarity. Right where you left it.';
}

export function VoicePanel({ open, onOpenChange, gateway, prepare, onEnded, configure }: {
  open: boolean; onOpenChange: (open: boolean) => void; gateway?: Gateway;
  prepare: () => Promise<Conversation>; onEnded: (id: string) => void; configure: () => void;
}) {
  const vm = useVoice(open, prepare, onEnded);
  const bottom = useRef<HTMLDivElement>(null);
  const active = vm.phase === 'connected';
  const connecting = vm.phase === 'starting';
  const closing = vm.phase === 'closing';
  const ended = vm.phase === 'ended';
  const recovered = !vm.owned && !!vm.session && voiceIsOpen(vm.session.status);
  const task = vm.session?.run;
  const taskBusy = !!task && ['queued', 'running', 'waiting_for_approval', 'stopping'].includes(task.status);
  const turns = voiceTurns(vm.fragments).slice(-12);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [vm.fragments, task?.approval]);
  function dismiss() {
    if (active || connecting || recovered || closing) { if (!closing) void vm.end(); }
    else onOpenChange(false);
  }
  const speaker = vm.levels.output > .045 && !vm.quiet;
  return <Dialog.Root open={open} onOpenChange={value => { if (!value) dismiss(); }}><Dialog.Portal><Dialog.Overlay className="modal-overlay voice-overlay" /><Dialog.Content className={`voice-shell ${active ? 'is-live' : ''} ${ended ? 'has-ended' : ''}`} aria-describedby="voice-description">
    <header className="voice-top"><div className="wordmark">rio <Wave /></div><span className="voice-agent"><img src="/hermes.png" alt="" /><span>{gateway?.name || 'Hermes'}<small>{gateway?.profile || 'Your agent'}</small></span></span><button className="icon-button" aria-label={active || connecting || recovered ? 'End voice conversation' : 'Close voice'} onClick={dismiss} disabled={closing}><X /></button></header>
    <div className="voice-stage">
      <div className="voice-meta"><span className="eyebrow">{active ? 'IN THE MOMENT' : ended ? 'UNTIL NEXT TIME' : 'A NATURAL CONNECTION'}</span>{active && <span className="call-duration"><span className="status-dot connected" />{clock(vm.elapsed)}<span>/ 10:00</span></span>}</div>
      <div className="voice-art" style={{ '--voice-input': vm.muted ? 0 : vm.levels.input, '--voice-output': vm.quiet ? 0 : vm.levels.output } as CSSProperties} aria-hidden="true"><div className="voice-halo" /><img src="/rio-glass.png" alt="" /><div className="voice-ripple ripple-one" /><div className="voice-ripple ripple-two" /></div>
      <div className="voice-heading"><Dialog.Title>{ended ? <>Still <em>connected.</em></> : active ? <>Right <em>here.</em></> : recovered ? <>A call is <em>open.</em></> : connecting || closing ? <>A little <em>moment.</em></> : <>Your thoughts, <em>out loud.</em></>}</Dialog.Title><Dialog.Description id="voice-description">{closing ? 'Ending your call and confirming voice usage.' : connecting ? 'Making room for your voice…' : recovered ? 'This call belongs to another window. You can end it here.' : ended ? endedReason(vm.session?.reason || null) : active ? 'Speak freely. You can interrupt whenever you like.' : `A natural conversation. The same ${gateway?.name || 'Hermes'} you know.`}</Dialog.Description></div>
      {(active || closing) && vm.owned && <div className="voice-presence"><span className={vm.muted ? '' : 'present'}>{vm.muted ? <MicOff size={14} /> : <Mic size={14} />}{vm.muted ? 'Mic off' : 'Listening'}</span><span className={speaker ? 'present' : ''}><AudioLines size={14} />{vm.quiet ? 'Sound off' : speaker ? 'Speaking' : 'Here with you'}</span></div>}
      {!!turns.length && <div className="voice-captions" role="log" aria-label="Voice transcript" aria-live="off">{turns.map((turn, index) => <div className={`voice-caption ${turn.role}`} key={`${turn.role}:${turn.startMs}:${index}`}><span>{turn.role === 'user' ? 'YOU' : 'RIO'}</span><p>{turn.text}</p></div>)}<div ref={bottom} /></div>}
      {task && <div className={`voice-task ${taskBusy ? 'working' : ''}`} role="status"><span className="voice-task-icon">{taskBusy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}</span><div><strong>{gateway?.name || 'Hermes'}</strong><span>{task.status === 'waiting_for_approval' ? 'Your permission is needed' : vm.session?.activity || (taskBusy ? 'Working on your request' : 'Task finished')}</span></div>{taskBusy && <button className="text-button" disabled={closing || vm.controlPending || task.status === 'stopping'} onClick={() => void vm.control('stop')}><Square size={11} fill="currentColor" />{task.status === 'stopping' ? 'Stopping' : 'Stop task'}</button>}</div>}
      {task?.approval && task.status === 'waiting_for_approval' && <div className="voice-approval"><ShieldCheck size={18} /><div><strong>Your permission, for this action.</strong><p>{task.approval.description || 'Review the action before Hermes continues.'}</p>{task.approval.command && <pre>{task.approval.command}</pre>}<div className="approval-actions"><button className="subtle-button" disabled={closing || vm.controlPending} onClick={() => void vm.control('approval', 'deny')}>Deny</button><button className="primary-button" disabled={closing || vm.controlPending} onClick={() => void vm.control('approval', 'once')}>Allow once <Check size={15} /></button></div></div></div>}
      {vm.playbackBlocked && <button className="playback-prompt" onClick={() => void vm.enablePlayback()}><Volume2 size={18} /> Tap to enable sound <ArrowRight size={16} /></button>}
      {(vm.error || vm.session?.error) && <p className="error-banner voice-error" role="alert">{vm.error || vm.session?.error}</p>}
    </div>
    <footer className="voice-bottom">
      {active ? <><div className="call-controls"><button className={`call-toggle ${vm.muted ? 'toggled' : ''}`} onClick={vm.toggleMic} aria-label={vm.muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={vm.muted}>{vm.muted ? <MicOff /> : <Mic />}</button><button className="end-call" onClick={() => void vm.end()}><PhoneOff size={20} /> End call</button><button className={`call-toggle ${vm.quiet ? 'toggled' : ''}`} onClick={vm.toggleSpeaker} aria-label={vm.quiet ? 'Unmute speaker' : 'Mute speaker'} aria-pressed={vm.quiet}>{vm.quiet ? <VolumeX /> : <Volume2 />}</button></div><p className="voice-footnote">{taskBusy ? 'Ending the call keeps your Hermes task running.' : 'Just you, your voice, and a familiar mind.'}</p></> : connecting || closing || vm.phase === 'loading' ? <><div className="call-wait" role="status"><LoaderCircle className="spin" size={20} />{closing ? 'Closing the connection' : connecting ? 'Connecting your voice' : 'Getting your space ready'}</div>{connecting && <button className="text-button" onClick={() => void vm.end()}>Cancel</button>}</> : recovered ? <button className="end-call" onClick={() => void vm.end()}><PhoneOff size={20} /> End open call</button> : ended ? <><div className="voice-ended-actions"><button className="subtle-button" onClick={() => onOpenChange(false)}>Back to conversation <ArrowRight size={17} /></button>{vm.settings && gateway && <button className="primary-button" onClick={() => void vm.start()}><Mic size={18} /> Talk again</button>}</div>{vm.session && <p className="voice-footnote">{vm.session.usageFinal && vm.session.usageSeconds !== null ? `${clock(vm.session.usageSeconds)} · Voice usage confirmed` : 'Final voice usage unconfirmed'}{taskBusy ? ' · Hermes is still working' : ''}</p>}</> : vm.settings ? <><button className="start-call" onClick={() => void vm.start()} disabled={!gateway}><Mic size={21} /> Start voice conversation <ArrowRight size={18} /></button><p className="voice-footnote">Up to 10 minutes · Ends after 2 minutes of silence</p></> : <><button className="start-call" onClick={configure}><Settings2 size={20} /> Set up your voice <ArrowRight size={18} /></button><p className="voice-footnote">Connect Azure Foundry. Your agent will do the rest.</p></>}
      <div className="voice-signoff"><span>PRIVATE BY DESIGN</span><Wave /><span>MADE FOR THE MOMENT</span></div>
    </footer>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}

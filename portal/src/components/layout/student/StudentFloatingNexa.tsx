'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  Bot,
  X,
  Send,
  Square,
  RotateCcw,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  ArrowRight,
  ExternalLink,
  Move,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedActions?: Array<{ label: string; route: string }>;
  error?: boolean;
}

function getContextualPrompts(pathname: string, subjectParam?: string | null): string[] {
  if (subjectParam) {
    return [
      `How is my attendance in ${subjectParam}?`,
      `How many classes do I need for 75% in ${subjectParam}?`,
      `Can I miss any upcoming ${subjectParam} lectures?`,
    ];
  }
  if (pathname.startsWith('/student/timetable')) {
    return ['What is my next class today?', 'Any cancelled or rescheduled lectures today?', 'How is my attendance for today’s subjects?'];
  }
  if (pathname.startsWith('/student/leave')) {
    return ['What is the status of my leave application?', 'Draft a medical leave request for tomorrow', 'Does approved leave count as present?'];
  }
  if (pathname.startsWith('/student/calculator') || pathname.startsWith('/student/analytics')) {
    return ['How many classes do I need to reach 75%?', 'What happens if I attend the next 5 classes?', 'Which subject has my lowest attendance?'];
  }
  if (pathname.startsWith('/student/subjects')) {
    return ['Which subject has my lowest attendance?', 'Am I eligible across all registered subjects?', 'Create an attendance recovery plan'];
  }
  return [
    'What is my current overall attendance?',
    'What is my next class today?',
    'How many classes do I need to reach 75%?',
  ];
}

export function StudentFloatingNexa() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const subjectCtx = searchParams?.get('subject');

  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pos, setPos] = useState<{ right: number; bottom: number }>({ right: 20, bottom: 76 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origR: number; origB: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    origR: 20,
    origB: 76,
    moved: false,
  });
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('sf_nexa_fab_pos');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.right === 'number' && typeof parsed?.bottom === 'number') {
          setPos({
            right: Math.max(12, Math.min(window.innerWidth - 76, parsed.right)),
            bottom: Math.max(68, Math.min(window.innerHeight - 76, parsed.bottom)),
          });
        }
      }
    } catch { }
  }, []);

  useEffect(() => {
    const onOpenContextual = (e: Event) => {
      const detail = (e as CustomEvent<{ prompt?: string }>).detail;
      setOpen(true);
      if (detail?.prompt) {
        setInput(detail.prompt);
      }
    };
    window.addEventListener('sf:open-nexa', onOpenContextual);
    return () => window.removeEventListener('sf:open-nexa', onOpenContextual);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  // Hide on dedicated full Nexa workspace
  if (pathname === '/student/ai-chat') return null;

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStatusNote('');
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    const userMsg: ChatMsg = { id: `u_${Date.now()}`, role: 'user', content: trimmed };
    const assistantId = `a_${Date.now()}`;
    const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '' }]);
    setInput('');
    setStreaming(true);
    setStatusNote('Checking authorised academic data…');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let accumulated = '';
      const payload = await api.ai.streamChat(trimmed, 'en', {
        conversationId,
        history: historyPayload,
        currentRoute: subjectCtx ? `${pathname}?subject=${subjectCtx}` : pathname,
        signal: controller.signal,
        onStatus: (st) => {
          if (st?.stage === 'retrieving_context') setStatusNote('Querying backend tools…');
        },
        onDelta: (delta) => {
          accumulated += delta;
          setStatusNote('');
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)));
        },
        onDone: (done) => {
          if (done?.conversationId) setConversationId(done.conversationId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    id: done?.message?.id || assistantId,
                    content: done?.reply || accumulated || 'Response completed.',
                    suggestedActions: Array.isArray(done?.suggestedActions) ? done.suggestedActions : [],
                  }
                : m
            )
          );
        },
      });
      if (payload?.conversationId) setConversationId(payload.conversationId);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId && !m.content ? { ...m, content: 'Generation stopped.' } : m))
        );
      } else {
        const msg = err instanceof ApiError ? err.message : 'Unable to reach Nexa AI right now. Check connection and retry.';
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: msg, error: true } : m))
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStatusNote('');
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch { }
  };

  const retryLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) sendMessage(lastUser.content);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origR: pos.right,
      origB: pos.bottom,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
    const nextR = Math.max(12, Math.min(window.innerWidth - 68, dragRef.current.origR - dx));
    const nextB = Math.max(68, Math.min(window.innerHeight - 68, dragRef.current.origB - dy));
    setPos({ right: nextR, bottom: nextB });
  };

  const onPointerUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    try {
      localStorage.setItem('sf_nexa_fab_pos', JSON.stringify(pos));
    } catch { }
    if (!dragRef.current.moved) {
      setOpen((o) => !o);
    }
  };

  const prompts = getContextualPrompts(pathname, subjectCtx);

  return (
    <>
      {!open && (
        <button
          type="button"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(true);
            }
          }}
          style={{ right: `${pos.right}px`, bottom: `${pos.bottom}px` }}
          className="fixed z-40 flex h-11 items-center gap-2 rounded-[8px] border border-accent/40 bg-[#12121a]/95 px-3.5 text-xs font-semibold text-hi shadow-2xl shadow-accent/25 backdrop-blur-xl transition-shadow hover:border-accent hover:shadow-accent/40 touch-none"
          aria-label="Open Nexa AI Assistant (drag to reposition)"
          title="Ask Nexa AI (drag to reposition)"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-gradient-to-tr from-accent to-accent2 text-[#050507]">
            <Bot className="h-4 w-4" />
          </span>
          <span className="hidden sm:inline">Ask Nexa</span>
          <Move className="h-3 w-3 text-faint hidden sm:inline" />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Nexa AI Copilot"
          className={`fixed z-50 flex flex-col overflow-hidden border border-white/[0.12] bg-[#0b0b10]/98 shadow-2xl shadow-black/90 backdrop-blur-xl transition-all duration-200 ${
            expanded
              ? 'inset-3 sm:inset-6 rounded-[8px]'
              : 'inset-x-2 bottom-16 h-[70dvh] rounded-[8px] sm:inset-auto sm:right-5 sm:bottom-5 sm:h-[540px] sm:w-[400px]'
          }`}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-white/[0.03] px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-gradient-to-tr from-accent to-accent2 text-[#050507]">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs font-bold text-hi truncate">Nexa Academic Copilot</p>
                <p className="font-mono text-[10px] text-emerald-400 truncate">
                  {subjectCtx ? `Context: ${subjectCtx}` : 'Authorised Live Context'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Link
                href="/student/ai-chat"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-faint hover:bg-white/[0.06] hover:text-hi"
                title="Open full Nexa workspace"
                aria-label="Open full Nexa workspace"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="hidden sm:inline-flex rounded-lg p-1.5 text-faint hover:bg-white/[0.06] hover:text-hi"
                title={expanded ? 'Restore size' : 'Expand'}
                aria-label={expanded ? 'Restore size' : 'Expand'}
              >
                {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-faint hover:bg-white/[0.06] hover:text-hi"
                aria-label="Close Nexa Copilot"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
            {messages.length === 0 ? (
              <div className="space-y-3 py-4">
                <p className="text-xs leading-relaxed text-mid">
                  Hi {(user?.name || 'there').split(' ')[0]} — ask me about your real attendance, recovery targets, timetable, or leave status.
                </p>
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Suggested for this page</p>
                  {prompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => sendMessage(p)}
                      className="flex w-full items-center justify-between gap-2 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-left text-xs text-hi hover:border-accent/40 hover:bg-accent/10 transition-colors"
                    >
                      <span className="truncate">{p}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-accent" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-[8px] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                      m.role === 'user'
                        ? 'bg-gradient-to-r from-accent to-accent2 text-[#050507] font-medium'
                        : m.error
                          ? 'border border-red-500/30 bg-red-500/10 text-red-200'
                          : 'border border-white/[0.08] bg-white/[0.03] text-hi'
                    }`}
                  >
                    {m.content || (streaming ? '…' : '')}
                  </div>
                  {m.role === 'assistant' && m.content && (
                    <div className="mt-1 flex items-center gap-2 px-1">
                      <button
                        type="button"
                        onClick={() => handleCopy(m.id, m.content)}
                        className="inline-flex items-center gap-1 text-[10px] font-mono text-faint hover:text-hi"
                      >
                        {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        {copiedId === m.id ? 'Copied' : 'Copy'}
                      </button>
                      {m.error && (
                        <button
                          type="button"
                          onClick={retryLast}
                          className="inline-flex items-center gap-1 text-[10px] font-mono text-accent hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry
                        </button>
                      )}
                      {m.suggestedActions?.map((act, i) => (
                        <Link
                          key={i}
                          href={act.route}
                          onClick={() => setOpen(false)}
                          className="text-[10px] font-mono text-accent hover:underline"
                        >
                          {act.label} →
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
            {statusNote && <p className="font-mono text-[10px] text-accent animate-pulse">{statusNote}</p>}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-white/[0.08] bg-black/40 p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Nexa about your attendance…"
              className="flex-1 rounded-[6px] border border-white/[0.08] bg-surface px-3 py-2 text-xs text-hi placeholder:text-faint focus:border-accent focus:outline-none"
            />
            {streaming ? (
              <button
                type="button"
                onClick={stopGeneration}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25"
                aria-label="Stop generation"
                title="Stop generating"
              >
                <Square className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-accent text-[#050507] disabled:opacity-40"
                aria-label="Send message"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}

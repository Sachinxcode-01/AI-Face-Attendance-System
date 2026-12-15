'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { MotionPage } from '@/lib/motion';
import {
  Bot,
  Send,
  Sparkles,
  UserRound,
  Trash2,
  ThumbsUp,
  ThumbsDown,
  PlusCircle,
  ArrowRight,
  Square,
  RotateCcw,
  Copy,
  Check,
  Edit3,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { studentKeys } from '@/core/query/queryKeys';
import { useAuth } from '@/contexts/AuthContext';
import {
  useNexaConversationsQuery,
  useDeleteNexaConversationMutation,
  useNexaFeedbackMutation,
} from '../nexa.queries';

interface Msg {
  id: string;
  sender: 'nexa' | 'user';
  text: string;
  suggestedActions?: Array<{ type?: string; label: string; route: string }>;
  feedback?: 'helpful' | 'not_helpful' | null;
  error?: boolean;
}

const QUICK_PROMPTS = [
  'What is my current attendance?',
  'How many classes do I need to reach 75%?',
  'Which subject has my lowest attendance?',
  'What is my next class today?',
  'What is the status of my leave application?',
  'Create an attendance recovery plan',
];

function renderInlineFormatting(line: string, keyPrefix: string) {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={`${keyPrefix}_b_${idx}`} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={`${keyPrefix}_c_${idx}`} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-accent">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={`${keyPrefix}_t_${idx}`}>{part}</React.Fragment>;
  });
}

function SafeMarkdownText({ text }: { text: string }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('- ') || trimmed.startsWith('â€¢ ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>{renderInlineFormatting(trimmed.slice(2), `l_${i}`)}</span>
            </div>
          );
        }
        return <p key={i} className={trimmed === '' ? 'h-1.5' : ''}>{renderInlineFormatting(line, `p_${i}`)}</p>;
      })}
    </div>
  );
}

export function StudentNexaChatView() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const firstName = (user?.name || 'there').split(' ')[0];

  const buildWelcome = useCallback(
    (): Msg => ({
      id: 'welcome',
      sender: 'nexa',
      text: `Hello ${firstName}! I'm Nexa, your SmartFace academic advisor. I retrieve your verified attendance records, deterministic target calculations, timetable, and leave status directly from the backend.`,
    }),
    [firstName]
  );

  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<Msg[]>([buildWelcome()]);
  const [language, setLanguage] = useState<'en' | 'hi' | 'kn'>('en');
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const { data: conversations = [] } = useNexaConversationsQuery(user?.email);
  const deleteConvMut = useDeleteNexaConversationMutation(user?.email);
  const feedbackMut = useNexaFeedbackMutation();

  useEffect(() => {
    if (!conversationId && conversations.length > 0 && Array.isArray(conversations[0].messages) && conversations[0].messages.length > 0) {
      setConversationId(conversations[0].id);
      setMessages(
        conversations[0].messages.map((m: any) => ({
          id: m.id,
          sender: m.role === 'user' ? 'user' : 'nexa',
          text: m.content,
          suggestedActions: m.suggestedActions || [],
          feedback: m.feedback || null,
        }))
      );
    }
  }, [conversations, conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStatusNote('');
  };

  const startNewChat = () => {
    stopGeneration();
    setConversationId(undefined);
    setMessages([buildWelcome()]);
  };

  const selectConversation = (conv: any) => {
    stopGeneration();
    setConversationId(conv.id);
    setMessages(
      (conv.messages || []).map((m: any) => ({
        id: m.id,
        sender: m.role === 'user' ? 'user' : 'nexa',
        text: m.content,
        suggestedActions: m.suggestedActions || [],
        feedback: m.feedback || null,
      }))
    );
  };

  const handleRenameSubmit = async (id: string) => {
    if (!renameTitle.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      await api.ai.updateConversation(id, { title: renameTitle.trim().slice(0, 80) });
      if (user?.email) {
        await qc.invalidateQueries({ queryKey: studentKeys.nexaConversations(user.email) });
      }
    } catch { }
    setRenamingId(null);
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConvMut.mutateAsync(id);
      if (conversationId === id) {
        startNewChat();
      }
    } catch { }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch { }
  };

  const sendFeedback = async (msgId: string, rating: 'helpful' | 'not_helpful') => {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, feedback: rating } : m)));
    try {
      await feedbackMut.mutateAsync({ responseId: msgId, rating, currentRoute: '/student/ai-chat' });
    } catch { }
  };

  const send = async (txt: string) => {
    const trimmed = txt.trim();
    if (!trimmed || streaming) return;

    const userMsg: Msg = { id: `u_${Date.now()}`, sender: 'user', text: trimmed };
    const assistantId = `a_${Date.now()}`;
    const nextHistory = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-6)
      .map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.text }));

    setMessages((m) => [...m, userMsg, { id: assistantId, sender: 'nexa', text: '' }]);
    setInput('');
    setStreaming(true);
    setStatusNote('Checking authorised academic toolsâ€¦');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let accumulated = '';
      const payload = await api.ai.streamChat(trimmed, language, {
        conversationId,
        history: nextHistory,
        currentRoute: '/student/ai-chat',
        signal: controller.signal,
        onStatus: (st) => {
          if (st?.stage === 'retrieving_context') setStatusNote('Retrieving verified student metricsâ€¦');
        },
        onDelta: (delta) => {
          accumulated += delta;
          setStatusNote('');
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, text: accumulated } : m)));
        },
        onDone: (done) => {
          if (done?.conversationId) setConversationId(done.conversationId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    id: done?.message?.id || assistantId,
                    text: done?.reply || accumulated || 'Response completed.',
                    suggestedActions: Array.isArray(done?.suggestedActions) ? done.suggestedActions : [],
                  }
                : m
            )
          );
        },
      });
      if (payload?.conversationId) setConversationId(payload.conversationId);
      if (user?.email) {
        await qc.invalidateQueries({ queryKey: studentKeys.nexaConversations(user.email) });
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId && !m.text ? { ...m, text: 'Generation stopped by student.' } : m))
        );
      } else {
        const msg = err instanceof ApiError
          ? err.message
          : 'The AI assistant service could not be reached. Please verify connection and retry.';
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, text: msg, error: true } : m))
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStatusNote('');
    }
  };

  const retryLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.sender === 'user');
    if (lastUser) send(lastUser.text);
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Copilot"
          title="Nexa AI Advisor"
          subtitle="Authorised academic assistant powered by deterministic attendance analytics and institutional policy."
          actions={
            <div className="flex items-center gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'en' | 'hi' | 'kn')}
                className="rounded-[6px] border border-white/10 bg-surface px-3 py-1.5 text-xs text-hi focus:border-accent focus:outline-none"
                aria-label="Assistant language"
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="kn">Kannada</option>
              </select>
              <button type="button" onClick={startNewChat} className="btn-pill-glass min-h-0 h-8 px-3 text-xs flex items-center gap-1.5">
                <PlusCircle className="h-3.5 w-3.5 text-accent" /> New Chat
              </button>
            </div>
          }
        />

        {conversations.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {conversations.slice(0, 6).map((c: any) => (
              <div
                key={c.id}
                className={`inline-flex items-center gap-1.5 rounded-[6px] border px-3 py-1 text-[11px] ${
                  conversationId === c.id ? 'border-accent bg-accent/15 text-white' : 'border-white/10 bg-white/[0.03] text-mid'
                }`}
              >
                {renamingId === c.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleRenameSubmit(c.id);
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      value={renameTitle}
                      onChange={(e) => setRenameTitle(e.target.value)}
                      onBlur={() => handleRenameSubmit(c.id)}
                      className="w-28 bg-transparent text-xs text-hi focus:outline-none border-b border-accent"
                    />
                  </form>
                ) : (
                  <button type="button" onClick={() => selectConversation(c)} className="truncate max-w-[160px]">
                    {c.title || 'Conversation'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(c.id);
                    setRenameTitle(c.title || '');
                  }}
                  className="text-faint hover:text-hi"
                  title="Rename conversation"
                  aria-label="Rename conversation"
                >
                  <Edit3 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteConversation(c.id)}
                  className="text-faint hover:text-red-400"
                  title="Delete conversation"
                  aria-label="Delete conversation"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <Card className="flex h-[calc(100dvh-13rem)] min-h-[460px] max-h-[720px] flex-col overflow-hidden p-0 sm:p-0">
          <div className="flex items-center gap-3 border-b border-white/[0.08] bg-surface/60 px-4 sm:px-5 py-3.5 sm:py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-accent text-[#050507] shadow-[0_1px_2px_rgba(0,0,0,0.2)]">
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-semibold text-hi">Nexa AI</p>
              <p className="flex items-center gap-1.5 font-mono text-[10px] sm:text-[10.5px] text-emerald-400 truncate">
                <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                <span className="truncate">{statusNote || 'Online Â· Streaming Academic Intelligence Active'}</span>
              </p>
            </div>
            <Sparkles className="ml-auto h-4 w-4 shrink-0 text-accent" />
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`flex max-w-[90%] sm:max-w-[85%] gap-2.5 ${m.sender === 'user' ? 'flex-row-reverse' : ''}`}>
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      m.sender === 'user' ? 'bg-white/10 text-mid' : 'bg-accent text-[#050507]'
                    }`}
                  >
                    {m.sender === 'user' ? <UserRound className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <div
                      className={`rounded-[8px] px-3.5 sm:px-4 py-2.5 text-xs leading-relaxed break-words ${
                        m.sender === 'user'
                          ? 'rounded-tr-xs bg-gradient-to-r from-accent to-accent2 text-[#050507] font-medium shadow-md shadow-accent/15'
                          : m.error
                            ? 'rounded-tl-xs border border-red-500/35 bg-red-500/10 text-red-200'
                            : 'rounded-tl-xs border border-white/[0.08] bg-surface text-hi'
                      }`}
                    >
                      {m.text ? <SafeMarkdownText text={m.text} /> : <span className="font-mono text-[11px] text-faint">Thinkingâ€¦</span>}
                    </div>
                    {m.sender === 'nexa' && m.id !== 'welcome' && m.text && (
                      <div className="flex flex-wrap items-center gap-2 pl-1">
                        {m.suggestedActions?.map((act, idx) => (
                          <Link
                            key={idx}
                            href={act.route}
                            className="chip-bytune h-6 px-2.5 text-[10px] text-accent flex items-center gap-1"
                          >
                            {act.label} <ArrowRight className="h-2.5 w-2.5" />
                          </Link>
                        ))}
                        <button
                          type="button"
                          onClick={() => handleCopy(m.id, m.text)}
                          className="p-1 rounded text-faint hover:text-hi hover:bg-white/5"
                          title="Copy response"
                          aria-label="Copy response"
                        >
                          {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        </button>
                        {m.error && (
                          <button
                            type="button"
                            onClick={retryLast}
                            className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300 hover:underline"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => sendFeedback(m.id, 'helpful')}
                          className={`p-1 rounded hover:bg-white/5 ${m.feedback === 'helpful' ? 'text-emerald-400' : 'text-faint'}`}
                          title="Helpful"
                          aria-label="Mark helpful"
                        >
                          <ThumbsUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => sendFeedback(m.id, 'not_helpful')}
                          className={`p-1 rounded hover:bg-white/5 ${m.feedback === 'not_helpful' ? 'text-red-400' : 'text-faint'}`}
                          title="Not helpful"
                          aria-label="Mark not helpful"
                        >
                          <ThumbsDown className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-white/[0.08] bg-[#050507]/60 p-3.5 sm:p-4">
            <div className="mb-3 flex sm:flex-wrap gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
              {QUICK_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => send(p)}
                  disabled={streaming}
                  className="chip-bytune min-h-0 h-7 px-3 text-[11px] whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {p}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="flex items-center gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Nexa about your attendance, target recovery, next lecture, or leave..."
                className="flex-1 min-w-0 rounded-[6px] border border-white/10 bg-surface px-4 py-2.5 text-base sm:text-xs text-hi placeholder:text-faint focus:border-accent focus:outline-none"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  aria-label="Stop generation"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] border border-red-500/40 bg-red-500/20 text-red-200 transition hover:bg-red-500/30"
                >
                  <Square className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  aria-label="Send message"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] bg-accent text-[#050507] shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition hover:bg-accent2 cursor-pointer"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>
        </Card>
      </MotionPage>
    </DashboardLayout>
  );
}

'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { api } from '@/lib/api';
import { Bot, Send, Sliders } from 'lucide-react';

export default function AdminNexaAiPage() {
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([
    { role: 'assistant', content: 'Hello! I am Nexa AI, your institutional administration copilot. Ask me about active sessions, pending disputes, leaves, security alerts, or attendance policies.' },
  ]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const [nexaCfg, setNexaCfg] = useState<any>({ enabled: true, max_daily_queries_per_user: 50, require_confirmation_for_drafts: true });
  const [usageQueries, setUsageQueries] = useState(0);
  const [pendingConfirmations, setPendingConfirmations] = useState<any[]>([]);
  const [cfgNotice, setCfgNotice] = useState('');
  const nexaDirtyRef = useRef(false);

  const loadAdminConfig = useCallback(async () => {
    try {
      const res = await api.admin.nexa.getConfig();
      if (res?.nexa_config && !nexaDirtyRef.current) setNexaCfg(res.nexa_config);
      setUsageQueries(res?.usage_queries ?? 0);
      setPendingConfirmations(res?.pending_confirmations || []);
    } catch { /* optional for non-admin */ }
  }, []);

  useEffect(() => { loadAdminConfig(); }, [loadAdminConfig]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const text = input.trim();
    setInput('');
    const nextHistory = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setSending(true);
    try {
      const res = await api.ai.chat(text, 'en', {
        conversationId,
        history: nextHistory,
        currentRoute: '/admin/ai-chat',
      });
      if (res.conversationId) setConversationId(res.conversationId);
      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply || 'No response received.' }]);
      loadAdminConfig();
    } catch (err: any) {
      setMessages((prev) => [...prev, { role: 'assistant', content: err?.message || 'Unable to reach Nexa AI.' }]);
    } finally {
      setSending(false);
    }
  };

  const handleSaveNexaPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.admin.nexa.updateConfig(nexaCfg);
      nexaDirtyRef.current = false;
      setCfgNotice('Nexa institutional policy updated.');
      setTimeout(() => setCfgNotice(''), 3000);
    } catch (err: any) {
      setCfgNotice(err?.message || 'Failed to save Nexa policy.');
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Institutional Copilot"
        title="Nexa AI â€” Admin Operations Assistant"
        subtitle="Institution-scoped operational intelligence. Nexa never executes arbitrary SQL/NoSQL, accesses embeddings, or mutates records without Admin confirmation."
      />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="lg:col-span-8">
                  <div className="space-y-3 max-h-[420px] overflow-y-auto mb-4 pr-1 text-xs">
                    {messages.map((m, i) => (
                      <div key={i} className={`rounded-[8px] p-3.5 break-words ${m.role === 'user' ? 'bg-indigo-600/20 border border-indigo-500/30 ml-4 sm:ml-12 text-white' : 'bg-white/[0.03] border border-white/10 mr-4 sm:mr-12 text-gray-200'}`}>
                        <p className="font-mono text-[10px] uppercase text-faint mb-1 flex items-center gap-1">
                          {m.role === 'assistant' && <Bot className="h-3 w-3 text-accent" />} {m.role}
                        </p>
                        <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleSend} className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      disabled={!nexaCfg.enabled}
                      placeholder={nexaCfg.enabled ? 'Ask Nexa about institutional attendance, pending disputes, or alerts...' : 'Nexa AI is currently disabled by institution policy.'}
                      className="w-full min-w-0 flex-1 rounded-[6px] border border-white/10 bg-[#08080c] px-4 py-2.5 text-base sm:text-xs text-white disabled:opacity-50"
                    />
                    <Button type="submit" loading={sending} disabled={!nexaCfg.enabled} className="shrink-0"><Send className="h-4 w-4" /> Send</Button>
                  </form>
                </Card>

                <Card className="lg:col-span-4 space-y-4">
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Sliders className="h-4 w-4 text-accent" /> Nexa Governance Controls
                  </h3>
                  <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 text-xs flex justify-between">
                    <span className="text-faint">Institutional Queries</span>
                    <span className="font-mono font-bold text-white">{usageQueries}</span>
                  </div>
                  {cfgNotice && <p className="text-xs text-emerald-300">{cfgNotice}</p>}
                  <form onSubmit={handleSaveNexaPolicy} className="space-y-3 text-xs">
                    <label className="flex items-center justify-between text-gray-300">
                      <span>Enable Nexa Copilot</span>
                      <input type="checkbox" checked={Boolean(nexaCfg.enabled)} onChange={(e) => { nexaDirtyRef.current = true; setNexaCfg({ ...nexaCfg, enabled: e.target.checked }); }} />
                    </label>
                    <label className="flex items-center justify-between text-gray-300">
                      <span>Require Confirmation for Drafts</span>
                      <input type="checkbox" checked={Boolean(nexaCfg.require_confirmation_for_drafts)} onChange={(e) => { nexaDirtyRef.current = true; setNexaCfg({ ...nexaCfg, require_confirmation_for_drafts: e.target.checked }); }} />
                    </label>
                    <div>
                      <label className="block text-faint mb-1">Daily Query Budget / User</label>
                      <input type="number" min={1} max={1000} value={nexaCfg.max_daily_queries_per_user ?? 50} onChange={(e) => { nexaDirtyRef.current = true; setNexaCfg({ ...nexaCfg, max_daily_queries_per_user: Number(e.target.value) }); }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                    </div>
                <Button type="submit" className="w-full">Save Nexa Policy</Button>
              </form>

              {pendingConfirmations.length > 0 && (
                <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
                  <p className="font-semibold text-white">Pending Draft Confirmations</p>
                  {pendingConfirmations.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] p-2">
                      <span className="truncate">{c.action_type || 'Draft Action'}</span>
                      <Badge tone="warning">Pending</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
      </div>
    </DashboardLayout>
  );
}

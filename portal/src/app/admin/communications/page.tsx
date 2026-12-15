'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { Pin, Archive, Trash2, Pencil, RefreshCw, Send } from 'lucide-react';

export default function AdminCommunicationsPage() {
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [annForm, setAnnForm] = useState({ title: '', body: '', target_role: 'all', priority: 'normal', status: 'published', pinned: false });
  const [bcForm, setBcForm] = useState({ title: '', message: '', target_role: 'all', department: '', priority: 'Normal' });
  const [editingAnn, setEditingAnn] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [annRes, delRes] = await Promise.all([
        api.admin.announcements.list(),
        api.admin.notificationDeliveries().catch(() => ({ deliveries: [] })),
      ]);
      setAnnouncements(annRes?.announcements || []);
      setDeliveries(delRes?.deliveries || []);
    } catch (err: any) { setError(err?.message || 'Failed to load communications.'); }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.admin.announcements.create(annForm);
      setAnnForm({ title: '', body: '', target_role: 'all', priority: 'normal', status: 'published', pinned: false });
      setNotice(`Announcement ${annForm.status === 'draft' ? 'saved as draft' : 'published'}.`);
      loadAll();
    } catch (err: any) { setError(err?.message || 'Failed to publish announcement.'); }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.admin.broadcast(bcForm);
      setBcForm({ title: '', message: '', target_role: 'all', department: '', priority: 'Normal' });
      setNotice(`Broadcast delivered to ${res.recipient_count} recipient(s).`);
      loadAll();
    } catch (err: any) { setError(err?.message || 'Failed to send broadcast.'); }
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Institutional Communications"
        title="Announcements &amp; Notification Centre"
        subtitle="Publish official campus notices (drafts, pinned, targeted) and monitor real-time notification deliveries."
      />

      {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Create Announcement</h3>
          <form onSubmit={handlePublish} className="space-y-3 text-xs">
            <input required placeholder="Title" value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <textarea required rows={3} placeholder="Announcement details..." value={annForm.body} onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="grid grid-cols-2 gap-2">
              <select value={annForm.target_role} onChange={(e) => setAnnForm({ ...annForm, target_role: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="all">All Institutional Users</option>
                <option value="student">Students Only</option>
                <option value="teacher">Faculty Only</option>
                <option value="parent">Parents Only</option>
              </select>
              <select value={annForm.status} onChange={(e) => setAnnForm({ ...annForm, status: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="published">Publish Immediately</option>
                <option value="draft">Save as Draft</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-gray-300">
              <input type="checkbox" checked={annForm.pinned} onChange={(e) => setAnnForm({ ...annForm, pinned: e.target.checked })} />
              <span>Pin to top</span>
            </label>
            <Button type="submit">{annForm.status === 'draft' ? 'Save Draft' : 'Publish Notice'}</Button>
          </form>
        </Card>

        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Send Targeted Notification Broadcast</h3>
          <form onSubmit={handleBroadcast} className="space-y-3 text-xs">
            <input required placeholder="Notification Title" value={bcForm.title} onChange={(e) => setBcForm({ ...bcForm, title: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <textarea required rows={3} placeholder="Message..." value={bcForm.message} onChange={(e) => setBcForm({ ...bcForm, message: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="grid grid-cols-2 gap-2">
              <select value={bcForm.target_role} onChange={(e) => setBcForm({ ...bcForm, target_role: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="all">All Users</option>
                <option value="student">Students</option>
                <option value="teacher">Faculty</option>
                <option value="parent">Parents</option>
              </select>
              <input placeholder="Department filter (optional)" value={bcForm.department} onChange={(e) => setBcForm({ ...bcForm, department: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <Button type="submit"><Send className="h-3.5 w-3.5" /> Send Broadcast</Button>
          </form>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Announcements ({announcements.length})</h3>
          <div className="space-y-2 text-xs max-h-80 overflow-y-auto">
            {announcements.length === 0 ? <p className="text-faint">No announcements yet.</p> : announcements.map((a) => (
              <div key={a.id} className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3 space-y-2">
                <div className="flex flex-wrap justify-between items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white">{a.pinned ? 'ðŸ“Œ ' : ''}{a.title}</p>
                    <p className="text-faint mt-1 break-words">{a.body || a.message}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge tone={a.status === 'published' ? 'success' : 'neutral'}>{a.status}</Badge>
                    <Badge tone="neutral">{a.target_role}</Badge>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/5">
                  <button onClick={() => { setEditingAnn(a); setEditTitle(a.title); setEditBody(a.body || a.message || ''); }} className="rounded bg-white/5 px-2 py-0.5 text-accent"><Pencil className="h-3 w-3 inline mr-1" />Edit</button>
                  <button
                    onClick={async () => {
                      setError('');
                      try {
                        await api.admin.announcements.action(a.id, a.pinned ? 'unpin' : 'pin');
                        await loadAll();
                      } catch (err: any) {
                        setError(err?.message || 'Failed to update announcement pin state.');
                      }
                    }}
                    className="rounded bg-white/5 px-2 py-0.5 text-gray-300"
                  >
                    <Pin className="h-3 w-3 inline mr-1" />{a.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  {a.status === 'draft' && (
                    <>
                      <button
                        onClick={async () => {
                          setError('');
                          try {
                            await api.admin.announcements.action(a.id, 'publish');
                            setNotice('Announcement published.');
                            await loadAll();
                          } catch (err: any) {
                            setError(err?.message || 'Failed to publish announcement.');
                          }
                        }}
                        className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300"
                      >
                        Publish
                      </button>
                      <button
                        onClick={async () => {
                          setError('');
                          try {
                            await api.admin.announcements.remove(a.id);
                            setNotice('Announcement deleted.');
                            await loadAll();
                          } catch (err: any) {
                            setError(err?.message || 'Failed to delete announcement.');
                          }
                        }}
                        className="rounded bg-red-500/10 px-2 py-0.5 text-red-300"
                      >
                        <Trash2 className="h-3 w-3 inline" />
                      </button>
                    </>
                  )}
                  {a.status === 'published' && (
                    <button
                      onClick={async () => {
                        setError('');
                        try {
                          await api.admin.announcements.action(a.id, 'archive');
                          setNotice('Announcement archived.');
                          await loadAll();
                        } catch (err: any) {
                          setError(err?.message || 'Failed to archive announcement.');
                        }
                      }}
                      className="rounded bg-white/5 px-2 py-0.5 text-gray-300"
                    >
                      <Archive className="h-3 w-3 inline mr-1" />Archive
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Notification Delivery Telemetry ({deliveries.length})</h3>
          <div className="space-y-2 text-xs max-h-80 overflow-y-auto">
            {deliveries.length === 0 ? <p className="text-faint">No tracked delivery records yet.</p> : deliveries.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
                <div className="min-w-0">
                  <p className="text-white truncate">{d.user_email}</p>
                  <p className="text-[11px] text-faint font-mono">{d.channel} â€¢ {d.created_at ? new Date(d.created_at).toLocaleString() : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={d.status === 'DELIVERED' || d.status === 'SENT' ? 'success' : d.status === 'FAILED' ? 'danger' : 'warning'}>{d.status}</Badge>
                  {d.status === 'FAILED' && (
                    <button
                      onClick={async () => {
                        setError('');
                        try {
                          await api.admin.retryDelivery(d.id);
                          setNotice('Delivery retry triggered.');
                          await loadAll();
                        } catch (err: any) {
                          setError(err?.message || 'Failed to retry notification delivery.');
                          await loadAll();
                        }
                      }}
                      className="rounded bg-white/5 px-2 py-1 text-accent"
                      title="Retry"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal open={Boolean(editingAnn)} onClose={() => setEditingAnn(null)} title="Edit Announcement">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingAnn) return;
            setError('');
            try {
              await api.admin.announcements.update(editingAnn.id, { title: editTitle, message: editBody });
              setEditingAnn(null);
              setNotice('Announcement updated.');
              await loadAll();
            } catch (err: any) {
              setError(err?.message || 'Failed to update announcement.');
            }
          }}
          className="space-y-3 text-xs"
        >
          <input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <textarea required rows={4} value={editBody} onChange={(e) => setEditBody(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditingAnn(null)}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Modal>
    </DashboardLayout>
  );
}

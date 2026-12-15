'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { LifeBuoy, Search, Plus, Upload, Send, CheckCircle2, FileText } from 'lucide-react';

const SUPPORT_CATS = [
  { value: 'attendance', label: 'Attendance Discrepancy' },
  { value: 'qr_scanner', label: 'QR Scanner / Check-In' },
  { value: 'timetable', label: 'Timetable Schedule' },
  { value: 'academic_assignment', label: 'Department / Section Assignment' },
  { value: 'profile', label: 'Profile Information' },
  { value: 'account', label: 'Account & Login' },
  { value: 'technical', label: 'Technical Support' },
];

export function StudentSupportView() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const [faqSearch, setFaqSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);

  const [category, setCategory] = useState('attendance');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const { data: articles = [] } = useQuery({
    queryKey: [...studentKeys.all(user?.email), 'support-articles', catFilter, faqSearch],
    queryFn: ({ signal }) => api.student.support.articles({ q: faqSearch, category: catFilter }, signal),
    enabled: Boolean(user?.email),
    staleTime: 60_000,
    select: (res) => res?.data?.articles || [],
  });

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: studentKeys.supportTickets(user?.email),
    queryFn: ({ signal }) => api.student.support.tickets(signal),
    enabled: Boolean(user?.email),
    staleTime: 25_000,
    select: (res) => res?.data?.tickets || [],
  });

  const refreshTickets = async () => {
    await qc.invalidateQueries({ queryKey: studentKeys.supportTickets(user?.email) });
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const res = await api.student.support.uploadAttachment(fd);
      setAttachmentUrl(res.attachment_url);
      setAttachmentName(res.attachment_name);
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Attachment upload failed.' });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 3 || description.trim().length < 10) {
      setFeedback({ ok: false, msg: 'Please provide a clear subject and at least 10 characters of description.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.student.support.createTicket({
        category,
        subject: subject.trim(),
        description: description.trim(),
        attachment_url: attachmentUrl || undefined,
        attachment_name: attachmentName || undefined,
      });
      setModalOpen(false);
      setSubject('');
      setDescription('');
      setAttachmentUrl('');
      setAttachmentName('');
      await refreshTickets();
      setFeedback({ ok: true, msg: 'Support request recorded for institutional support review.' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to submit support request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || replyText.trim().length < 2) return;
    try {
      const res = await api.student.support.addMessage(selectedTicket.id, replyText.trim());
      setSelectedTicket(res?.data?.ticket || selectedTicket);
      setReplyText('');
      await refreshTickets();
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to post follow-up.' });
    }
  };

  const handleCloseTicket = async (id: string) => {
    try {
      await api.student.support.closeTicket(id);
      setSelectedTicket(null);
      await refreshTickets();
      setFeedback({ ok: true, msg: 'Support request marked closed.' });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to close request.' });
    }
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Communication Â· Support"
          title="Help & Support Centre"
          subtitle="Search verified student self-service guides or log a support request for your institutional support team."
          actions={
            <Button onClick={() => setModalOpen(true)} className="min-h-0 h-9 px-4 text-xs">
              <Plus className="h-3.5 w-3.5" /> New Support Request
            </Button>
          }
        />

        {feedback && (
          <Card className={`mb-5 p-4 text-xs ${feedback.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>
            {feedback.msg}
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-6 p-6 space-y-4">
            <CardHeader title="Help Guides & FAQs" subtitle="Step-by-step instructions for SmartFace tools" />
            <div className="relative">
              <Search className="h-4 w-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearch}
                onChange={(e) => setFaqSearch(e.target.value)}
                placeholder="Search help articles (QR, biometric, leave, disputes)â€¦"
                className="input-bytune w-full pl-9 text-xs h-9"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['all', 'qr_scanner', 'attendance', 'academic_assignment', 'account'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatFilter(c)}
                  className={`chip-bytune h-7 px-2.5 text-[11px] capitalize ${catFilter === c ? 'chip-bytune-active' : ''}`}
                >
                  {c.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {articles.map((art: any) => (
                <div key={art.id} className="rounded-[6px] border border-edge bg-surface/50 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-sm font-semibold text-hi">{art.title}</h4>
                    <Badge tone="neutral">{art.category.replace(/_/g, ' ')}</Badge>
                  </div>
                  <p className="text-xs text-mid">{art.summary}</p>
                  {Array.isArray(art.steps) && (
                    <ol className="list-decimal list-inside space-y-1 text-[11.5px] text-mid pt-1">
                      {art.steps.map((st: string, i: number) => <li key={i}>{st}</li>)}
                    </ol>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-6 p-6">
            <CardHeader title="Your Support Requests" subtitle="Response times depend on institutional administrator availability" />
            {isLoading ? (
              <SkeletonCard />
            ) : tickets.length === 0 ? (
              <EmptyState
                icon={<LifeBuoy className="h-6 w-6" />}
                title="No support requests logged"
                body="Submit a request if a guide does not resolve your attendance, timetable, or enrolment question."
                action={<Button onClick={() => setModalOpen(true)} className="min-h-0 h-8 px-3 text-xs">Open Support Request</Button>}
              />
            ) : (
              <div className="space-y-3">
                {tickets.map((t: any) => (
                  <div key={t.id} className="rounded-[6px] border border-edge bg-surface/50 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-hi truncate">{t.subject}</span>
                        <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                      </div>
                      <p className="text-xs text-mid truncate mt-0.5">{t.description}</p>
                      <p className="font-mono text-[10px] text-faint mt-1">
                        {t.category} Â· Updated {t.updated_at ? new Date(t.updated_at).toLocaleDateString() : ''}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => setSelectedTicket(t)} className="min-h-0 h-8 px-3 text-xs shrink-0">
                      View Thread
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Support Request" wide>
          <form onSubmit={handleCreateTicket} className="space-y-4">
            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-bytune w-full text-sm">
                {SUPPORT_CATS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of the issue"
                className="input-bytune w-full text-sm"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Description</label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Provide clear context, error correlation IDs if shown, or affected subject/dateâ€¦"
                className="input-bytune w-full text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs cursor-pointer flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" /> {uploading ? 'Uploadingâ€¦' : 'Attach Screenshot / PDF'}
                <input type="file" accept=".pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={handleUpload} />
              </label>
              {attachmentName && (
                <span className="text-xs text-emerald-400 flex items-center gap-1">
                  <FileText className="h-3.5 w-3.5" /> {attachmentName}
                </span>
              )}
            </div>
            <Button type="submit" loading={submitting} className="w-full py-2.5 text-xs">
              <Send className="h-3.5 w-3.5" /> Submit Support Request
            </Button>
          </form>
        </Modal>

        <Modal open={Boolean(selectedTicket)} onClose={() => setSelectedTicket(null)} title={selectedTicket?.subject || 'Support Thread'} wide>
          {selectedTicket && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={statusTone(selectedTicket.status)}>{selectedTicket.status}</Badge>
                {selectedTicket.status !== 'closed' && (
                  <Button variant="secondary" onClick={() => handleCloseTicket(selectedTicket.id)} className="min-h-0 h-8 px-3 text-xs">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Close Request
                  </Button>
                )}
              </div>

              <div className="space-y-2.5 max-h-60 overflow-y-auto">
                {(selectedTicket.messages || []).map((m: any, idx: number) => (
                  <div key={idx} className="rounded-[6px] border border-edge bg-surface/50 p-3 text-xs">
                    <div className="flex justify-between font-mono text-[10px] text-faint mb-1">
                      <span className="uppercase">{m.sender_role}</span>
                      <span>{m.created_at ? new Date(m.created_at).toLocaleString() : ''}</span>
                    </div>
                    <p className="text-hi whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))}
              </div>

              {selectedTicket.status !== 'closed' && (
                <form onSubmit={handleReply} className="flex gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Add a follow-up messageâ€¦"
                    className="input-bytune flex-1 text-xs h-9"
                  />
                  <Button type="submit" className="min-h-0 h-9 px-4 text-xs">Send</Button>
                </form>
              )}
            </div>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}

'use client';

import React, { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { enrolmentApi } from '../api/enrolment.api';

interface Props {
  studentId: string | null;
  onClose: () => void;
}

export function StudentAcademicHistoryModal({ studentId, onClose }: Props) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!studentId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError('');
    enrolmentApi.studentHistory(studentId)
      .then((res: any) => setData(res))
      .catch((err: any) => setError(err?.message || 'Failed to load academic timeline.'))
      .finally(() => setLoading(false));
  }, [studentId]);

  return (
    <Modal open={Boolean(studentId)} onClose={onClose} title="Authoritative Student Academic Profile & Timeline" wide>
      {loading && <p className="text-xs text-faint">Loading full academic lifecycle history...</p>}
      {error && <p className="text-xs text-red-300">{error}</p>}
      {data?.student && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-white/10 bg-white/[0.02] p-3 sm:grid-cols-4">
            <div><p className="text-faint">Student</p><p className="font-semibold text-white">{data.student.full_name}</p><p className="text-[11px] text-faint">{data.student.email}</p></div>
            <div><p className="text-faint">Admission / Reg No</p><p className="font-mono text-white">{data.student.student_id || data.student.usn || 'â€”'}</p></div>
            <div><p className="text-faint">Roll Number</p><p className="font-mono text-white">{data.student.roll_number || 'â€”'}</p></div>
            <div><p className="text-faint">Account Status</p><Badge tone={data.student.account_status === 'active' ? 'success' : 'warning'}>{data.student.account_status}</Badge></div>
          </div>

          {data.attendance_summary && (
            <div className="flex flex-wrap gap-4 rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <span>Live Attendance: <strong className="text-emerald-300">{data.attendance_summary.overall_attendance ?? 0}%</strong></span>
              <span>Sessions: <strong className="text-white">{data.attendance_summary.total_present}/{data.attendance_summary.total_conducted}</strong></span>
              <span>Standing: <strong className="text-accent">{data.attendance_summary.standing}</strong></span>
              <span>Enrolments: <strong className="text-white">{data.enrolments?.length || 0}</strong></span>
              <span>Active Holds: <strong className="text-amber-300">{(data.holds || []).filter((h: any) => h.status === 'active').length}</strong></span>
            </div>
          )}

          {data.completion && (
            <div className="rounded-[6px] border border-indigo-500/30 bg-indigo-500/10 p-3">
              <p className="font-semibold text-indigo-200">Programme Completion: {data.completion.status.toUpperCase()}</p>
              <p className="text-indigo-200/80">
                Completed: {data.completion.completion_date ? new Date(data.completion.completion_date).toLocaleDateString() : 'â€”'}
                {data.completion.graduation_recorded ? ` â€¢ Graduated (${data.completion.certificate_reference || 'Recorded'})` : ''}
              </p>
            </div>
          )}

          <div>
            <h4 className="mb-2 font-semibold text-white">Chronological Academic Timeline ({data.timeline?.length || 0})</h4>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {(data.timeline || []).map((ev: any, idx: number) => (
                <div key={idx} className="rounded-[6px] border border-white/10 bg-[#08080c] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{ev.title}</span>
                    <Badge tone="neutral">{ev.event_type}</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-faint">
                    {ev.effective_date ? new Date(ev.effective_date).toLocaleString() : 'â€”'} â€¢ Actor: {ev.actor || 'system'}
                    {ev.reason ? ` â€¢ ${ev.reason}` : ''}
                  </p>
                </div>
              ))}
              {(!data.timeline || data.timeline.length === 0) && (
                <p className="text-faint">No committed academic lifecycle events recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

'use client';

import React, { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { facultyApi } from '../api/faculty.api';

interface Props {
  facultyId: string | null;
  onClose: () => void;
}

export function FacultyHistoryModal({ facultyId, onClose }: Props) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!facultyId) {
      setData(null);
      setError('');
      setLoading(false);
      return;
    }
    let active = true;
    setData(null);
    setLoading(true);
    setError('');
    facultyApi.history(facultyId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Failed to load faculty workload & timeline.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [facultyId]);

  return (
    <Modal open={Boolean(facultyId)} onClose={onClose} title="Faculty Academic Profile, Workload & Timeline" wide>
      {loading && <p className="text-xs text-faint">Loading faculty workload and assignment history...</p>}
      {error && <p className="text-xs text-red-300">{error}</p>}
      {data?.faculty && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-white/10 bg-white/[0.02] p-3 sm:grid-cols-4">
            <div><p className="text-faint">Faculty</p><p className="font-semibold text-white">{data.faculty.full_name}</p><p className="text-[11px] text-faint">{data.faculty.email}</p></div>
            <div><p className="text-faint">Employee ID</p><p className="font-mono text-white">{data.faculty.employee_id || 'â€”'}</p></div>
            <div><p className="text-faint">Designation / Dept</p><p className="text-white">{data.faculty.designation || 'Faculty'} â€¢ {data.faculty.department || 'â€”'}</p></div>
            <div><p className="text-faint">Status</p><Badge tone={data.faculty.account_status === 'active' ? 'success' : 'warning'}>{data.faculty.account_status}</Badge></div>
          </div>

          {data.workload && (
            <div className="grid grid-cols-2 gap-2 rounded-[6px] border border-white/10 bg-[#08080c] p-3 sm:grid-cols-5">
              <div><p className="text-faint">Theory Hrs</p><p className="font-semibold text-white">{data.workload.theory_scheduled_hours}h</p></div>
              <div><p className="text-faint">Practical Hrs</p><p className="font-semibold text-white">{data.workload.practical_scheduled_hours}h</p></div>
              <div><p className="text-faint">Substitute Hrs</p><p className="font-semibold text-white">{data.workload.substitute_hours}h</p></div>
              <div><p className="text-faint">Total Committed</p><p className="font-semibold text-accent">{data.workload.total_committed_hours}h / {data.policy?.max_weekly_hours || 22}h</p></div>
              <div><p className="text-faint">Conducted Total</p><p className="font-semibold text-emerald-300">{data.workload.conducted_teaching_hours}h</p></div>
            </div>
          )}

          <div>
            <h4 className="mb-2 font-semibold text-white">Chronological Assignment History ({data.timeline?.length || 0})</h4>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {(data.timeline || []).map((ev: any, idx: number) => (
                <div key={idx} className="rounded-[6px] border border-white/10 bg-[#08080c] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{ev.title}</span>
                    <Badge tone="neutral">{ev.event_type}</Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-faint">
                    {ev.effective_date ? new Date(ev.effective_date).toLocaleDateString() : 'â€”'} â€¢ Actor: {ev.actor || 'system'}
                    {ev.reason ? ` â€¢ ${ev.reason}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

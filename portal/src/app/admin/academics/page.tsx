'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { api } from '@/lib/api';
import { academicsV1Api } from '@/features/admin/academics/api/academics.api';
import { RESOURCE_SPECS } from '@/features/admin/academics/resource-configs';
import { AcademicDashboardPanel } from '@/features/admin/academics/components/academic-dashboard';
import { DependentHierarchyBar, HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { AcademicResourcePanel } from '@/features/admin/academics/components/resource-crud-panel';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';
import { CheckCircle2, Ban, Trash2 } from 'lucide-react';

type AcademicTab =
  | 'overview'
  | 'campuses_rooms'
  | 'depts_programmes'
  | 'curricula_subjects'
  | 'years_terms'
  | 'sections_offerings'
  | 'calendar_holidays'
  | 'timetable';

export default function AdminAcademicsPage() {
  const [tab, setTab] = useState<AcademicTab>('overview');
  const [dashboard, setDashboard] = useState<any>({ counts: {}, validation: { issues: [] } });
  const [dashLoading, setDashLoading] = useState(true);
  const [hierarchy, setHierarchy] = useState<HierarchySelection>({
    campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '',
  });
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [],
    academic_years: [], terms: [], cohorts: [], sections: [],
    classrooms: [], subjects: [], offerings: [],
  });
  const [holidays, setHolidays] = useState<any[]>([]);
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '' });
  const [slots, setSlots] = useState<any[]>([]);
  const [ttForm, setTtForm] = useState({ user_id: '', subject: '', day: 'Monday', time: '09:00-10:00', room: '', teacher_email: '', status: 'published' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

    const refreshDashboard = useCallback(async () => {
      setDashLoading(true);
      try {
      const [d, h, tt] = await Promise.all([
            academicsV1Api.dashboard(),
            api.admin.holidays.list().catch(() => ({ holidays: [] })),
            api.admin.timetable.list().catch(() => ({ slots: [] })),
          ]);
        setDashboard(d || { counts: {}, validation: { issues: [] } });
        setHolidays(h?.holidays || []);
        setSlots(tt?.slots || []);
      } catch (err: any) {
        setError(err?.message || 'Failed to load academic command centre.');
      } finally {
        setDashLoading(false);
      }
    }, []);

    useEffect(() => {
      refreshDashboard();
    }, [refreshDashboard]);

    const TABS: Array<{ id: AcademicTab; label: string }> = [
      { id: 'overview', label: 'Overview & Validation' },
      { id: 'campuses_rooms', label: 'Campuses & Facilities' },
      { id: 'depts_programmes', label: 'Depts & Programmes' },
      { id: 'curricula_subjects', label: 'Curricula & Subjects' },
      { id: 'years_terms', label: 'Years, Terms & Cohorts' },
      { id: 'sections_offerings', label: 'Sections & Offerings' },
      { id: 'calendar_holidays', label: 'Calendar & Holidays' },
      { id: 'timetable', label: 'Timetable' },
    ];

    return (
      <DashboardLayout>
        <div className="space-y-5">
          <PageHeader
            kicker="Academic Structure Engine"
            title="Enterprise Academic Hierarchy & Scheduling"
            subtitle="Manage campuses, departments, programmes, curricula, subjects, offerings, sections, rooms, terms, cohorts, calendar, and timetable."
          />

          {notice && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">{notice}</div>}
          {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-200">{error}</div>}

        <DependentHierarchyBar value={hierarchy} onChange={setHierarchy} onOptionsLoaded={setOpts} />

              <div className="flex flex-wrap gap-2">
                {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                tab === t.id
                  ? 'border-accent/40 bg-accent/15 text-accent'
                  : 'border-white/10 bg-[#101016] text-mid hover:bg-white/[0.04] hover:text-white'
              }`}
            >
            {t.label}
          </button>
          ))}
        </div>

            {tab === 'overview' && (
              <AcademicDashboardPanel
                counts={dashboard?.counts || {}}
                issues={dashboard?.validation?.issues || []}
                loading={dashLoading}
                onRefresh={refreshDashboard}
                onNavigateTab={(target) => setTab(target as AcademicTab)}
              />
            )}

            {tab === 'campuses_rooms' && (
              <div className="grid grid-cols-1 gap-6">
                <AcademicResourcePanel spec={RESOURCE_SPECS.campuses} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                <AcademicResourcePanel spec={RESOURCE_SPECS.classrooms} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
              </div>
            )}

              {tab === 'depts_programmes' && (
                <div className="grid grid-cols-1 gap-6">
                  <AcademicResourcePanel spec={RESOURCE_SPECS.departments} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                  <AcademicResourcePanel spec={RESOURCE_SPECS.programmes} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                </div>
        )}

            {tab === 'curricula_subjects' && (
              <div className="grid grid-cols-1 gap-6">
                <AcademicResourcePanel spec={RESOURCE_SPECS.curricula} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                <AcademicResourcePanel spec={RESOURCE_SPECS.subjects} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
              </div>
            )}

              {tab === 'years_terms' && (
                <div className="grid grid-cols-1 gap-6">
                  <AcademicResourcePanel spec={RESOURCE_SPECS['academic-years']} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                  <AcademicResourcePanel spec={RESOURCE_SPECS.terms} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                  <AcademicResourcePanel spec={RESOURCE_SPECS.cohorts} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                </div>
              )}

                {tab === 'sections_offerings' && (
                  <div className="grid grid-cols-1 gap-6">
                    <AcademicResourcePanel spec={RESOURCE_SPECS.sections} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                    <AcademicResourcePanel spec={RESOURCE_SPECS.offerings} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
                  </div>
        )}

          {tab === 'calendar_holidays' && (
            <div className="grid grid-cols-1 gap-6">
              <AcademicResourcePanel spec={RESOURCE_SPECS.calendar} hierarchyOpts={opts} onNotice={setNotice} onError={setError} onMutated={refreshDashboard} />
              <Card>
                <h3 className="mb-3 font-display text-sm font-bold text-white">Published Holiday Calendar ({holidays.length})</h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.admin.holidays.create(holidayForm);
                      setHolidayForm({ name: '', date: '' });
                      setNotice('Holiday added.');
                      refreshDashboard();
                    } catch (err: any) {
                      setError(err?.message || 'Failed to add holiday.');
                    }
                  }}
                  className="mb-3 flex flex-wrap gap-2 text-xs"
                >
                  <input required placeholder="Holiday Title" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} className="flex-1 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                  <input required type="date" value={holidayForm.date} onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                  <Button type="submit">Add Holiday</Button>
                </form>
                <div className="space-y-2 text-xs">
                  {holidays.map((h: any) => (
                    <div key={h.id} className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                      <div>
                        <span className="font-semibold text-white">{h.title || h.name}</span>
                        <span className="ml-2 font-mono text-faint">{h.date ? new Date(h.date).toLocaleDateString() : ''}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete holiday ${h.title || h.name}`}
                        title={`Delete holiday ${h.title || h.name}`}
                        onClick={async () => { await api.admin.holidays.remove(h.id); setNotice('Holiday deleted.'); refreshDashboard(); }}
                        className="text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

    {
      tab === 'timetable' && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white">Institutional Timetable &amp; Facility Conflict Guard ({slots.length})</h3>
            <Button variant="secondary" onClick={async () => { const r = await api.admin.timetable.publishDrafts(); setNotice(`Published ${r.published_count} draft slots.`); refreshDashboard(); }}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Publish Drafts
            </Button>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              try {
                await api.admin.timetable.create(ttForm);
                setTtForm({ user_id: '', subject: '', day: 'Monday', time: '09:00-10:00', room: '', teacher_email: '', status: 'published' });
                setNotice('Timetable slot created.');
                refreshDashboard();
              } catch (err: any) {
                setError(err?.message || 'Failed to schedule slot.');
              }
            }}
            className="mb-4 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-7"
          >
            <input required placeholder="Group (CSE_3_A)" value={ttForm.user_id} onChange={(e) => setTtForm({ ...ttForm, user_id: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input required placeholder="Subject" value={ttForm.subject} onChange={(e) => setTtForm({ ...ttForm, subject: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <select value={ttForm.day} onChange={(e) => setTtForm({ ...ttForm, day: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <input required placeholder="09:00-10:00" value={ttForm.time} onChange={(e) => setTtForm({ ...ttForm, time: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Room (LH-201)" value={ttForm.room} onChange={(e) => setTtForm({ ...ttForm, room: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Teacher Email" value={ttForm.teacher_email} onChange={(e) => setTtForm({ ...ttForm, teacher_email: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <Button type="submit">Schedule Slot</Button>
          </form>
          <div className="space-y-2 text-xs max-h-96 overflow-y-auto">
            {slots.map((s: any) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                <div>
                  <span className="font-semibold text-white">{s.subject}</span>
                  <span className="ml-2 text-mid">{s.day} {s.time}</span>
                  <span className="ml-2 text-faint">• {s.user_id} {s.room ? `• ${s.room}` : ''} {s.teacher_email ? `• ${s.teacher_email}` : ''}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={s.is_cancelled ? 'danger' : (s.status === 'published' ? 'success' : 'warning')}>
                    {s.is_cancelled ? 'Cancelled' : (s.status || 'published')}
                  </Badge>
                  <button
                    type="button"
                    aria-label={`${s.is_cancelled ? 'Restore' : 'Cancel'} timetable slot ${s.subject} (${s.day} ${s.time})`}
                    onClick={async () => { await api.admin.timetable.cancel(s.id, { is_cancelled: !s.is_cancelled, reason: 'Admin update' }); refreshDashboard(); }}
                    className="text-amber-300"
                    title={s.is_cancelled ? 'Restore' : 'Cancel'}
                  >
                    <Ban className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete timetable slot ${s.subject} (${s.day} ${s.time})`}
                    onClick={async () => { await api.admin.timetable.remove(s.id); refreshDashboard(); }}
                    className="text-red-300"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )
    }
      </div >
    </DashboardLayout >
  );
}

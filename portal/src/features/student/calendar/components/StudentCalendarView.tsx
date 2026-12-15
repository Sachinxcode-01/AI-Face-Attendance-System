'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { CalendarRange, CalendarPlus, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';

export function StudentCalendarView() {
  const { user } = useAuth();
  const now = new Date();
  const [monthOffset, setMonthOffset] = useState(0);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);

  const { data, isLoading, error: queryError, refetch } = useQuery<any>({
    queryKey: studentKeys.calendar(user?.email),
    queryFn: () => api.academic.calendar(),
    enabled: Boolean(user?.email),
    staleTime: 60_000,
  });

  const unifiedEvents = useMemo(() => {
    const items: any[] = [];
    for (const h of data?.holidays || []) {
      items.push({
        id: h._id || h.id || `hol_${h.date}_${h.title}`,
        title: h.title || 'Institutional Holiday',
        date: String(h.date || '').slice(0, 10),
        end_date: String(h.date || '').slice(0, 10),
        category: 'holiday',
        description: h.description || 'Official institutional non-teaching holiday.',
      });
    }
    for (const ev of data?.events || []) {
      items.push({
        id: ev._id || ev.id || `ev_${ev.start_date}_${ev.title}`,
        title: ev.title,
        date: String(ev.start_date || '').slice(0, 10),
        end_date: String(ev.end_date || ev.start_date || '').slice(0, 10),
        category: String(ev.event_type || 'academic').toLowerCase(),
        description: ev.description || 'Institution-published academic event.',
        affects_attendance: ev.affects_attendance,
      });
    }
    for (const t of data?.terms || []) {
      if (t.start_date) {
        items.push({
          id: `term_start_${t._id || t.id}`,
          title: `${t.name || `Semester ${t.semester_number || ''}`} Opens`,
          date: String(t.start_date).slice(0, 10),
          end_date: String(t.start_date).slice(0, 10),
          category: 'semester',
          description: `Academic year ${t.academic_year || ''} start date.`,
        });
      }
      if (t.end_date) {
        items.push({
          id: `term_end_${t._id || t.id}`,
          title: `${t.name || `Semester ${t.semester_number || ''}`} Closes`,
          date: String(t.end_date).slice(0, 10),
          end_date: String(t.end_date).slice(0, 10),
          category: 'semester',
          description: `Academic year ${t.academic_year || ''} closing date.`,
        });
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [data]);

  const filteredEvents = useMemo(
    () => (catFilter === 'all' ? unifiedEvents : unifiedEvents.filter((e) => e.category === catFilter)),
    [unifiedEvents, catFilter]
  );

  const calendarMonth = useMemo(() => {
    const viewDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const y = viewDate.getFullYear();
    const m = viewDate.getMonth();
    const lastDay = new Date(y, m + 1, 0).getDate();
    const startPad = viewDate.getDay();
    const cells: { iso: string; day: number; events: any[] }[] = [];
    for (let d = 1; d <= lastDay; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const evs = filteredEvents.filter((e) => iso >= e.date && iso <= (e.end_date || e.date));
      cells.push({ iso, day: d, events: evs });
    }
    return {
      label: viewDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      startPad,
      cells,
    };
  }, [monthOffset, filteredEvents, now]);

  const todayIso = now.toISOString().slice(0, 10);
  const upcomingEvents = filteredEvents.filter((e) => e.end_date >= todayIso).slice(0, 12);

  const toneForCategory = (cat: string) => {
    if (cat === 'holiday') return 'info';
    if (cat === 'exam' || cat === 'examination') return 'warning';
    if (cat === 'semester') return 'purple';
    return 'success';
  };

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load academic calendar.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Academics Â· Calendar"
          title="Academic Calendar"
          subtitle="Institution-published teaching terms, holidays, examinations, and official schedule exceptions."
          actions={
            <button
              type="button"
              onClick={() => api.academic.downloadTimetableIcs().catch(() => {})}
              className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs flex items-center gap-1.5"
            >
              <CalendarPlus className="h-3.5 w-3.5 text-accent" /> Export Timetable .ICS
            </button>
          }
        />

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'holiday', 'academic', 'exam', 'semester'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCatFilter(c)}
                className={`chip-bytune h-8 px-3 text-xs capitalize ${catFilter === c ? 'chip-bytune-active' : ''}`}
              >
                {c === 'all' ? 'All Events' : c}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setMonthOffset((v) => v - 1)} className="min-h-0 h-8 px-2.5 text-xs" aria-label="Previous month">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="font-mono text-xs font-semibold text-hi min-w-[128px] text-center">{calendarMonth.label}</span>
            <Button variant="secondary" onClick={() => setMonthOffset((v) => v + 1)} className="min-h-0 h-8 px-2.5 text-xs" aria-label="Next month">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {isLoading ? (
          <SkeletonCard />
        ) : error ? (
          <Card className="border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8 p-5">
              <div className="grid grid-cols-7 gap-2 text-center font-mono text-[10px] uppercase tracking-wider text-faint mb-2">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: calendarMonth.startPad }).map((_, idx) => <div key={`p_${idx}`} />)}
                {calendarMonth.cells.map((cell) => {
                  const isToday = cell.iso === todayIso;
                  return (
                    <div
                      key={cell.iso}
                      className={`min-h-[68px] rounded-[6px] border p-2 ${
                        isToday ? 'border-accent bg-accent/10' : 'border-edge bg-surface/40'
                      }`}
                    >
                      <span className="font-mono text-xs font-semibold text-hi">{cell.day}</span>
                      <div className="mt-1 space-y-1">
                        {cell.events.slice(0, 2).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setSelectedEvent(ev)}
                            className="w-full truncate rounded bg-accent/20 px-1.5 py-0.5 text-left text-[10px] text-hi hover:bg-accent/30"
                          >
                            {ev.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="lg:col-span-4 p-5">
              <CardHeader title="Upcoming Published Events" subtitle="Official institutional schedule" />
              {upcomingEvents.length === 0 ? (
                <EmptyState
                  icon={<CalendarRange className="h-6 w-6" />}
                  title="No upcoming published events"
                  body="Published institutional holidays, exam windows, and term dates appear here."
                />
              ) : (
                <div className="space-y-2.5">
                  {upcomingEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      className="w-full text-left rounded-[6px] border border-edge bg-surface/50 p-3 hover:border-accent/40 transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-hi truncate">{ev.title}</span>
                        <Badge tone={toneForCategory(ev.category)}>{ev.category}</Badge>
                      </div>
                      <p className="mt-1 font-mono text-[10.5px] text-accent">
                        {ev.date}{ev.end_date && ev.end_date !== ev.date ? ` â†’ ${ev.end_date}` : ''}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        <Modal open={Boolean(selectedEvent)} onClose={() => setSelectedEvent(null)} title={selectedEvent?.title || 'Event Details'}>
          {selectedEvent && (
            <div className="space-y-3 text-xs text-mid">
              <div className="flex items-center gap-2">
                <Badge tone={toneForCategory(selectedEvent.category)}>{selectedEvent.category}</Badge>
                <span className="font-mono text-accent">
                  {selectedEvent.date}{selectedEvent.end_date !== selectedEvent.date ? ` to ${selectedEvent.end_date}` : ''}
                </span>
              </div>
              <p className="leading-relaxed text-hi">{selectedEvent.description}</p>
            </div>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}

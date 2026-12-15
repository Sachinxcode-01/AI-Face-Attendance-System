'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { MotionPage } from '@/lib/motion';
import { openNexaWithPrompt } from '@/features/student/nexa/nexaContext';
import {
  Clock,
  MapPin,
  UserRound,
  ScanFace,
  CalendarPlus,
  RefreshCw,
  AlertCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Bot,
  BookOpen,
  Info,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';
import type { TimetableSlot } from '@/lib/types';
import { studentTimetableApi } from '../timetable.api';
import { TIMETABLE_DAYS, useStudentTimetableQuery } from '../timetable.queries';

export function StudentTimetableView() {
  const { user } = useAuth();
  const todayObj = new Date();
  const todayShort = (['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][todayObj.getDay()] || 'Mon') as string;
  const initialDay = (TIMETABLE_DAYS.includes(todayShort as (typeof TIMETABLE_DAYS)[number]) ? todayShort : 'Mon') as (typeof TIMETABLE_DAYS)[number];

  const [selectedDate, setSelectedDate] = useState<string>(todayObj.toISOString().slice(0, 10));
  const [day, setDay] = useState<(typeof TIMETABLE_DAYS)[number]>(initialDay);
  const [view, setView] = useState<'day' | 'week' | 'upcoming' | 'monthly'>('day');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [selectedSlot, setSelectedSlot] = useState<TimetableSlot | null>(null);
  const [icsError, setIcsError] = useState('');

  const { data, isLoading: loading, error: queryError, refetch } = useStudentTimetableQuery(user?.email);
  const slots = useMemo(() => data?.slots ?? [], [data]);
  const summaryMeta = data?.meta;
  const error = icsError || (queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load timetable.') : '');

  const uniqueSubjects = useMemo(() => [...new Set(slots.map((s) => s.subject))].sort(), [slots]);
  const filteredSlots = useMemo(
    () => (subjectFilter === 'all' ? slots : slots.filter((s) => s.subject === subjectFilter)),
    [slots, subjectFilter]
  );

  const daySlots = filteredSlots.filter((s) => s.day === day);
  const currentClass = summaryMeta?.current_class;
  const nextClass = summaryMeta?.next_class;
  const holidays: any[] = Array.isArray(summaryMeta?.holidays) ? summaryMeta.holidays : [];
  const holidayDates = useMemo(() => new Set(holidays.map((h) => String(h.date || '').slice(0, 10))), [holidays]);

  const handleDateChange = (isoDate: string) => {
    setSelectedDate(isoDate);
    const parsed = new Date(`${isoDate}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      const sh = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][parsed.getDay()];
      if (TIMETABLE_DAYS.includes(sh as (typeof TIMETABLE_DAYS)[number])) {
        setDay(sh as (typeof TIMETABLE_DAYS)[number]);
      }
    }
  };

  const shiftDate = (delta: number) => {
    const d = new Date(`${selectedDate}T00:00:00`);
    d.setDate(d.getDate() + delta);
    handleDateChange(d.toISOString().slice(0, 10));
  };

  const upcomingDays = useMemo(() => {
    const items: { iso: string; label: string; shortDay: string; isHoliday: boolean; daySlots: TimetableSlot[] }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(`${selectedDate}T00:00:00`);
      d.setDate(d.getDate() + i);
      const iso = d.toISOString().slice(0, 10);
      const shortDay = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
      const list = filteredSlots.filter((s) => s.day === shortDay);
      items.push({
        iso,
        label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
        shortDay,
        isHoliday: holidayDates.has(iso),
        daySlots: list,
      });
    }
    return items;
  }, [selectedDate, filteredSlots, holidayDates]);

  const monthlyDays = useMemo(() => {
    const base = new Date(`${selectedDate}T00:00:00`);
    const y = base.getFullYear();
    const m = base.getMonth();
    const first = new Date(y, m, 1);
    const last = new Date(y, m + 1, 0);
    const cells: { iso: string; dayNum: number; shortDay: string; count: number; isHoliday: boolean }[] = [];
    for (let d = 1; d <= last.getDate(); d++) {
      const dt = new Date(y, m, d);
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const shortDay = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()];
      const isHoliday = holidayDates.has(iso);
      const count = isHoliday ? 0 : filteredSlots.filter((s) => s.day === shortDay).length;
      cells.push({ iso, dayNum: d, shortDay, count, isHoliday });
    }
    return { monthLabel: first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), startPad: first.getDay(), cells };
  }, [selectedDate, filteredSlots, holidayDates]);

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Academics Â· Schedule"
          title="Class Timetable"
          subtitle={
            summaryMeta
              ? `${summaryMeta.semester || 'Current Semester'} Â· ${summaryMeta.academic_year || ''} Â· Published institutional schedule`
              : 'Dynamic lecture slots, room allocations, and live attendance check-in gateways.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => studentTimetableApi.downloadIcs().catch(() => setIcsError('Failed to export ICS file.'))}
                className="btn-pill-glass min-h-0 h-8 px-3 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-accent" /> Export .ICS
              </button>
              <Link
                href="/student/calendar"
                className="btn-pill-glass min-h-0 h-8 px-3 text-xs font-medium flex items-center gap-1.5"
              >
                <CalendarDays className="h-3.5 w-3.5 text-accent" /> Academic Calendar
              </Link>
              <div className="flex flex-wrap gap-1 rounded-[8px] bg-white/[0.03] p-1 border border-white/[0.08]">
                {(
                  [
                    ['day', 'Day'],
                    ['week', 'Week Grid'],
                    ['upcoming', '7-Day'],
                    ['monthly', 'Monthly'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setView(k)}
                    className={`chip-bytune text-xs h-7 px-3 ${view === k ? 'chip-bytune-active' : ''}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          }
        />

        {error && (
          <Card className="mb-6 border-red-500/30 bg-red-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-200">
              <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-red-400" /> {error}</span>
              <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          </Card>
        )}

        {/* Controls Bar: Date Picker + Subject Filter */}
        <Card className="mb-6 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => shiftDate(-1)} className="min-h-0 h-8 px-2.5 text-xs" aria-label="Previous day">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => handleDateChange(e.target.value)}
              aria-label="Select timetable date"
              className="input-bytune h-8 px-3 text-xs"
            />
            <Button variant="secondary" onClick={() => shiftDate(1)} className="min-h-0 h-8 px-2.5 text-xs" aria-label="Next day">
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              onClick={() => handleDateChange(new Date().toISOString().slice(0, 10))}
              className="min-h-0 h-8 px-3 text-xs"
            >
              Today
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="tt-subject-filter" className="font-mono text-[10px] uppercase tracking-wider text-faint">
              Subject
            </label>
            <select
              id="tt-subject-filter"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="input-bytune h-8 px-3 text-xs"
            >
              <option value="all">All Registered Subjects</option>
              {uniqueSubjects.map((sub) => (
                <option key={sub} value={sub}>{sub}</option>
              ))}
            </select>
          </div>
        </Card>

        {(currentClass || nextClass || summaryMeta?.is_today_holiday) && (
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Current Class</p>
                <p className="mt-1 text-sm font-semibold text-hi truncate">
                  {summaryMeta?.is_today_holiday
                    ? 'Institutional Holiday'
                    : currentClass
                      ? `${currentClass.subject} (${currentClass.room})`
                      : 'No class in progress right now'}
                </p>
              </div>
              {currentClass && <Badge className="shrink-0" tone="success" pulse>Live Now</Badge>}
            </Card>
            <Card className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Next Class</p>
                <p className="mt-1 text-sm font-semibold text-hi truncate">
                  {nextClass ? `${nextClass.subject} Â· ${nextClass.time}` : 'No more classes scheduled today'}
                </p>
              </div>
              {nextClass?.minutes_until_start != null && (
                <Badge className="shrink-0" tone="info">In {nextClass.minutes_until_start} min</Badge>
              )}
            </Card>
          </div>
        )}

        {loading ? (
          <Card className="p-8 text-center font-mono text-xs text-faint">Loading published timetableâ€¦</Card>
        ) : view === 'day' ? (
          <>
            <div className="mb-6 flex flex-wrap gap-2">
              {TIMETABLE_DAYS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDay(d)}
                  className={`chip-bytune text-xs h-8 px-4 ${day === d ? 'chip-bytune-active' : ''}`}
                >
                  {d}{d === initialDay ? ' (Today)' : ''}
                </button>
              ))}
            </div>

            <div className="space-y-3.5">
              {daySlots.length > 0 ? (
                daySlots.map((slot) => (
                  <Card
                    key={slot.id}
                    className={`flex flex-col gap-4 p-5 transition-all hover:border-accent/40 sm:flex-row sm:items-center sm:justify-between ${
                      slot.status === 'live' ? 'border-emerald-500/40 bg-[#16161D]' : slot.is_cancelled ? 'border-red-500/30 opacity-80' : ''
                    }`}
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-[8px] bg-accent/15 text-accent border border-accent/25">
                        <Clock className="h-4 w-4" />
                        <span className="mt-0.5 font-mono text-[9.5px] font-bold">{slot.time.split(' ')[0]}</span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold text-hi">
                            {slot.subject}{slot.subject_code ? ` (${slot.subject_code})` : ''}
                          </h3>
                          {slot.session_type && slot.session_type !== 'lecture' && (
                            <Badge tone="purple">{slot.session_type}</Badge>
                          )}
                          {slot.status === 'live' && <Badge tone="success" pulse>Live now</Badge>}
                          {slot.is_cancelled && <Badge tone="danger">Cancelled</Badge>}
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-mid">
                          <UserRound className="h-3.5 w-3.5 text-faint" />
                          {slot.substitute_faculty ? `Substitute: ${slot.substitute_faculty}` : slot.professor}
                          <span className="text-faint">Â·</span>
                          <MapPin className="h-3.5 w-3.5 text-faint" /> {slot.room}
                        </p>
                        {slot.is_cancelled && slot.cancellation_reason && (
                          <p className="mt-1 font-mono text-[11px] text-red-300">Note: {slot.cancellation_reason}</p>
                        )}
                        {slot.rescheduled_to && (
                          <p className="mt-1 font-mono text-[11px] text-amber-300">Rescheduled: {slot.rescheduled_to}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <span className="font-mono text-xs text-mid">{slot.time}</span>
                      <Button variant="secondary" onClick={() => setSelectedSlot(slot)} className="min-h-0 h-8 px-3 text-xs">
                        <Info className="h-3.5 w-3.5" /> Details
                      </Button>
                      {slot.status === 'live' && !slot.is_cancelled && (
                        <Link href="/student/checkin">
                          <Button className="min-h-0 h-8 text-xs px-3.5">
                            <ScanFace className="h-3.5 w-3.5" /> Check In
                          </Button>
                        </Link>
                      )}
                    </div>
                  </Card>
                ))
              ) : (
                <Card className="p-8">
                  <EmptyState
                    icon={<CalendarDays className="h-6 w-6" />}
                    title={`No lectures scheduled for ${day}`}
                    body="Published teaching slots for this weekday will appear automatically once scheduled by academic administration."
                  />
                </Card>
              )}
            </div>
          </>
        ) : view === 'week' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TIMETABLE_DAYS.map((d) => {
              const daySlotList = filteredSlots.filter((s) => s.day === d);
              return (
                <Card key={d} className="p-5">
                  <h3 className="mb-3 font-mono text-xs uppercase tracking-wider text-accent font-semibold">
                    {d}{d === initialDay ? ' Â· Today' : ''}
                  </h3>
                  {daySlotList.length === 0 ? (
                    <p className="text-xs text-faint font-mono">No lectures</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {daySlotList.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedSlot(s)}
                            className="w-full text-left rounded-[6px] border border-white/[0.06] bg-surface p-3 text-xs hover:border-accent/40 transition"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="min-w-0 truncate font-semibold text-hi">{s.subject}</p>
                              {s.is_cancelled && <Badge className="shrink-0" tone="danger">Cancelled</Badge>}
                            </div>
                            <p className="font-mono text-[10.5px] text-accent mt-0.5">{s.time}</p>
                            <p className="text-[11px] text-faint mt-0.5">{s.room} Â· {s.professor}</p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              );
            })}
          </div>
        ) : view === 'upcoming' ? (
          <div className="space-y-4">
            {upcomingDays.map((ud) => (
              <Card key={ud.iso} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="font-display text-sm font-semibold text-hi">{ud.label}</h3>
                  {ud.isHoliday ? (
                    <Badge tone="info">Institutional Holiday</Badge>
                  ) : (
                    <Badge tone="neutral">{ud.daySlots.length} class{ud.daySlots.length === 1 ? '' : 'es'}</Badge>
                  )}
                </div>
                {ud.isHoliday ? (
                  <p className="text-xs text-mid">No regular classes scheduled due to published institutional holiday.</p>
                ) : ud.daySlots.length === 0 ? (
                  <p className="text-xs text-faint font-mono">No classes scheduled.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {ud.daySlots.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSlot(s)}
                        className="rounded-[6px] border border-edge bg-surface/60 p-3 text-left hover:border-accent/40 transition"
                      >
                        <p className="text-xs font-semibold text-hi truncate">{s.subject}</p>
                        <p className="font-mono text-[10.5px] text-accent mt-0.5">{s.time}</p>
                        <p className="text-[11px] text-mid mt-0.5">{s.room} Â· {s.professor}</p>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            ))}
          </div>
        ) : (
          <Card className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold text-hi">{monthlyDays.monthLabel}</h3>
              <p className="font-mono text-[11px] text-faint">Click any day to open its schedule</p>
            </div>
            <div className="grid grid-cols-7 gap-2 text-center font-mono text-[10px] uppercase tracking-wider text-faint mb-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {Array.from({ length: monthlyDays.startPad }).map((_, idx) => <div key={`pad_${idx}`} />)}
              {monthlyDays.cells.map((cell) => {
                const isSelected = cell.iso === selectedDate;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => {
                      handleDateChange(cell.iso);
                      setView('day');
                    }}
                    className={`rounded-[6px] border p-2 text-left transition ${
                      isSelected
                        ? 'border-accent bg-accent/15'
                        : cell.isHoliday
                          ? 'border-sky-500/30 bg-sky-500/[0.06]'
                          : 'border-edge bg-surface/40 hover:border-edge-strong'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-hi">{cell.dayNum}</span>
                      {cell.isHoliday ? (
                        <span className="h-2 w-2 rounded-full bg-sky-400" title="Holiday" />
                      ) : cell.count > 0 ? (
                        <span className="font-mono text-[10px] text-accent">{cell.count}</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>
        )}

        {holidays.length > 0 && (
          <Card className="mt-6 p-5">
            <div className="flex items-center gap-2 mb-3">
              <CalendarDays className="h-4 w-4 text-accent" />
              <h3 className="font-display text-sm font-bold text-hi">Academic Holidays & Calendar Exceptions</h3>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {holidays.slice(0, 6).map((h) => (
                <div key={h.id} className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3 text-xs">
                  <p className="font-semibold text-hi">{h.title}</p>
                  <p className="font-mono text-[10.5px] text-accent mt-0.5">{h.date}</p>
                </div>
              ))}
            </div>
          </Card>
        )}

        <Modal open={Boolean(selectedSlot)} onClose={() => setSelectedSlot(null)} title="Lecture Details">
          {selectedSlot && (
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-display text-lg font-bold text-hi">{selectedSlot.subject}</h4>
                  {selectedSlot.subject_code && <Badge tone="neutral">{selectedSlot.subject_code}</Badge>}
                  {selectedSlot.status === 'live' && !selectedSlot.is_cancelled && <Badge tone="success">Live Session</Badge>}
                  {selectedSlot.is_cancelled && <Badge tone="danger">Cancelled</Badge>}
                </div>
                <p className="mt-1 font-mono text-xs text-accent">{selectedSlot.day_full || selectedSlot.day} Â· {selectedSlot.time}</p>
              </div>

              <div className="rounded-[6px] border border-edge bg-surface/50 p-4 space-y-2 text-xs text-mid">
                <p><span className="font-semibold text-hi">Faculty:</span> {selectedSlot.substitute_faculty || selectedSlot.professor}</p>
                <p><span className="font-semibold text-hi">Classroom:</span> {selectedSlot.room}</p>
                <p><span className="font-semibold text-hi">Session Type:</span> {selectedSlot.session_type || 'lecture'}</p>
                {selectedSlot.rescheduled_to && <p className="text-amber-300">Rescheduled: {selectedSlot.rescheduled_to}</p>}
                {selectedSlot.cancellation_reason && <p className="text-red-300">Cancellation note: {selectedSlot.cancellation_reason}</p>}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {selectedSlot.status === 'live' && !selectedSlot.is_cancelled && (
                  <Link href="/student/checkin" className="btn-pill-accent min-h-0 h-9 px-4 text-xs font-semibold flex items-center gap-1.5">
                    <ScanFace className="h-3.5 w-3.5" /> Open Check-In
                  </Link>
                )}
                <Link
                  href={`/student/subjects?subject=${encodeURIComponent(selectedSlot.subject)}`}
                  className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs flex items-center gap-1.5"
                >
                  <BookOpen className="h-3.5 w-3.5" /> Subject Overview
                </Link>
                <Button
                  variant="secondary"
                  onClick={() => {
                    const sub = selectedSlot.subject;
                    setSelectedSlot(null);
                    openNexaWithPrompt(`Tell me my current attendance standing and upcoming recovery status for ${sub}.`);
                  }}
                  className="min-h-0 h-9 px-3.5 text-xs"
                >
                  <Bot className="h-3.5 w-3.5 text-accent" /> Ask Nexa
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}

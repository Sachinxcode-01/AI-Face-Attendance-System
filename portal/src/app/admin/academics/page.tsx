'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DependencyModal } from '@/features/admin/shared/DependencyModal';
import { api } from '@/lib/api';
import { Pencil, Archive, RotateCcw, Trash2, CheckCircle2, Ban } from 'lucide-react';

export default function AdminAcademicsPage() {
  const [departments, setDepartments] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [holidays, setHolidays] = useState<any[]>([]);
  const [timetableSlots, setTimetableSlots] = useState<any[]>([]);
  const [conflicts, setConflicts] = useState<any>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [deptForm, setDeptForm] = useState({ name: '', code: '', hod_email: '', campus: 'Main Campus' });
  const [courseForm, setCourseForm] = useState({ department_id: '', name: '', code: '', credits: '3', total_semesters: '8' });
  const [subjectForm, setSubjectForm] = useState({ department_id: '', course_id: '', name: '', code: '', semester: '1', category: 'core', delivery_mode: 'theory', credits: '3', attendance_threshold: '' });
  const [sectionForm, setSectionForm] = useState({ course_id: '', name: '', semester: '1', academic_year: '2026-2027', classroom: '' });
  const [yearForm, setYearForm] = useState({ name: '2026-2027', start_date: '', end_date: '' });
  const [termForm, setTermForm] = useState({ name: '', academic_year: '2026-2027', status: 'active' });
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '' });
  const [ttForm, setTtForm] = useState({ user_id: '', subject: '', day: 'Monday', time: '09:00-10:00', room: '', teacher_email: '', status: 'published' });

  const [editModal, setEditModal] = useState<{ type: 'department' | 'course' | 'subject' | 'section' | 'timetable'; item: any } | null>(null);
  const [editData, setEditData] = useState<any>({});
  const [depTarget, setDepTarget] = useState<{ type: 'department' | 'course' | 'subject' | 'section' | 'academic_year'; item: any; label: string; mode: 'archive' | 'delete' } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [d, c, sub, s, ay, sem, h, tt] = await Promise.all([
        api.admin.departments.list(),
        api.admin.courses.list(),
        api.admin.subjects.list().catch(() => ({ subjects: [] })),
        api.admin.sections.list(),
        api.admin.academicYears.list().catch(() => ({ academic_years: [] })),
        api.admin.semesters.list(),
        api.admin.holidays.list(),
        api.admin.timetable.list().catch(() => ({ slots: [] })),
      ]);
      setDepartments(d?.departments || []);
      setCourses(c?.courses || []);
      setSubjects(sub?.subjects || []);
      setSections(s?.sections || []);
      setAcademicYears(ay?.academic_years || []);
      setTerms(sem?.terms || []);
      setHolidays(h?.holidays || []);
      setTimetableSlots(tt?.slots || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load academic infrastructure.');
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

    const runAction = async (fn: () => Promise<any>, okMsg: string) => {
      setError('');
      try {
        await fn();
        setNotice(okMsg);
        loadAll();
    } catch (err: any) {
      setError(err?.message || 'Operation failed.');
    }
  };

    const handleSaveEdit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editModal) return;
      setError('');
      try {
        if (editModal.type === 'department') await api.admin.departments.update(editModal.item.id, editData);
        if (editModal.type === 'course') await api.admin.courses.update(editModal.item.id, editData);
        if (editModal.type === 'subject') await api.admin.subjects.update(editModal.item.id, editData);
        if (editModal.type === 'section') await api.admin.sections.update(editModal.item.id, editData);
        if (editModal.type === 'timetable') await api.admin.timetable.update(editModal.item.id, editData);
        setEditModal(null);
        setNotice(`Updated ${editModal.type}.`);
        loadAll();
    } catch (err: any) {
      setError(err?.message || 'Update failed.');
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Academic Structure"
        title="Departments, Courses, Subjects, Years &amp; Timetable"
        subtitle="Configure institutional academic entities with lifecycle controls and referential integrity protection."
      />

      {error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Departments */}
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Departments ({departments.length})</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await api.admin.departments.create(deptForm);
                  setDeptForm({ name: '', code: '', hod_email: '', campus: 'Main Campus' });
                }, 'Department created.');
              }}
              className="flex flex-wrap gap-2 mb-4 text-xs"
            >
              <input required placeholder="Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="flex-1 min-w-[140px] rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input required placeholder="Code" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="w-24 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="HOD Email" value={deptForm.hod_email} onChange={(e) => setDeptForm({ ...deptForm, hod_email: e.target.value })} className="w-40 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <Button type="submit">Add</Button>
            </form>
              <div className="space-y-2 text-xs max-h-56 overflow-y-auto">
                {departments.map((d) => (
                    <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                      <div>
                        <span className="font-semibold text-white">{d.name}</span> <span className="font-mono text-faint">({d.code})</span>
                        {d.hod_email && <span className="ml-2 text-faint">HOD: {d.hod_email}</span>}
                        {d.status === 'archived' && <Badge className="ml-2" tone="neutral">Archived</Badge>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => { setEditModal({ type: 'department', item: d }); setEditData({ name: d.name, code: d.code, hod_email: d.hod_email || '' }); }} className="rounded bg-white/5 p-1 text-accent" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                        {d.status === 'archived' ? (
                          <button onClick={() => runAction(() => api.admin.departments.restore(d.id), 'Department restored.')} className="rounded bg-emerald-500/10 p-1 text-emerald-300" title="Restore"><RotateCcw className="h-3.5 w-3.5" /></button>
                        ) : (
                          <button onClick={() => setDepTarget({ type: 'department', item: d, label: d.name, mode: 'archive' })} className="rounded bg-white/5 p-1 text-gray-300" title="Archive"><Archive className="h-3.5 w-3.5" /></button>
                        )}
                        <button onClick={() => setDepTarget({ type: 'department', item: d, label: d.name, mode: 'delete' })} className="rounded bg-red-500/10 p-1 text-red-300" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
            ))}
                  </div>
        </Card>

              {/* Courses & Sections */}
              <Card>
                <h3 className="font-display text-sm font-bold text-white mb-3">Courses ({courses.length}) &amp; Sections ({sections.length})</h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(async () => {
                        await api.admin.courses.create({ ...courseForm, credits: Number(courseForm.credits), total_semesters: Number(courseForm.total_semesters) });
                        setCourseForm({ department_id: '', name: '', code: '', credits: '3', total_semesters: '8' });
                      }, 'Course created.');
                    }}
                    className="flex flex-wrap gap-2 mb-3 text-xs"
                  >
                    <select required value={courseForm.department_id} onChange={(e) => setCourseForm({ ...courseForm, department_id: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
                      <option value="">Dept...</option>
                      {departments.filter((d) => d.status !== 'archived').map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
                    </select>
                    <input required placeholder="Course Name" value={courseForm.name} onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })} className="flex-1 min-w-[120px] rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                    <input required placeholder="Code" value={courseForm.code} onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })} className="w-24 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                    <Button type="submit">Add</Button>
                  </form>
          <div className="space-y-2 text-xs max-h-36 overflow-y-auto mb-4">
            {courses.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] p-2">
                <span className="text-white font-semibold">{c.code} — {c.name} {c.status === 'archived' ? '(Archived)' : ''}</span>
                <div className="flex items-center gap-1.5">
                  <Badge tone="neutral">{c.credits} cr</Badge>
                  <button onClick={() => { setEditModal({ type: 'course', item: c }); setEditData({ name: c.name, code: c.code, credits: c.credits }); }} className="rounded bg-white/5 p-1 text-accent"><Pencil className="h-3 w-3" /></button>
                  {c.status === 'archived' ? (
                    <button onClick={() => runAction(() => api.admin.courses.restore(c.id), 'Course restored.')} className="rounded bg-emerald-500/10 p-1 text-emerald-300"><RotateCcw className="h-3 w-3" /></button>
                  ) : (
                    <button onClick={() => setDepTarget({ type: 'course', item: c, label: `${c.code} — ${c.name}`, mode: 'delete' })} className="rounded bg-red-500/10 p-1 text-red-300"><Trash2 className="h-3 w-3" /></button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await api.admin.sections.create({ ...sectionForm, semester: Number(sectionForm.semester) });
                setSectionForm({ course_id: '', name: '', semester: '1', academic_year: '2026-2027', classroom: '' });
              }, 'Section created.');
            }}
            className="flex flex-wrap gap-2 pt-3 border-t border-white/10 text-xs mb-3"
          >
            <select required value={sectionForm.course_id} onChange={(e) => setSectionForm({ ...sectionForm, course_id: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="">Course...</option>
              {courses.filter((c) => c.status !== 'archived').map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
            </select>
            <input required placeholder="Sec (A)" value={sectionForm.name} onChange={(e) => setSectionForm({ ...sectionForm, name: e.target.value })} className="w-20 rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
            <input required type="number" min={1} max={12} placeholder="Sem" value={sectionForm.semester} onChange={(e) => setSectionForm({ ...sectionForm, semester: e.target.value })} className="w-16 rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
            <input placeholder="Room" value={sectionForm.classroom} onChange={(e) => setSectionForm({ ...sectionForm, classroom: e.target.value })} className="w-24 rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
            <Button type="submit">Add Section</Button>
          </form>
          <div className="space-y-1.5 text-xs max-h-28 overflow-y-auto">
            {sections.map((sec) => (
              <div key={sec.id} className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-1.5">
                <span className="text-mid">Sec <strong className="text-white">{sec.name}</strong> • Sem {sec.semester} ({sec.academic_year}) {sec.classroom ? `• ${sec.classroom}` : ''}</span>
                <div className="flex gap-1">
                  <button onClick={() => { setEditModal({ type: 'section', item: sec }); setEditData({ name: sec.name, semester: sec.semester, classroom: sec.classroom || '' }); }} className="text-accent"><Pencil className="h-3 w-3" /></button>
                  <button onClick={() => setDepTarget({ type: 'section', item: sec, label: `Section ${sec.name}`, mode: 'delete' })} className="text-red-300"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))}
          </div>
        </Card>

                  {/* Subjects */}
                  <Card className="lg:col-span-2">
                    <h3 className="font-display text-sm font-bold text-white mb-3">Institutional Subjects ({subjects.length})</h3>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        runAction(async () => {
                          await api.admin.subjects.create({
                            ...subjectForm,
                            semester: Number(subjectForm.semester),
                            credits: Number(subjectForm.credits),
                            attendance_threshold: subjectForm.attendance_threshold ? Number(subjectForm.attendance_threshold) : null,
                          });
                          setSubjectForm({ department_id: '', course_id: '', name: '', code: '', semester: '1', category: 'core', delivery_mode: 'theory', credits: '3', attendance_threshold: '' });
                        }, 'Subject created.');
                      }}
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 mb-4 text-xs"
                    >
                      <select required value={subjectForm.department_id} onChange={(e) => setSubjectForm({ ...subjectForm, department_id: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
                        <option value="">Dept...</option>
                        {departments.filter((d) => d.status !== 'archived').map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
                      </select>
                      <input required placeholder="Subject Name" value={subjectForm.name} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                      <input required placeholder="Code (CS301)" value={subjectForm.code} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                      <select value={subjectForm.delivery_mode} onChange={(e) => setSubjectForm({ ...subjectForm, delivery_mode: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
                        <option value="theory">Theory</option>
                        <option value="practical">Practical</option>
                        <option value="hybrid">Hybrid</option>
                      </select>
                      <input type="number" min={1} max={12} placeholder="Sem" value={subjectForm.semester} onChange={(e) => setSubjectForm({ ...subjectForm, semester: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                      <input type="number" min={0} max={100} placeholder="Min % (opt)" value={subjectForm.attendance_threshold} onChange={(e) => setSubjectForm({ ...subjectForm, attendance_threshold: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                      <Button type="submit">Add Subject</Button>
                    </form>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs max-h-48 overflow-y-auto">
                      {subjects.map((sub) => (
                        <div key={sub.id} className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                          <div>
                            <span className="font-semibold text-white">{sub.code} — {sub.name}</span>
                            <p className="text-[11px] text-faint">Sem {sub.semester} • {sub.delivery_mode} • {sub.credits} cr {sub.attendance_threshold != null ? `• Policy ${sub.attendance_threshold}%` : ''}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Badge tone={sub.status === 'active' ? 'success' : 'neutral'}>{sub.status}</Badge>
                            <button onClick={() => { setEditModal({ type: 'subject', item: sub }); setEditData({ name: sub.name, code: sub.code, semester: sub.semester, attendance_threshold: sub.attendance_threshold ?? '' }); }} className="text-accent p-1"><Pencil className="h-3.5 w-3.5" /></button>
                            {sub.status === 'archived' ? (
                              <button onClick={() => runAction(() => api.admin.subjects.restore(sub.id), 'Subject restored.')} className="text-emerald-300 p-1"><RotateCcw className="h-3.5 w-3.5" /></button>
                            ) : (
                              <button onClick={() => setDepTarget({ type: 'subject', item: sub, label: sub.name, mode: 'delete' })} className="text-red-300 p-1"><Trash2 className="h-3.5 w-3.5" /></button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>

                  {/* Academic Years & Semesters */}
                  <Card>
                      <h3 className="font-display text-sm font-bold text-white mb-3">Academic Years ({academicYears.length})</h3>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          runAction(async () => {
                            await api.admin.academicYears.create(yearForm);
                            setYearForm({ name: '', start_date: '', end_date: '' });
                          }, 'Academic year created.');
                        }}
                        className="flex flex-wrap gap-2 mb-3 text-xs"
                      >
                        <input required placeholder="2026-2027" value={yearForm.name} onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })} className="w-28 rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
                        <input required type="date" value={yearForm.start_date} onChange={(e) => setYearForm({ ...yearForm, start_date: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
                        <input required type="date" value={yearForm.end_date} onChange={(e) => setYearForm({ ...yearForm, end_date: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
                        <Button type="submit">Add Year</Button>
                      </form>
                      <div className="space-y-2 text-xs mb-4">
                        {academicYears.map((y) => (
                          <div key={y.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                            <span className="text-white font-semibold">{y.name}</span>
                            <div className="flex items-center gap-1.5">
                              <Badge tone={y.status === 'active' ? 'success' : 'neutral'}>{y.status}</Badge>
                              {y.status !== 'active' && y.status !== 'archived' && (
                                <button onClick={() => runAction(() => api.admin.academicYears.activate(y.id), `Activated ${y.name}.`)} className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">Activate</button>
                              )}
                              {y.status === 'active' && (
                                <button onClick={() => runAction(() => api.admin.academicYears.close(y.id), `Closed ${y.name}.`)} className="rounded bg-white/10 px-2 py-0.5 text-gray-300">Close</button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      <h4 className="font-display text-xs font-bold text-white mb-2 pt-3 border-t border-white/10">Academic Semesters ({terms.length})</h4>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          runAction(async () => {
                            await api.admin.semesters.create(termForm);
                            setTermForm({ name: '', academic_year: '2026-2027', status: 'active' });
                          }, 'Academic term saved.');
                        }}
                        className="flex flex-wrap gap-2 mb-3 text-xs"
                      >
                        <input required placeholder="Term (Even 2027)" value={termForm.name} onChange={(e) => setTermForm({ ...termForm, name: e.target.value })} className="flex-1 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                        <input required placeholder="Year" value={termForm.academic_year} onChange={(e) => setTermForm({ ...termForm, academic_year: e.target.value })} className="w-28 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                        <Button type="submit">Add Term</Button>
                      </form>
                        <div className="space-y-1.5 text-xs">
                          {terms.map((t: any, i: number) => (
                              <div key={t._id || i} className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-2">
                                <span className="text-white">{t.name} ({t.academic_year})</span>
                                <div className="flex items-center gap-2">
                                  <Badge tone={t.status === 'active' ? 'success' : 'neutral'}>{t.status}</Badge>
                                  {t._id && t.status !== 'active' && (
                                    <button onClick={() => runAction(() => api.admin.semesters.updateStatus(t._id, 'active'), 'Semester activated.')} className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">Activate</button>
                                  )}
                                  {t._id && t.status === 'active' && (
                                    <button onClick={() => runAction(() => api.admin.semesters.updateStatus(t._id, 'closed'), 'Semester closed.')} className="rounded bg-white/10 px-2 py-0.5 text-gray-300">Close</button>
                                  )}
                                </div>
                              </div>
            ))}
          </div>
                      </Card>

                      {/* Academic Holidays */}
                      <Card>
                        <h3 className="font-display text-sm font-bold text-white mb-3">Academic Holidays ({holidays.length})</h3>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              runAction(async () => {
                                await api.admin.holidays.create(holidayForm);
                                setHolidayForm({ name: '', date: '' });
                              }, 'Holiday added.');
                            }}
                            className="flex flex-wrap gap-2 mb-4 text-xs"
                          >
                            <input required placeholder="Holiday Name" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                            <input required type="date" value={holidayForm.date} onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                            <Button type="submit">Add</Button>
                          </form>
                            <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                              {holidays.map((h) => (
                                  <div key={h.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                                    <div>
                                      <span className="text-white">{h.title || h.name}</span>
                                      <span className="ml-2 font-mono text-faint">{h.date ? new Date(h.date).toLocaleDateString() : ''}</span>
                                    </div>
                                    <button onClick={() => runAction(() => api.admin.holidays.remove(h.id), 'Holiday removed.')} className="text-red-300 hover:text-red-200"><Trash2 className="h-3.5 w-3.5" /></button>
                                  </div>
            ))}
                                </div>
        </Card>
                          </div>

                          {/* Institutional Timetable */}
                          <Card className="mt-6">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                              <h3 className="font-display text-sm font-bold text-white">Institutional Timetable &amp; Conflict Detection ({timetableSlots.length})</h3>
                              <div className="flex flex-wrap gap-2">
                                <Button variant="secondary" onClick={() => runAction(() => api.admin.timetable.publishDrafts(), 'Published draft timetable slots.')}>
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Publish Drafts
                                </Button>
                                <Button variant="secondary" onClick={async () => { const res = await api.admin.timetable.conflicts(); setConflicts(res); }}>
                                  Detect Schedule Conflicts
                                </Button>
                              </div>
                            </div>
                            {conflicts && (
                              <div className="mb-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs">
                                <p className="font-semibold text-white">
                                  Checked {conflicts.total_slots_checked} slot(s): {conflicts.conflicts_found} conflict(s) detected
                                </p>
                                {conflicts.room_conflicts?.map((rc: any, idx: number) => (
                                  <p key={`rc-${idx}`} className="text-amber-300 mt-1">Room {rc.room} double-booked on {rc.day} {rc.time}</p>
                                ))}
                                {conflicts.teacher_conflicts?.map((tc: any, idx: number) => (
                                  <p key={`tc-${idx}`} className="text-red-300 mt-1">Faculty {tc.teacher_email} double-booked on {tc.day} {tc.time}</p>
                                ))}
                              </div>
                            )}
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    runAction(async () => {
                                      await api.admin.timetable.create(ttForm);
                                      setTtForm({ user_id: '', subject: '', day: 'Monday', time: '09:00-10:00', room: '', teacher_email: '', status: 'published' });
                                    }, 'Timetable slot added.');
                                  }}
                                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 mb-4 text-xs"
                                >
                                  <input required placeholder="Group (CSE-3-A)" value={ttForm.user_id} onChange={(e) => setTtForm({ ...ttForm, user_id: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                  <input required placeholder="Subject" value={ttForm.subject} onChange={(e) => setTtForm({ ...ttForm, subject: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                  <select value={ttForm.day} onChange={(e) => setTtForm({ ...ttForm, day: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => <option key={d} value={d}>{d}</option>)}
                                  </select>
                                  <input required placeholder="09:00-10:00" value={ttForm.time} onChange={(e) => setTtForm({ ...ttForm, time: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                  <input placeholder="Room" value={ttForm.room} onChange={(e) => setTtForm({ ...ttForm, room: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                  <input placeholder="Faculty Email" value={ttForm.teacher_email} onChange={(e) => setTtForm({ ...ttForm, teacher_email: e.target.value })} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                  <Button type="submit">Add Slot</Button>
                                </form>
                                    <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                                      {timetableSlots.slice(0, 40).map((s) => (
                                        <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-2.5">
                                          <div className="min-w-0">
                                            <span className="font-semibold text-white">{s.subject}</span>
                                            <span className="text-faint"> • {s.user_id} • {s.day} {s.time} • {s.room || 'TBA'} {s.teacher_email ? `• ${s.teacher_email}` : ''}</span>
                                            {s.is_cancelled && <Badge className="ml-2" tone="danger">Cancelled</Badge>}
                                            {s.status === 'draft' && <Badge className="ml-2" tone="warning">Draft</Badge>}
                                          </div>
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              onClick={() => {
                                                setEditModal({ type: 'timetable', item: s });
                                                setEditData({ subject: s.subject, day: s.day, time: s.time, room: s.room || '', teacher_email: s.teacher_email || '', substitute_faculty: s.substitute_faculty || '', status: s.status || 'published' });
                                              }}
                                              className="rounded bg-white/5 p-1 text-accent"
                                              title="Edit / Substitute"
                                            >
                                              <Pencil className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              onClick={() => runAction(() => api.admin.timetable.cancel(s.id, { is_cancelled: !s.is_cancelled, reason: 'Administrative schedule update' }), s.is_cancelled ? 'Class restored.' : 'Class cancelled.')}
                                              className="rounded bg-amber-500/10 p-1 text-amber-300"
                                              title={s.is_cancelled ? 'Restore Class' : 'Cancel Class'}
                                            >
                                              <Ban className="h-3.5 w-3.5" />
                                            </button>
                                            <button onClick={() => runAction(() => api.admin.timetable.remove(s.id), 'Slot removed.')} className="text-red-400 hover:text-red-300 p-1" title="Remove">
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
      </Card>

                                {/* Edit Modal */}
                                <Modal open={Boolean(editModal)} onClose={() => setEditModal(null)} title={`Edit ${editModal?.type || 'Record'}`}>
                                  <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
                                    {Object.entries(editData).map(([k, v]) => (
                                      <div key={k}>
                                        <label className="block text-faint capitalize mb-1">{k.replace(/_/g, ' ')}</label>
                                        <input
                                          value={String(v ?? '')}
                                          onChange={(e) => setEditData({ ...editData, [k]: e.target.value })}
                                          className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                                        />
                                      </div>
                                    ))}
                                    <div className="flex justify-end gap-2 pt-2">
                                      <Button type="button" variant="ghost" onClick={() => setEditModal(null)}>Cancel</Button>
                                      <Button type="submit">Save Changes</Button>
                                    </div>
                                  </form>
                                </Modal>

                                {depTarget && (
                                  <DependencyModal
                                    open={Boolean(depTarget)}
                                    onClose={() => setDepTarget(null)}
                                    resourceType={depTarget.type}
                                    resourceId={depTarget.item.id}
                                    resourceLabel={depTarget.label}
                                    mode={depTarget.mode}
                                    onArchive={async () => {
                                      if (depTarget.type === 'department') await api.admin.departments.archive(depTarget.item.id);
                                      if (depTarget.type === 'course') await api.admin.courses.archive(depTarget.item.id);
                                      if (depTarget.type === 'subject') await api.admin.subjects.archive(depTarget.item.id);
                                      if (depTarget.type === 'section') await api.admin.sections.archive(depTarget.item.id);
                                      loadAll();
                                    }}
                                    onDelete={async () => {
                                      if (depTarget.type === 'department') await api.admin.departments.remove(depTarget.item.id);
                                      if (depTarget.type === 'course') await api.admin.courses.remove(depTarget.item.id);
                                      if (depTarget.type === 'subject') await api.admin.subjects.remove(depTarget.item.id);
                                      if (depTarget.type === 'section') await api.admin.sections.remove(depTarget.item.id);
                                      loadAll();
                                    }}
                                  />
                                )}
                              </DashboardLayout>
                              );
}

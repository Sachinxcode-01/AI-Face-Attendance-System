'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { timetableApi } from '../api/timetable.api';
import { HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { Sparkles, CheckCircle2, AlertTriangle } from 'lucide-react';

interface Props {
  hierarchy: HierarchySelection;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onDraftSaved: () => void;
}

export function SolverStudioPanel({ hierarchy, onNotice, onError, onDraftSaved }: Props) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [jobName, setJobName] = useState('Automated Schedule Run');
  const [running, setRunning] = useState(false);

  const [hardRules, setHardRules] = useState({
    enforce_faculty_overlap: true,
    enforce_room_overlap: true,
    enforce_section_overlap: true,
    enforce_faculty_availability: true,
    enforce_workload_limit: true,
    enforce_room_capacity: true,
    enforce_lab_facility: true,
    respect_holidays: true,
    transition_buffer_minutes: 0,
  });

  const [softWeights, setSoftWeights] = useState({
    minimise_student_gaps: 8,
    minimise_faculty_gaps: 7,
    distribute_across_week: 8,
    classroom_stability: 5,
    prefer_morning_labs: 6,
  });

  const loadJobs = useCallback(async () => {
    try {
      const res = await timetableApi.generation.listJobs();
      setJobs(res.jobs || []);
      if (!selectedJob && (res.jobs || []).length > 0) setSelectedJob(res.jobs[0]);
    } catch {}
  }, [selectedJob]);

  useEffect(() => { loadJobs(); }, [loadJobs]);

  const startGeneration = async () => {
    setRunning(true);
    try {
      const cRes = await timetableApi.constraints.save({
        name: `${jobName} Constraints`,
        campus_id: hierarchy.campus_id || undefined,
        department_id: hierarchy.department_id || undefined,
        hard_rules: hardRules,
        soft_weights: softWeights,
      });
      const res = await timetableApi.generation.start({
        name: jobName,
        scope: hierarchy,
        constraint_id: cRes.constraint?.id,
        max_duration_ms: 6000,
      });
      setSelectedJob(res.job);
      onNotice(`Solver finished with status "${res.job.status}" in ${res.job.execution_ms}ms.`);
      loadJobs();
    } catch (err: any) {
      onError(err?.message || 'Generation failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Constraint-Based Automatic Generation</h3>
          <p className="text-faint">Uses active Subject Offerings, Faculty Availability &amp; Assignments, Compatible Classrooms/Labs, and Time Slots. Scope follows the hierarchy selector above; generated schedules always save as editable drafts.</p>
          <input placeholder="Generation Job Name" value={jobName} onChange={(e) => setJobName(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-2 gap-2 text-[11px] text-white">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={hardRules.enforce_lab_facility} onChange={(e) => setHardRules({ ...hardRules, enforce_lab_facility: e.target.checked })} /> Lab Facility Required</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={hardRules.enforce_room_capacity} onChange={(e) => setHardRules({ ...hardRules, enforce_room_capacity: e.target.checked })} /> Room Capacity Guard</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={hardRules.enforce_faculty_availability} onChange={(e) => setHardRules({ ...hardRules, enforce_faculty_availability: e.target.checked })} /> Faculty Availability</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={hardRules.enforce_workload_limit} onChange={(e) => setHardRules({ ...hardRules, enforce_workload_limit: e.target.checked })} /> Workload Policy Limit</label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div><p className="text-faint mb-1">Student Gap Weight</p><input type="number" min={0} max={10} value={softWeights.minimise_student_gaps} onChange={(e) => setSoftWeights({ ...softWeights, minimise_student_gaps: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" /></div>
            <div><p className="text-faint mb-1">Week Spread Weight</p><input type="number" min={0} max={10} value={softWeights.distribute_across_week} onChange={(e) => setSoftWeights({ ...softWeights, distribute_across_week: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" /></div>
            <div><p className="text-faint mb-1">Transition Buffer (m)</p><input type="number" min={0} max={60} value={hardRules.transition_buffer_minutes} onChange={(e) => setHardRules({ ...hardRules, transition_buffer_minutes: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" /></div>
          </div>
          <Button onClick={startGeneration} disabled={running}>
            <Sparkles className="h-3.5 w-3.5" /> {running ? 'Running Constraint Solver...' : 'Generate Candidate Timetables'}
          </Button>
        </Card>

        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Recent Solver Jobs ({jobs.length})</h3>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {jobs.map((j) => (
              <button key={j.id} type="button" onClick={() => setSelectedJob(j)} className={`flex w-full items-center justify-between rounded-[6px] border px-3 py-2 text-left transition ${selectedJob?.id === j.id ? 'border-accent/40 bg-accent/10' : 'border-white/10 bg-[#08080c]'}`}>
                <div>
                  <span className="font-semibold text-white">{j.name}</span>
                  <p className="text-[11px] text-faint">{j.execution_ms || 0}ms â€¢ {(j.candidates || []).length} candidates</p>
                </div>
                <Badge tone={j.status === 'completed' ? 'success' : j.status === 'infeasible' ? 'danger' : 'warning'}>{j.status}</Badge>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {selectedJob && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Solver Result: {selectedJob.name}</h3>
            <Badge tone={selectedJob.status === 'completed' ? 'success' : 'danger'}>{selectedJob.status} ({selectedJob.progress_pct}%)</Badge>
          </div>

          {(selectedJob.diagnostics?.shortages || []).length > 0 && (
            <div className="rounded-[6px] border border-red-500/30 bg-red-500/10 p-3 space-y-1">
              <p className="flex items-center gap-1.5 font-semibold text-red-300"><AlertTriangle className="h-4 w-4" /> Proven Feasibility Shortages:</p>
              {selectedJob.diagnostics.shortages.map((s: any, idx: number) => (
                <p key={idx} className="text-red-200">{s.detail}</p>
              ))}
            </div>
          )}

          {(selectedJob.candidates || []).length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {selectedJob.candidates.map((c: any, idx: number) => (
                <div key={idx} className="rounded-[6px] border border-white/10 bg-[#08080c] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{c.label}</span>
                    <Badge tone={c.solved_complete ? 'success' : 'warning'}>{c.quality?.coverage_pct ?? 0}% Cov</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-faint">
                    <span>Score: <strong className="text-white">{c.quality?.preference_score ?? 0}%</strong></span>
                    <span>Hard Violations: <strong className="text-emerald-300">{c.quality?.hard_violations ?? 0}</strong></span>
                    <span>Student Gaps: <strong className="text-white">{c.quality?.student_gaps ?? 0}</strong></span>
                    <span>Assigned: <strong className="text-white">{c.quality?.assigned_count ?? 0}</strong></span>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const out = await timetableApi.generation.selectCandidate(selectedJob.id, { candidate_index: idx });
                      onNotice(`Saved "${out.version.name}" as draft (${out.rules_saved} lectures). Review and publish from Scheduler Board.`);
                      onDraftSaved();
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Save Candidate as Draft
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}


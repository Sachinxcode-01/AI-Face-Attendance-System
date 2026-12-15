'use client';

import React, { useState, useEffect, useRef } from 'react';
import { academicsV1Api } from '../api/academics.api';
import { HierarchyOptionsData } from '../types/academic.types';

export interface HierarchySelection {
  campus_id: string;
  department_id: string;
  programme_id: string;
  academic_year_id: string;
  term_id: string;
  section_id: string;
}

interface Props {
  value: HierarchySelection;
  onChange: (next: HierarchySelection) => void;
  onOptionsLoaded?: (opts: HierarchyOptionsData) => void;
}

export function DependentHierarchyBar({ value, onChange, onOptionsLoaded }: Props) {
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [],
    academic_years: [], terms: [], cohorts: [], sections: [],
    classrooms: [], subjects: [], offerings: [],
  });
  const [loading, setLoading] = useState(false);
  const reqSeq = useRef(0);

  useEffect(() => {
    const seq = ++reqSeq.current;
    setLoading(true);
    academicsV1Api.hierarchyOptions({
      campus_id: value.campus_id,
      department_id: value.department_id,
      programme_id: value.programme_id,
      academic_year_id: value.academic_year_id,
      section_id: value.section_id,
    })
      .then((res) => {
        if (seq !== reqSeq.current) return; // Drop stale async response
        setOpts(res);
        onOptionsLoaded?.(res);
      })
      .catch(() => { /* keep last stable */ })
      .finally(() => {
        if (seq === reqSeq.current) setLoading(false);
      });
  }, [value.campus_id, value.department_id, value.programme_id, value.academic_year_id, value.section_id, onOptionsLoaded]);

  return (
    <div className="grid grid-cols-2 gap-2 rounded-[8px] border border-white/10 bg-[#101016] p-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
      <select
        value={value.campus_id}
        onChange={(e) => onChange({ ...value, campus_id: e.target.value, department_id: '', programme_id: '', section_id: '' })}
        className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white"
      >
        <option value="">All Campuses</option>
        {opts.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select
        value={value.department_id}
        onChange={(e) => onChange({ ...value, department_id: e.target.value, programme_id: '', section_id: '' })}
        className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white"
      >
        <option value="">All Departments</option>
        {opts.departments.map((d) => <option key={d.id} value={d.id}>{d.code} â€” {d.name}</option>)}
      </select>
      <select
        value={value.programme_id}
        onChange={(e) => onChange({ ...value, programme_id: e.target.value, section_id: '' })}
        className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white"
      >
        <option value="">All Programmes</option>
        {opts.programmes.map((p) => <option key={p.id} value={p.id}>{p.code} â€” {p.name}</option>)}
      </select>
      <select
        value={value.academic_year_id}
        onChange={(e) => onChange({ ...value, academic_year_id: e.target.value, term_id: '' })}
        className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white"
      >
        <option value="">All Academic Years</option>
        {opts.academic_years.map((y) => <option key={y.id} value={y.id}>{y.name} ({y.status})</option>)}
      </select>
      <select
        value={value.term_id}
        onChange={(e) => onChange({ ...value, term_id: e.target.value })}
        className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white"
      >
        <option value="">All Terms</option>
        {opts.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <select
        value={value.section_id}
        onChange={(e) => onChange({ ...value, section_id: e.target.value })}
        className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white"
        disabled={loading && opts.sections.length === 0}
      >
        <option value="">All Sections</option>
        {opts.sections.map((s) => <option key={s.id} value={s.id}>Sec {s.name} (Sem {s.semester})</option>)}
      </select>
    </div>
  );
}

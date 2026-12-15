'use client';

import React, { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { api, ApiError } from '@/lib/api';
import { SlidersHorizontal, Save } from 'lucide-react';

export function StudentPreferencesView() {
  const { user, refreshProfile } = useAuth();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [compactDensity, setCompactDensity] = useState(false);
  const [timetableView, setTimetableView] = useState<'day' | 'week'>('day');
  const [defaultAcademicView, setDefaultAcademicView] = useState<'dashboard' | 'attendance' | 'timetable'>('dashboard');
  const [reportFormat, setReportFormat] = useState<'csv' | 'pdf' | 'excel'>('csv');
  const [language, setLanguage] = useState('English');

  const [emailNotifs, setEmailNotifs] = useState(true);
  const [pushNotifs, setPushNotifs] = useState(true);
  const [shortageAlerts, setShortageAlerts] = useState(true);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    api.auth.profile().then((p: any) => {
      if (!active || !p) return;
      const wp = p.workspace_preferences || {};
      const np = p.notification_preferences || {};
      setReducedMotion(Boolean(wp.reduced_motion));
      setCompactDensity(Boolean(wp.compact_density));
      if (wp.timetable_view) setTimetableView(wp.timetable_view);
      if (wp.default_academic_view) setDefaultAcademicView(wp.default_academic_view);
      if (wp.preferred_report_format) setReportFormat(wp.preferred_report_format);
      if (p.language_preference) setLanguage(p.language_preference);
      setEmailNotifs(np.email !== false);
      setPushNotifs(np.push !== false);
      setShortageAlerts(np.shortage_alerts !== false);
    }).catch(() => {});
    return () => { active = false; };
  }, [user?.email]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await api.auth.updateNotificationPreferences({
        email: emailNotifs,
        push: pushNotifs,
        shortage_alerts: shortageAlerts,
      });
      await api.student.updateProfile({
        language_preference: language,
        workspace_preferences: {
          reduced_motion: reducedMotion,
          compact_density: compactDensity,
          timetable_view: timetableView,
          default_academic_view: defaultAcademicView,
          preferred_report_format: reportFormat,
        },
      });
      if (typeof window !== 'undefined') {
        localStorage.setItem('sf_reduced_motion', String(reducedMotion));
        window.dispatchEvent(new Event('sf:preferences-updated'));
      }
      await refreshProfile();
      setMsg({ ok: true, text: 'Workspace preferences saved and applied.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Unable to save preferences.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Account Â· Workspace"
          title="Preferences & Settings"
          subtitle="Personalise accessibility motion, notification channels, timetable defaults, and export format preferences."
        />

        <Card className="mx-auto max-w-3xl p-6">
          <CardHeader icon={<SlidersHorizontal className="h-5 w-5 text-accent" />} title="Student Workspace Preferences" />
          <form onSubmit={handleSave} className="space-y-6">
            <div className="space-y-3">
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-mid">Accessibility & Motion</h4>
              <label className="flex items-center justify-between rounded-[6px] border border-edge bg-surface/50 p-4 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-hi">Reduce UI Animations</p>
                  <p className="text-[11px] text-mid">Disables page stagger and decorative transitions inside the Student Portal.</p>
                </div>
                <input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} className="h-4 w-4 accent-[#8F8BFF]" />
              </label>
              <label className="flex items-center justify-between rounded-[6px] border border-edge bg-surface/50 p-4 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-hi">Compact Workspace Density</p>
                  <p className="text-[11px] text-mid">Prefer higher information density across cards and history tables.</p>
                </div>
                <input type="checkbox" checked={compactDensity} onChange={(e) => setCompactDensity(e.target.checked)} className="h-4 w-4 accent-[#8F8BFF]" />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Language</label>
                <select value={language} onChange={(e) => setLanguage(e.target.value)} className="input-bytune w-full text-xs">
                  <option value="English">English</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Kannada">Kannada</option>
                  <option value="Tamil">Tamil</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Default Timetable</label>
                <select value={timetableView} onChange={(e) => setTimetableView(e.target.value as any)} className="input-bytune w-full text-xs">
                  <option value="day">Day Schedule</option>
                  <option value="week">Week Grid</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Default Report Format</label>
                <select value={reportFormat} onChange={(e) => setReportFormat(e.target.value as any)} className="input-bytune w-full text-xs">
                  <option value="csv">CSV</option>
                  <option value="excel">Excel (.xls)</option>
                  <option value="pdf">Printable HTML</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="font-mono text-[11px] uppercase tracking-wider text-mid">Notification Channels</h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="flex items-center justify-between rounded-[6px] border border-edge bg-surface/50 p-3 cursor-pointer">
                  <span className="text-xs text-hi">Email Alerts</span>
                  <input type="checkbox" checked={emailNotifs} onChange={(e) => setEmailNotifs(e.target.checked)} className="h-4 w-4 accent-[#8F8BFF]" />
                </label>
                <label className="flex items-center justify-between rounded-[6px] border border-edge bg-surface/50 p-3 cursor-pointer">
                  <span className="text-xs text-hi">Push Alerts</span>
                  <input type="checkbox" checked={pushNotifs} onChange={(e) => setPushNotifs(e.target.checked)} className="h-4 w-4 accent-[#8F8BFF]" />
                </label>
                <label className="flex items-center justify-between rounded-[6px] border border-edge bg-surface/50 p-3 cursor-pointer">
                  <span className="text-xs text-hi">Shortage Warnings</span>
                  <input type="checkbox" checked={shortageAlerts} onChange={(e) => setShortageAlerts(e.target.checked)} className="h-4 w-4 accent-[#8F8BFF]" />
                </label>
              </div>
            </div>

            {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-400' : 'text-red-300'}`}>{msg.text}</p>}

            <Button type="submit" loading={saving} className="w-full py-2.5 text-xs">
              <Save className="h-3.5 w-3.5" /> Save Preferences
            </Button>
          </form>
        </Card>
      </MotionPage>
    </DashboardLayout>
  );
}

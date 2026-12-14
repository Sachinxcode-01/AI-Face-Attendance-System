'use strict';

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const User = require('../../../models/User');
const AcademicEnrolment = require('../../../models/AcademicEnrolment');
const SubjectRegistration = require('../../../models/SubjectRegistration');
const SubjectOffering = require('../../../models/SubjectOffering');
const Subject = require('../../../models/Subject');
const SectionAssignment = require('../../../models/SectionAssignment');
const AcademicProgression = require('../../../models/AcademicProgression');
const ProgrammeCompletion = require('../../../models/ProgrammeCompletion');
const AcademicHold = require('../../../models/AcademicHold');
const FacultyTeachingAssignment = require('../../../models/FacultyTeachingAssignment');
const Timetable = require('../../../models/Timetable');
const Attendance = require('../../../models/Attendance');
const Session = require('../../../models/Session');
const Leave = require('../../../models/Leave');
const AttendanceDispute = require('../../../models/AttendanceDispute');
const GuardianRelationship = require('../../../models/GuardianRelationship');
const Announcement = require('../../../models/Announcement');
const Notification = require('../../../models/Notification');
const ReportJob = require('../../../models/ReportJob');
const SupportTicket = require('../../../models/SupportTicket');
const AttendanceAuditLog = require('../../../models/AttendanceAuditLog');
const reportInternalError = require('../../../utils/httpError');
const {
  getStudentAttendanceSummary,
  getStudentAttendanceHistory,
  getInstitutionPolicy,
  buildTimetableKeys,
  toDateKey,
} = require('../../../services/studentAttendanceService');
const { classifyAttendanceStatus, tallyRecords } = require('../../../services/attendanceCalculator');
const { createInvitation, syncLegacyUserLinks, invalidateParentCaches } = require('../../../services/guardianService');
const notificationService = require('../../../services/notificationService');
const { trackJob } = require('../../../utils/jobTracker');

const supportDocsDir = path.resolve(__dirname, '../../../../data/support_docs');
fs.mkdirSync(supportDocsDir, { recursive: true });
const supportUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function detectSupportExt(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf.slice(0, 4).toString('ascii') === '%PDF') return '.pdf';
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return '.jpg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return '.png';
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

function getIdSigningSecret() {
  return process.env.SECRET_KEY || process.env.JWT_SECRET || 'smartface_id_fallback';
}

function signDigitalIdToken(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', getIdSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyDigitalIdToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', getIdSigningSecret()).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || !parsed.exp || Date.now() > Number(parsed.exp)) return { expired: true, payload: parsed };
    return { expired: false, payload: parsed };
  } catch {
    return null;
  }
}

const HELP_ARTICLES = [
  {
    id: 'qr-checkin-guide',
    category: 'qr_scanner',
    title: 'How Dynamic QR Check-In Works',
    summary: 'Projector QR tokens rotate every 15–20 seconds and bind to the active classroom session.',
    steps: [
      'Open Mark Attendance from the sidebar or Quick Check-in.',
      'Select the active lecture session if multiple sessions are running.',
      'Point your camera at the classroom projector QR code or enter the rotating token manually.',
      'Wait for authoritative server confirmation and your SF-QR receipt ID before closing.',
    ],
  },
  {
    id: 'biometric-privacy',
    category: 'attendance',
    title: 'Biometric Face Verification & Privacy',
    summary: 'SmartFace converts face frames into encrypted 512-dimensional embeddings and never exposes raw templates.',
    steps: [
      'Ensure frontal lighting and remove obstructions like masks or sunglasses.',
      'If camera permission is denied, switch to QR Mode or ask faculty for roster verification.',
      'You can withdraw biometric consent and delete your template anytime under Security & Devices or Profile.',
    ],
  },
  {
    id: 'leave-policy-impact',
    category: 'attendance',
    title: 'How Approved Leave Affects Attendance',
    summary: 'Approved leave is tracked separately and does not automatically convert to Present unless configured by institutional policy.',
    steps: [
      'Check your institution attendance policy banner on the Apply Leave page.',
      'Preview affected timetable lectures before submitting a leave request.',
      'Upload medical or institutional supporting documents (PDF/JPG/PNG/WebP up to 5MB).',
    ],
  },
  {
    id: 'correction-requests',
    category: 'attendance',
    title: 'Requesting an Attendance Correction',
    summary: 'Students cannot edit attendance directly; disputes go through faculty/admin review with full audit trails.',
    steps: [
      'Open Attendance History or Correction Requests.',
      'Select the session and choose the reason category and requested status.',
      'Attach supporting evidence if applicable and track reviewer remarks in real time.',
    ],
  },
  {
    id: 'timetable-sync',
    category: 'timetable',
    title: 'Timetable Updates & Calendar Export',
    summary: 'Published institutional schedules, cancellations, and substitute faculty updates sync automatically.',
    steps: [
      'Only published timetable entries appear in the Student Portal.',
      'Use Export .ICS on Timetable to subscribe in Google Calendar or Apple Calendar.',
    ],
  },
  {
    id: 'guardian-consent',
    category: 'account',
    title: 'Managing Guardian Access & Permissions',
    summary: 'Control which linked guardians can view attendance, timetable, leaves, or download reports.',
    steps: [
      'Generate a single-use invitation code in Guardian Management to link a parent or guardian.',
      'Approve or reject incoming link requests and adjust granular permission toggles.',
      'Revoking access immediately blocks Parent Portal, report downloads, and Nexa ward queries.',
    ],
  },
];

// ─── GET /api/v1/student/subjects ──────────────────────────────────
router.get('/subjects', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const [user, summary] = await Promise.all([
      User.findOne({ email }, '_id email college_id department course semester section academic_year').lean(),
      getStudentAttendanceSummary(email),
    ]);
    if (!user || !summary) return res.status(404).json({ detail: 'Student not found.' });

    const activeEnr = await AcademicEnrolment.findOne({ student_user_id: user._id, status: 'active' }).lean();
    const regs = activeEnr
      ? await SubjectRegistration.find({ enrolment_id: activeEnr._id, status: 'active' }).lean()
      : [];

    const offeringIds = regs.map((r) => r.subject_offering_id).filter(Boolean);
    const offerings = offeringIds.length
      ? await SubjectOffering.find({ _id: { $in: offeringIds } }).lean()
      : [];
    const offeringById = new Map(offerings.map((o) => [o._id.toString(), o]));

    const subjectIds = [...new Set([
      ...regs.map((r) => r.subject_id).filter(Boolean),
      ...offerings.map((o) => o.subject_id).filter(Boolean),
    ])];
    const subjectDocs = subjectIds.length ? await Subject.find({ _id: { $in: subjectIds } }).lean() : [];
    const subjectDocById = new Map(subjectDocs.map((s) => [s._id.toString(), s]));

    const keys = buildTimetableKeys(user);
    const ttPublish = { $or: [{ status: 'published' }, { status: { $exists: false } }, { status: null }, { status: '' }] };
    const ttTenant = user.college_id ? { college_id: { $in: [String(user.college_id), '', null] } } : {};
    const ttSlots = await Timetable.find({
      user_id: { $in: keys.length ? keys : [email.toUpperCase()] },
      ...ttPublish,
      ...ttTenant,
    }).lean();

    const facultyEmails = [...new Set([
      ...offerings.map((o) => o.teacher_email).filter(Boolean),
      ...ttSlots.map((s) => s.teacher_email).filter(Boolean),
    ].map((e) => e.toLowerCase()))];
    const facultyDocs = facultyEmails.length
      ? await User.find({ email: { $in: facultyEmails } }, 'email full_name').lean()
      : [];
    const facultyNameMap = new Map(facultyDocs.map((f) => [f.email.toLowerCase(), f.full_name]));

    const summaryByName = new Map((summary.subjects || []).map((s) => [s.subject.toLowerCase(), s]));
    const seenNames = new Set();
    const result = [];

    for (const reg of regs) {
      const off = reg.subject_offering_id ? offeringById.get(reg.subject_offering_id.toString()) : null;
      const subDoc = reg.subject_id
        ? subjectDocById.get(reg.subject_id.toString())
        : (off?.subject_id ? subjectDocById.get(off.subject_id.toString()) : null);
      const name = reg.subject_name || subDoc?.name || 'Subject';
      const code = reg.subject_code || subDoc?.code || '';
      seenNames.add(name.toLowerCase());
      const att = summaryByName.get(name.toLowerCase());
      const slots = ttSlots.filter((s) => s.subject && s.subject.toLowerCase() === name.toLowerCase());
      const facEmail = off?.teacher_email || slots[0]?.teacher_email || null;
      const facName = (facEmail && facultyNameMap.get(facEmail.toLowerCase())) || att?.faculty_name || slots[0]?.faculty_name || facEmail || 'Assigned Faculty';

      result.push({
        id: reg._id.toString(),
        offering_id: off?._id?.toString() || null,
        subject_name: name,
        subject_code: code,
        subject_type: subDoc?.subject_type || reg.registration_category || 'core',
        credits: subDoc?.credits ?? null,
        faculty_name: facName,
        faculty_email: facEmail,
        semester: summary.policy.currentSemester,
        threshold: off?.attendance_threshold ?? summary.policy.minPercentage,
        attended: att?.attended ?? 0,
        conducted: att?.conducted ?? 0,
        missed: att?.missed ?? 0,
        late: att?.late ?? 0,
        excused: att?.excused ?? 0,
        percentage: att?.percentage ?? 0,
        has_records: Boolean(att?.has_records),
        eligible: att ? att.eligible : true,
        classes_needed: att?.classes_needed ?? 0,
        allowable_absences: att?.allowable_absences ?? 0,
        achievable_before_semester_end: att?.achievable_before_semester_end ?? true,
        estimated_recovery_date: att?.estimated_recovery_date ?? null,
        status_note: att?.status_note || 'No classes conducted yet.',
        scheduled_slots: slots.map((sl) => ({ id: sl._id.toString(), day: sl.day, time: sl.time, room: sl.room || 'TBA', session_type: sl.session_type || 'lecture' })),
        color: att?.color || '#8F8BFF',
      });
    }

    // Include any subjects observed in attendance or timetable not yet in formal SubjectRegistration
    for (const att of summary.subjects || []) {
      if (seenNames.has(att.subject.toLowerCase())) continue;
      seenNames.add(att.subject.toLowerCase());
      const slots = ttSlots.filter((s) => s.subject && s.subject.toLowerCase() === att.subject.toLowerCase());
      result.push({
        id: `att_${att.subject.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        offering_id: null,
        subject_name: att.subject,
        subject_code: att.subject_code || slots[0]?.subject_code || '',
        subject_type: slots[0]?.session_type || 'core',
        credits: null,
        faculty_name: att.faculty_name || slots[0]?.faculty_name || 'Faculty',
        faculty_email: slots[0]?.teacher_email || null,
        semester: summary.policy.currentSemester,
        threshold: summary.policy.minPercentage,
        attended: att.attended,
        conducted: att.conducted,
        missed: att.missed,
        late: att.late,
        excused: att.excused,
        percentage: att.percentage,
        has_records: att.has_records,
        eligible: att.eligible,
        classes_needed: att.classes_needed,
        allowable_absences: att.allowable_absences,
        achievable_before_semester_end: att.achievable_before_semester_end ?? true,
        estimated_recovery_date: att.estimated_recovery_date ?? null,
        status_note: att.status_note,
        scheduled_slots: slots.map((sl) => ({ id: sl._id.toString(), day: sl.day, time: sl.time, room: sl.room || 'TBA', session_type: sl.session_type || 'lecture' })),
        color: att.color,
      });
    }

    for (const sl of ttSlots) {
      if (!sl.subject || seenNames.has(sl.subject.toLowerCase())) continue;
      seenNames.add(sl.subject.toLowerCase());
      const slots = ttSlots.filter((x) => x.subject && x.subject.toLowerCase() === sl.subject.toLowerCase());
      result.push({
        id: `tt_${sl.subject.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        offering_id: null,
        subject_name: sl.subject,
        subject_code: sl.subject_code || '',
        subject_type: sl.session_type || 'core',
        credits: null,
        faculty_name: sl.faculty_name || (sl.teacher_email && facultyNameMap.get(sl.teacher_email.toLowerCase())) || sl.teacher_email || 'Faculty',
        faculty_email: sl.teacher_email || null,
        semester: summary.policy.currentSemester,
        threshold: summary.policy.minPercentage,
        attended: 0,
        conducted: 0,
        missed: 0,
        late: 0,
        excused: 0,
        percentage: 0,
        has_records: false,
        eligible: true,
        classes_needed: 0,
        allowable_absences: 0,
        achievable_before_semester_end: true,
        estimated_recovery_date: null,
        status_note: 'Scheduled — no conducted sessions logged yet.',
        scheduled_slots: slots.map((x) => ({ id: x._id.toString(), day: x.day, time: x.time, room: x.room || 'TBA', session_type: x.session_type || 'lecture' })),
        color: '#6FD8FF',
      });
    }

    res.json({
      success: true,
      data: {
        subjects: result,
        policy: summary.policy,
        semester: summary.policy.currentSemester,
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Subjects');
  }
});

// ─── GET /api/v1/student/academic-history ──────────────────────────
router.get('/academic-history', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne(
      { email },
      '_id email full_name college college_id department course semester section academic_year student_id roll_number usn'
    ).lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });

    const policy = await getInstitutionPolicy(user);
    const [enrolments, registrations, sectionAssignments, progressions, completion, attendanceDocs] = await Promise.all([
      AcademicEnrolment.find({ student_user_id: user._id }).sort({ semester_number: -1, created_at: -1 }).lean(),
      SubjectRegistration.find({ student_user_id: user._id }).lean(),
      SectionAssignment.find({ student_user_id: user._id }).sort({ effective_from: -1 }).lean(),
      AcademicProgression.find({ student_user_id: user._id }).sort({ created_at: -1 }).lean(),
      ProgrammeCompletion.findOne({ student_user_id: user._id }).lean(),
      Attendance.find({ student_email: email }).lean(),
    ]);

    const regsByEnr = new Map();
    for (const r of registrations) {
      const k = r.enrolment_id?.toString() || 'unknown';
      if (!regsByEnr.has(k)) regsByEnr.set(k, []);
      regsByEnr.get(k).push({
        id: r._id.toString(),
        subject_name: r.subject_name,
        subject_code: r.subject_code || '',
        category: r.registration_category || 'core',
        status: r.status,
      });
    }

    // Group attendance by semester label
    const attBySemester = new Map();
    for (const a of attendanceDocs) {
      const semKey = String(a.semester || policy.currentSemester || 'Current');
      if (!attBySemester.has(semKey)) attBySemester.set(semKey, []);
      attBySemester.get(semKey).push(a);
    }

    const semesterSummaries = [];
    for (const [sem, recs] of attBySemester.entries()) {
      const t = tallyRecords(recs, policy);
      semesterSummaries.push({
        semester: sem,
        attended: t.attended,
        conducted: t.conducted,
        missed: t.missed,
        late: t.late,
        excused: t.excused,
        percentage: t.percentage ?? 0,
      });
    }

    res.json({
      success: true,
      data: {
        student: {
          full_name: user.full_name,
          email: user.email,
          student_id: user.student_id || user.roll_number || user.usn || null,
          department: user.department || null,
          programme: user.course || null,
          current_semester: user.semester || policy.currentSemester,
          current_section: user.section || null,
          academic_year: user.academic_year || policy.academicYear,
        },
        enrolments: enrolments.map((e) => ({
          id: e._id.toString(),
          semester_number: e.semester_number,
          academic_year: e.academic_year,
          enrolment_type: e.enrolment_type,
          status: e.status,
          roll_number: e.roll_number || user.roll_number || null,
          start_date: e.start_date,
          end_date: e.end_date,
          subjects: regsByEnr.get(e._id.toString()) || [],
        })),
        section_history: sectionAssignments.map((sa) => ({
          id: sa._id.toString(),
          section_name: sa.section_name,
          roll_number: sa.roll_number,
          effective_from: sa.effective_from,
          effective_to: sa.effective_to,
          reason: sa.assignment_reason,
          status: sa.status,
        })),
        progressions: progressions.map((p) => ({
          id: p._id.toString(),
          progression_type: p.progression_type,
          from_semester: p.from_semester,
          to_semester: p.to_semester,
          target_academic_year: p.target_academic_year,
          status: p.status,
          executed_at: p.executed_at || p.created_at,
        })),
        attendance_by_semester: semesterSummaries,
        completion: completion
          ? {
              status: completion.status,
              completion_date: completion.completion_date,
              graduation_recorded: Boolean(completion.graduation_recorded),
              graduation_date: completion.graduation_date,
            }
          : null,
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:AcademicHistory');
  }
});

// ─── GET /api/v1/student/streaks ───────────────────────────────────
router.get('/streaks', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }, 'college_id college').lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });

    const policy = await getInstitutionPolicy(user);
    const records = await Attendance.find({ student_email: email }).sort({ timestamp: 1 }).lean();

    const presentDateSet = new Set();
    for (const r of records) {
      const cls = classifyAttendanceStatus(r.status, policy);
      if (cls.conducted && cls.attended && r.timestamp) {
        const k = toDateKey(r.timestamp);
        if (k) presentDateSet.add(k);
      }
    }

    const sortedDates = [...presentDateSet].sort();
    let longestStreak = 0;
    let run = 0;
    let prevDate = null;
    for (const iso of sortedDates) {
      const cur = new Date(`${iso}T00:00:00.000Z`);
      if (!prevDate) {
        run = 1;
      } else {
        // Count gap days; weekends (Sat/Sun) do not break consecutive academic attendance streaks
        let gapWorkingDays = 0;
        const probe = new Date(prevDate);
        probe.setUTCDate(probe.getUTCDate() + 1);
        while (probe < cur) {
          const dow = probe.getUTCDay();
          if (dow !== 0 && dow !== 6) gapWorkingDays++;
          probe.setUTCDate(probe.getUTCDate() + 1);
        }
        run = gapWorkingDays === 0 ? run + 1 : 1;
      }
      if (run > longestStreak) longestStreak = run;
      prevDate = cur;
    }

    const summary = await getStudentAttendanceSummary(email);
    const currentStreak = summary?.streak ?? 0;
    longestStreak = Math.max(longestStreak, currentStreak);

    const milestoneTargets = [
      { id: 'm3', days: 3, title: '3-Day Momentum', description: 'Attended 3 consecutive active class days' },
      { id: 'm7', days: 7, title: 'Weekly Consistency', description: 'Maintained a full 7-day class streak' },
      { id: 'm14', days: 14, title: 'Fortnight Focus', description: 'Two consecutive weeks of verified check-ins' },
      { id: 'm30', days: 30, title: 'Monthly Scholar', description: '30 days of unbroken academic presence' },
      { id: 'm60', days: 60, title: 'Semester Pace-Setter', description: '60 days of sustained attendance excellence' },
      { id: 'm100', days: 100, title: 'Centurion Record', description: '100 consecutive active attendance days' },
    ];

    const milestones = milestoneTargets.map((m) => ({
      ...m,
      unlocked: longestStreak >= m.days,
      progress: Math.min(100, Math.round((Math.max(currentStreak, longestStreak) / m.days) * 100)),
    }));
    const nextMilestone = milestones.find((m) => !m.unlocked) || null;

    res.json({
      success: true,
      data: {
        current_streak: currentStreak,
        longest_streak: longestStreak,
        total_present_days: presentDateSet.size,
        recent_active_dates: sortedDates.slice(-30).reverse(),
        milestones,
        next_milestone: nextMilestone,
        policy_notes: [
          'Weekends (Saturday & Sunday) and published holidays do not reset your attendance streak.',
          'Cancelled lectures and days without scheduled classes never penalize your streak.',
          'Approved medical or institutional leaves are tracked separately and do not trigger punitive rankings.',
        ],
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Streaks');
  }
});

// ─── GET /api/v1/student/digital-id/verify ─────────────────────────
router.get('/digital-id/verify', async (req, res) => {
  try {
    const token = String(req.query.token || '').trim();
    const verified = verifyDigitalIdToken(token);
    if (!verified) {
      return res.status(400).json({ success: false, valid: false, detail: 'Invalid digital ID verification token.' });
    }
    if (verified.expired) {
      return res.status(410).json({ success: false, valid: false, detail: 'Digital ID QR code expired. Refresh the card to generate a new verification code.' });
    }
    const targetUser = await User.findById(
      verified.payload.sub,
      'full_name student_id roll_number usn college department course semester account_status'
    ).lean().catch(() => null);
    if (!targetUser) {
      return res.status(404).json({ success: false, valid: false, detail: 'Identity record not found.' });
    }
    res.json({
      success: true,
      valid: targetUser.account_status === 'active',
      verified_at: new Date().toISOString(),
      status: targetUser.account_status || 'active',
      institution: targetUser.college || 'SmartFace Campus',
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:DigitalIdVerify');
  }
});

// ─── Guardians Management (Student-Scoped) ─────────────────────────
router.get('/guardians', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const rels = await GuardianRelationship.find({ student_email: email }).sort({ updated_at: -1 }).lean();
    const parentEmails = [...new Set(rels.map((r) => r.parent_email))];
    const parents = parentEmails.length
      ? await User.find({ email: { $in: parentEmails } }, 'email full_name phone').lean()
      : [];
    const pMap = new Map(parents.map((p) => [p.email.toLowerCase(), p]));

    res.json({
      success: true,
      data: {
        relationships: rels.map((r) => {
          const p = pMap.get(r.parent_email.toLowerCase());
          return {
            id: r._id.toString(),
            parent_email: r.parent_email,
            parent_name: p?.full_name || r.parent_email.split('@')[0],
            relationship_type: r.relationship_type,
            status: r.status,
            verification_method: r.verification_method,
            consent_granted: Boolean(r.consent_granted),
            permissions: r.permissions || {},
            approved_at: r.approved_at || null,
            revoked_at: r.revoked_at || null,
            revocation_reason: r.revocation_reason || null,
            audit_trail: Array.isArray(r.audit_trail) ? r.audit_trail.slice(-10) : [],
            created_at: r.created_at,
          };
        }),
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Guardians');
  }
});

router.post('/guardians/invite', async (req, res) => {
  try {
    const relType = ['father', 'mother', 'legal_guardian', 'authorized_guardian'].includes(req.body?.relationship_type)
      ? req.body.relationship_type
      : 'legal_guardian';
    const inv = await createInvitation({
      studentEmail: req.userEmail.toLowerCase(),
      createdBy: req.userEmail.toLowerCase(),
      createdByRole: 'student',
      intendedParentEmail: req.body?.intended_parent_email,
      relationshipType: relType,
      ttlHours: 72,
    });
    res.status(201).json({ success: true, data: inv });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ detail: error.message });
    reportInternalError(res, error, 'StudentV1:GuardianInvite');
  }
});

router.post('/guardians/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid relationship ID.' });
    const rel = await GuardianRelationship.findOne({ _id: id, student_email: req.userEmail.toLowerCase() });
    if (!rel) return res.status(404).json({ detail: 'Guardian request not found.' });

    const now = new Date();
    rel.status = 'active';
    rel.consent_granted = true;
    rel.consent_granted_at = now;
    rel.consent_granted_by = req.userEmail.toLowerCase();
    rel.approved_by = req.userEmail.toLowerCase();
    rel.approved_at = now;
    rel.updated_at = now;
    rel.audit_trail.push({ action: 'student_approved', actor: req.userEmail.toLowerCase(), role: 'student', note: 'Approved by student', timestamp: now });
    await rel.save();

    const student = await User.findOne({ email: rel.student_email }, 'email full_name student_id roll_number').lean();
    if (student) await syncLegacyUserLinks(rel.parent_email, student, true);
    invalidateParentCaches(rel.parent_email, rel.student_email);
    res.json({ success: true, status: 'active' });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:GuardianApprove');
  }
});

router.post('/guardians/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid relationship ID.' });
    const rel = await GuardianRelationship.findOne({ _id: id, student_email: req.userEmail.toLowerCase() });
    if (!rel) return res.status(404).json({ detail: 'Guardian request not found.' });
    const now = new Date();
    rel.status = 'rejected';
    rel.updated_at = now;
    rel.audit_trail.push({ action: 'student_rejected', actor: req.userEmail.toLowerCase(), role: 'student', note: 'Rejected by student', timestamp: now });
    await rel.save();
    invalidateParentCaches(rel.parent_email, rel.student_email);
    res.json({ success: true, status: 'rejected' });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:GuardianReject');
  }
});

router.patch('/guardians/:id/permissions', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid relationship ID.' });
    const rel = await GuardianRelationship.findOne({ _id: id, student_email: req.userEmail.toLowerCase() });
    if (!rel) return res.status(404).json({ detail: 'Guardian relationship not found.' });

    const allowedKeys = ['view_attendance', 'view_timetable', 'view_leaves', 'submit_leave', 'submit_dispute', 'download_reports', 'use_nexa'];
    const updates = req.body?.permissions || {};
    for (const k of allowedKeys) {
      if (updates[k] !== undefined) {
        rel.permissions[k] = Boolean(updates[k]);
      }
    }
    rel.updated_at = new Date();
    rel.audit_trail.push({ action: 'permissions_updated', actor: req.userEmail.toLowerCase(), role: 'student', note: 'Guardian permissions updated', timestamp: new Date() });
    await rel.save();
    invalidateParentCaches(rel.parent_email, rel.student_email);
    res.json({ success: true, permissions: rel.permissions });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:GuardianPermissions');
  }
});

router.post('/guardians/:id/revoke', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid relationship ID.' });
    const rel = await GuardianRelationship.findOne({ _id: id, student_email: req.userEmail.toLowerCase() });
    if (!rel) return res.status(404).json({ detail: 'Guardian relationship not found.' });

    const reason = typeof req.body?.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim().slice(0, 300) : 'Revoked by student';
    const now = new Date();
    rel.status = 'revoked';
    rel.revoked_by = req.userEmail.toLowerCase();
    rel.revoked_at = now;
    rel.revocation_reason = reason;
    rel.updated_at = now;
    rel.audit_trail.push({ action: 'revoked', actor: req.userEmail.toLowerCase(), role: 'student', note: reason, timestamp: now });
    await rel.save();

    await syncLegacyUserLinks(rel.parent_email, { email: rel.student_email }, false);
    invalidateParentCaches(rel.parent_email, rel.student_email);
    trackJob(notificationService.sendRealTime(rel.parent_email, {
      event: 'guardian_relationship_revoked',
      student_email: rel.student_email,
      revoked_at: now.toISOString(),
    }));
    res.json({ success: true, status: 'revoked' });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:GuardianRevoke');
  }
});

// ─── GET /api/v1/student/announcements ─────────────────────────────
router.get('/announcements', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }, 'college_id college department course semester section').lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });

    const now = new Date();
    const annFilter = {
      status: 'published',
      target_role: { $in: ['all', 'student'] },
      $or: [{ expires_at: null }, { expires_at: { $exists: false } }, { expires_at: { $gt: now } }],
      ...(user.college_id ? { college_id: { $in: [String(user.college_id), null, ''] } } : {}),
    };

    const [pubAnns, notifAnns] = await Promise.all([
      Announcement.find(annFilter).sort({ pinned: -1, published_at: -1, created_at: -1 }).limit(80).lean(),
      Notification.find({ user_id: email, type: { $in: ['announcement', 'exam', 'holiday', 'policy'] }, archived: { $ne: true } })
        .sort({ created_at: -1 })
        .limit(80)
        .lean(),
    ]);

    const matchesAudience = (a) => {
      if (a.department && user.department && a.department.toLowerCase() !== user.department.toLowerCase()) return false;
      if (a.target_course && user.course && a.target_course.toLowerCase() !== user.course.toLowerCase()) return false;
      if (a.target_semester && user.semester && String(a.target_semester).toLowerCase() !== String(user.semester).toLowerCase()) return false;
      if (a.target_section && user.section && a.target_section.toLowerCase() !== user.section.toLowerCase()) return false;
      return true;
    };

    const combined = [];
    const seenTitles = new Set();

    for (const a of pubAnns.filter(matchesAudience)) {
      const key = `${a.title}:${new Date(a.created_at).toISOString().slice(0, 10)}`;
      seenTitles.add(key);
      combined.push({
        id: a._id.toString(),
        title: a.title,
        message: a.message,
        category: a.category || 'general',
        priority: a.priority || 'Normal',
        target_scope: a.target_scope || 'institution',
        pinned: Boolean(a.pinned),
        sender: a.author_name || a.author_email || 'Administration',
        attachments: Array.isArray(a.attachments) ? a.attachments : [],
        created_at: a.published_at || a.created_at,
        expires_at: a.expires_at || null,
      });
    }

    for (const n of notifAnns) {
      const key = `${n.title}:${new Date(n.created_at).toISOString().slice(0, 10)}`;
      if (seenTitles.has(key)) continue;
      combined.push({
        id: n._id.toString(),
        title: n.title,
        message: n.message,
        category: n.type || 'announcement',
        priority: n.priority || 'Info',
        target_scope: n.extra_data?.filter_department ? 'department' : 'institution',
        pinned: Boolean(n.extra_data?.pinned),
        sender: n.extra_data?.sender || 'Administration',
        attachments: n.extra_data?.attachment_url ? [{ name: 'Attachment', url: n.extra_data.attachment_url }] : [],
        created_at: n.created_at,
        expires_at: n.extra_data?.expires_at || null,
      });
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.toLowerCase() : 'all';
    let filtered = combined;
    if (category && category !== 'all') {
      filtered = filtered.filter((a) => String(a.category || '').toLowerCase() === category);
    }
    if (search) {
      filtered = filtered.filter((a) => a.title.toLowerCase().includes(search) || a.message.toLowerCase().includes(search));
    }
    filtered.sort((a, b) => Number(b.pinned) - Number(a.pinned) || new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    res.json({ success: true, data: { announcements: filtered }, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Announcements');
  }
});

// ─── Student-Scoped Reports Centre ─────────────────────────────────
function csvEscapeCell(val) {
  let s = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

router.get('/reports/jobs', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const jobs = await ReportJob.find({ requested_by: email })
      .sort({ created_at: -1 })
      .limit(40)
      .select('category format filters status record_count summary error_message completed_at created_at')
      .lean();
    res.json({
      success: true,
      data: { jobs: jobs.map((j) => ({ ...j, id: j._id.toString(), _id: undefined })) },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:ReportJobs');
  }
});

router.post('/reports/jobs', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }, 'college_id college full_name').lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });

    const reportKind = String(req.body?.report_type || 'overall').toLowerCase();
    const format = ['csv', 'excel', 'html', 'json'].includes(String(req.body?.format || '').toLowerCase())
      ? String(req.body.format).toLowerCase()
      : 'csv';
    const filters = typeof req.body?.filters === 'object' && req.body.filters ? req.body.filters : {};

    let category = 'student_attendance';
    let headers = [];
    let rows = [];
    let summary = {};

    if (reportKind === 'leave_history') {
      category = 'approved_leave';
      const leaves = await Leave.find({ user_id: email }).sort({ created_at: -1 }).limit(200).lean();
      headers = ['Category', 'Start Date', 'End Date', 'Days', 'Status', 'Remarks', 'Created At'];
      rows = leaves.map((l) => [
        l.category || 'Academic',
        l.start_date,
        l.end_date,
        l.duration_days || 1,
        l.status,
        l.remarks || '-',
        l.created_at ? new Date(l.created_at).toISOString().slice(0, 10) : '-',
      ]);
      summary = { total_requests: leaves.length, approved: leaves.filter((l) => l.status === 'Approved').length };
    } else if (reportKind === 'correction_history') {
      category = 'attendance_disputes';
      const disputes = await AttendanceDispute.find({ student_email: email }).sort({ created_at: -1 }).limit(200).lean();
      headers = ['Subject', 'Session ID', 'Category', 'Requested Status', 'Status', 'Remarks', 'Submitted'];
      rows = disputes.map((d) => [
        d.subject || 'Class Session',
        d.session_id,
        d.reason_category,
        d.requested_status,
        d.status,
        d.remarks || '-',
        d.created_at ? new Date(d.created_at).toISOString().slice(0, 10) : '-',
      ]);
      summary = { total_disputes: disputes.length, approved: disputes.filter((d) => d.status === 'Approved').length };
    } else {
      if (reportKind === 'subject') category = 'subject_attendance';
      else if (reportKind === 'semester' || reportKind === 'historical') category = 'semester_attendance';

      const [sum, hist] = await Promise.all([
        getStudentAttendanceSummary(email),
        getStudentAttendanceHistory(email, { ...filters, limit: 200, page: 1 }),
      ]);
      if (!sum || !hist) return res.status(404).json({ detail: 'Attendance records unavailable.' });
      headers = ['Date', 'Time', 'Subject', 'Code', 'Faculty', 'Room', 'Method', 'Status', 'Correction', 'Ref ID'];
      rows = hist.records.map((r) => [
        r.date, r.time, r.subject, r.subject_code || '-', r.faculty_name || '-',
        r.room || '-', r.verified_by, r.status, r.correction_status || '-', r.receipt_id,
      ]);
      summary = {
        overall_percentage: sum.overall_attendance,
        attended: sum.total_present,
        conducted: sum.total_conducted,
        report_kind: reportKind,
      };
    }

    const job = await ReportJob.create({
      college_id: String(user.college_id || user.college || 'GLOBAL'),
      requested_by: email,
      category,
      format,
      filters: { ...filters, report_type: reportKind },
      status: 'completed',
      record_count: rows.length,
      headers,
      rows,
      summary,
      completed_at: new Date(),
    });

    res.status(201).json({
      success: true,
      data: {
        job: {
          id: job._id.toString(),
          category: job.category,
          format: job.format,
          filters: job.filters,
          status: job.status,
          record_count: job.record_count,
          summary: job.summary,
          created_at: job.created_at,
          completed_at: job.completed_at,
        },
      },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:CreateReportJob');
  }
});

router.get('/reports/jobs/:id/download', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid report job ID.' });
    const job = await ReportJob.findOne({ _id: id, requested_by: req.userEmail.toLowerCase() }).lean();
    if (!job) return res.status(404).json({ detail: 'Report not found.' });

    const fmt = String(req.query.format || job.format || 'csv').toLowerCase();
    const baseName = `smartface_${job.filters?.report_type || job.category}_${id.slice(-6)}`;

    if (fmt === 'json') {
      return res.json({ id: job._id.toString(), category: job.category, summary: job.summary, headers: job.headers, rows: job.rows });
    }
    if (fmt === 'html') {
      const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const headHtml = (job.headers || []).map((h) => `<th>${esc(h)}</th>`).join('');
      const bodyHtml = (job.rows || []).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
      res.set('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename=${baseName}.html`);
      return res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(baseName)}</title><style>body{font-family:Inter,Arial,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ddd;padding:6px 8px;font-size:12px;text-align:left}th{background:#f4f4f6}</style></head><body><h1>SmartFace Student Report</h1><p>Generated: ${new Date().toISOString()} · Records: ${job.record_count}</p><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></body></html>`);
    }

    const sep = fmt === 'excel' ? '\t' : ',';
    const ext = fmt === 'excel' ? 'xls' : 'csv';
    const mime = fmt === 'excel' ? 'application/vnd.ms-excel' : 'text/csv';
    res.setHeader('Content-Disposition', `attachment; filename=${baseName}.${ext}`);
    res.set('Content-Type', mime);
    const lines = [(job.headers || []).map(csvEscapeCell).join(sep)];
    for (const row of job.rows || []) {
      lines.push(row.map(csvEscapeCell).join(sep));
    }
    res.send(lines.join('\n'));
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:DownloadReportJob');
  }
});

router.delete('/reports/jobs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid report job ID.' });
    const deleted = await ReportJob.findOneAndDelete({ _id: id, requested_by: req.userEmail.toLowerCase() }).lean();
    if (!deleted) return res.status(404).json({ detail: 'Report not found.' });
    res.json({ success: true, deleted: true });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:DeleteReportJob');
  }
});

// ─── Student Help & Support Centre ─────────────────────────────────
router.get('/support/articles', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const cat = String(req.query.category || 'all').toLowerCase();
  const filtered = HELP_ARTICLES.filter((a) => {
    if (cat !== 'all' && a.category !== cat) return false;
    if (!q) return true;
    return a.title.toLowerCase().includes(q) || a.summary.toLowerCase().includes(q) || a.steps.some((s) => s.toLowerCase().includes(q));
  });
  res.json({ success: true, data: { articles: filtered } });
});

router.post('/support/upload', supportUpload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ detail: 'Attachment file is required (PDF, JPEG, PNG, WebP, max 5MB).' });
    }
    const ext = detectSupportExt(req.file.buffer);
    if (!ext) {
      return res.status(400).json({ detail: 'Unsupported attachment format. Allowed: PDF, JPEG, PNG, WebP.' });
    }
    const filename = `support_${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(path.join(supportDocsDir, filename), req.file.buffer);
    res.status(201).json({
      success: true,
      attachment_url: `/api/v1/student/support/attachments/${filename}`,
      attachment_name: path.basename(req.file.originalname || filename).slice(0, 120),
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:SupportUpload');
  }
});

router.get('/support/attachments/:filename', async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename || '');
    if (!/^support_[a-f0-9-]+\.(pdf|jpg|png|webp)$/i.test(safeName)) {
      return res.status(400).json({ detail: 'Invalid attachment reference.' });
    }
    const attUrl = `/api/v1/student/support/attachments/${safeName}`;
    const ticket = await SupportTicket.findOne({ attachment_url: attUrl, student_email: req.userEmail.toLowerCase() }).lean();
    if (!ticket) return res.status(403).json({ detail: 'Forbidden: attachment access denied.' });
    const fullPath = path.join(supportDocsDir, safeName);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ detail: 'Attachment not found.' });
    res.sendFile(fullPath);
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:SupportAttachment');
  }
});

router.get('/support/tickets', async (req, res) => {
  try {
    const tickets = await SupportTicket.find({ student_email: req.userEmail.toLowerCase() })
      .sort({ updated_at: -1 })
      .limit(50)
      .lean();
    res.json({
      success: true,
      data: { tickets: tickets.map((t) => ({ ...t, id: t._id.toString(), _id: undefined })) },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:SupportTickets');
  }
});

router.post('/support/tickets', async (req, res) => {
  try {
    const { category, subject, description, attachment_url, attachment_name } = req.body || {};
    if (typeof subject !== 'string' || subject.trim().length < 3 || typeof description !== 'string' || description.trim().length < 10) {
      return res.status(400).json({ detail: 'Subject (min 3 chars) and detailed description (min 10 chars) are required.' });
    }
    const allowedCats = new Set(['account', 'attendance', 'qr_scanner', 'timetable', 'profile', 'academic_assignment', 'technical']);
    const cleanCat = allowedCats.has(category) ? category : 'technical';
    const safeAtt = typeof attachment_url === 'string' && attachment_url.startsWith('/api/v1/student/support/attachments/')
      ? attachment_url
      : null;

    const ticket = await SupportTicket.create({
      student_email: req.userEmail.toLowerCase(),
      college_id: req.userCollegeId || undefined,
      category: cleanCat,
      subject: subject.trim().slice(0, 160),
      description: description.trim().slice(0, 2000),
      attachment_url: safeAtt,
      attachment_name: safeAtt && typeof attachment_name === 'string' ? attachment_name.slice(0, 120) : null,
      status: 'open',
      messages: [{
        sender_email: req.userEmail.toLowerCase(),
        sender_role: 'student',
        body: description.trim().slice(0, 2000),
      }],
    });
    res.status(201).json({ success: true, data: { ticket: { ...ticket.toObject(), id: ticket._id.toString() } } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:CreateSupportTicket');
  }
});

router.post('/support/tickets/:id/messages', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid ticket ID.' });
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (body.length < 2) return res.status(400).json({ detail: 'Follow-up message is required.' });

    const ticket = await SupportTicket.findOne({ _id: id, student_email: req.userEmail.toLowerCase() });
    if (!ticket) return res.status(404).json({ detail: 'Support ticket not found.' });
    if (ticket.status === 'closed') return res.status(400).json({ detail: 'Cannot add messages to a closed ticket.' });

    ticket.messages.push({ sender_email: req.userEmail.toLowerCase(), sender_role: 'student', body: body.slice(0, 2000) });
    await ticket.save();
    res.json({ success: true, data: { ticket: { ...ticket.toObject(), id: ticket._id.toString() } } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:SupportMessage');
  }
});

router.patch('/support/tickets/:id/close', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid ticket ID.' });
    const ticket = await SupportTicket.findOneAndUpdate(
      { _id: id, student_email: req.userEmail.toLowerCase(), status: { $ne: 'closed' } },
      { $set: { status: 'closed', closed_at: new Date() } },
      { new: true }
    ).lean();
    if (!ticket) return res.status(404).json({ detail: 'Open support ticket not found.' });
    res.json({ success: true, data: { ticket: { ...ticket, id: ticket._id.toString() } } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:CloseSupportTicket');
  }
});

// ─── GET /api/v1/student/security-activity ─────────────────────────
router.get('/security-activity', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const events = await AttendanceAuditLog.find({ actor_email: email })
      .sort({ timestamp: -1 })
      .limit(30)
      .select('action target_resource details ip_address timestamp')
      .lean();
    res.json({
      success: true,
      data: {
        events: events.map((e) => ({
          id: e._id.toString(),
          action: e.action,
          target_resource: e.target_resource || null,
          ip_address: e.ip_address || null,
          timestamp: e.timestamp,
        })),
      },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:SecurityActivity');
  }
});

module.exports = router;
module.exports.signDigitalIdToken = signDigitalIdToken;

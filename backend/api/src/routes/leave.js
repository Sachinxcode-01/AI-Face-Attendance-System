const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const Leave = require('../models/Leave');
const User = require('../models/User');
const EmailService = require('../services/emailService');
const notificationService = require('../services/notificationService');
const { authenticate, requireRole } = require('../middleware/auth');
const { trackJob } = require('../utils/jobTracker');
const validate = require('../middleware/validate');
const { leaveApplySchema } = require('../schemas/validationSchemas');
const reportInternalError = require('../utils/httpError');
const cache = require('../utils/cache');
const { getInstitutionPolicy } = require('../services/studentAttendanceService');
const { authorizeWardAccess, notifyAuthorizedGuardians } = require('../services/guardianService');

const AttendanceAuditLog = require('../models/AttendanceAuditLog');

const leaveReviewRoles = ['teacher', 'hod', 'principal', 'management', 'admin', 'super_admin'];
const ALLOWED_CATEGORIES = ['Medical', 'Personal', 'Emergency', 'Academic', 'Sports', 'Institutional Activity', 'Other'];

const leaveDocsDir = path.resolve(__dirname, '../../../data/leave_docs');
fs.mkdirSync(leaveDocsDir, { recursive: true });

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

function isAllowedDocMagicBytes(buf) {
  if (!buf || buf.length < 4) return false;
  const isPdf = buf.slice(0, 4).toString('ascii') === '%PDF';
  const isJpeg = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  const isWebp = buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (isPdf) return '.pdf';
  if (isJpeg) return '.jpg';
  if (isPng) return '.png';
  if (isWebp) return '.webp';
  return null;
}

async function staffLeaveScope(req) {
  const role = (req.userRole || '').toLowerCase();
  if (role === 'super_admin') return {};

  const staff = await User.findOne({ email: req.userEmail }, 'department college_id college').lean();
  if (!['teacher', 'hod'].includes(role)) {
    return staff?.college_id ? { college_id: staff.college_id } : { user_id: { $in: [] } };
  }

  if (role === 'teacher') {
    const { resolveTeacherContext, getAuthorisedStudentsForTeacher } = require('../services/teacherService');
    const ctx = await resolveTeacherContext(req.userEmail);
    const students = ctx ? await getAuthorisedStudentsForTeacher(ctx) : [];
    const emails = students.map((s) => String(s.email).toLowerCase());
    if (emails.length === 0) return { user_id: { $in: [] } };
    const scope = { user_id: { $in: emails } };
    const colId = ctx?.canonicalCollegeId || staff?.college_id;
    if (colId) scope.college_id = colId;
    return scope;
  }

  if (!staff?.department) return { user_id: { $in: [] } };

  const userFilter = { role: 'student', department: staff.department };
  if (staff.college_id) userFilter.college_id = staff.college_id;

  const users = await User.find(userFilter, 'email').lean();
  const scope = { user_id: { $in: users.map((user) => user.email.toLowerCase()) } };
  if (staff.college_id) scope.college_id = staff.college_id;
  return scope;
}

// ─── POST /leave/upload-document ────────────────────────────────
router.post('/upload-document', authenticate, requireRole(['student', 'parent']), docUpload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ detail: 'Supporting document file is required (PDF, JPEG, PNG, or WebP, max 5MB).' });
    }
    const ext = isAllowedDocMagicBytes(req.file.buffer);
    if (!ext) {
      return res.status(400).json({ detail: 'Unsupported document format. Allowed: PDF, JPEG, PNG, WebP.' });
    }
    const storedFilename = `leave_${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(path.join(leaveDocsDir, storedFilename), req.file.buffer);
    res.status(201).json({
      success: true,
      document_url: `/leave/document/${storedFilename}`,
      document_name: path.basename(req.file.originalname || storedFilename).slice(0, 120)
    });
  } catch (error) {
    reportInternalError(res, error, 'Leave:Upload');
  }
});

// ─── GET /leave/document/:filename ──────────────────────────────
router.get('/document/:filename', authenticate, async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename || '');
    if (!/^leave_[a-f0-9-]+\.(pdf|jpg|png|webp)$/i.test(safeName)) {
      return res.status(400).json({ detail: 'Invalid document reference.' });
    }
    const docUrl = `/leave/document/${safeName}`;
    const leave = await Leave.findOne({ document_url: docUrl }).lean();
    const role = (req.userRole || '').toLowerCase();
    const isOwner = leave && leave.user_id.toLowerCase() === req.userEmail.toLowerCase();
    let isAuthorizedReviewer = false;
    if (leaveReviewRoles.includes(role)) {
      if (role === 'super_admin') {
        isAuthorizedReviewer = true;
      } else if (leave) {
        const scope = await staffLeaveScope(req);
        const inUserScope = !scope.user_id || scope.user_id.$in.includes(leave.user_id.toLowerCase());
        const inCollegeScope = !scope.college_id || !leave.college_id || scope.college_id === leave.college_id;
        isAuthorizedReviewer = inUserScope && inCollegeScope;
      } else {
        isAuthorizedReviewer = ['admin', 'principal', 'management'].includes(role);
      }
    }
    let isAuthorizedParent = false;
    if (!isAuthorizedReviewer && !isOwner && role === 'parent' && leave) {
      const authz = await authorizeWardAccess(req, leave.user_id, 'view_leaves');
      isAuthorizedParent = authz.allowed;
    }
    if (!isAuthorizedReviewer && !isOwner && !isAuthorizedParent) {
      return res.status(403).json({ detail: 'Forbidden: you do not have access to this attachment.' });
    }
    const filePath = path.join(leaveDocsDir, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ detail: 'Document not found.' });
    }
    res.sendFile(filePath);
  } catch (error) {
    reportInternalError(res, error, 'Leave:Document');
  }
});

// ─── POST /leave/apply ──────────────────────────────────────────
router.post('/apply', authenticate, requireRole(['student', 'parent']), validate(leaveApplySchema), async (req, res) => {
  try {
    const { reason, start_date, end_date, category, leave_type, document_url, document_name } = req.body;
    const actorRole = (req.userRole || '').toLowerCase();
    let targetUserId = (req.body.user_id || req.body.student_email || req.userEmail || '').trim().toLowerCase();

    if (actorRole === 'student' && req.userEmail.toLowerCase() !== targetUserId) {
      return res.status(403).json({ detail: "Forbidden: Cannot apply for leave on behalf of another user." });
    }

    if (actorRole === 'parent') {
        if (!targetUserId || targetUserId === req.userEmail.toLowerCase()) {
          return res.status(400).json({ detail: "student_email is required when submitting leave as a guardian." });
        }
        const authz = await authorizeWardAccess(req, targetUserId, 'submit_leave');
        if (!authz.allowed) {
          return res.status(403).json({ detail: authz.reason });
        }
      }

      // Validate date range
      const startDt = new Date(`${String(start_date).slice(0, 10)}T00:00:00.000Z`);
      const endDt = new Date(`${String(end_date).slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) {
        return res.status(400).json({ detail: 'Invalid start_date or end_date format (expected YYYY-MM-DD).' });
      }
      if (endDt < startDt) {
        return res.status(400).json({ detail: 'End date must be on or after the start date.' });
      }
      const durationDays = Math.ceil((endDt - startDt) / 86400000) + 1;
      if (durationDays > 90) {
        return res.status(400).json({ detail: 'Single leave application cannot exceed 90 days.' });
      }

      const startStr = startDt.toISOString().slice(0, 10);
      const endStr = endDt.toISOString().slice(0, 10);

      const saveAsDraft = req.body?.save_as_draft === true || String(req.body?.status || '').toLowerCase() === 'draft';
      // Detect overlapping active leave applications (skip blocking if saving a draft)
      if (!saveAsDraft) {
        const overlapping = await Leave.findOne({
          user_id: targetUserId,
          status: { $in: ['Pending', 'Under Review', 'Clarification', 'Approved'] },
          start_date: { $lte: endStr },
          end_date: { $gte: startStr }
        }).lean();

        if (overlapping) {
          return res.status(409).json({
            detail: `Overlapping ${overlapping.status.toLowerCase()} leave exists (${overlapping.start_date} to ${overlapping.end_date}).`
          });
        }
      }

      const studentUser = await User.findOne({ email: targetUserId }, 'college_id college department section semester').lean();
      let leaveRules = null;
      if (studentUser?.college_id && mongoose.Types.ObjectId.isValid(studentUser.college_id)) {
        const colDoc = await require('../models/College').findById(studentUser.college_id, 'leave_rules').lean();
        leaveRules = colDoc?.leave_rules || null;
      }
      if (leaveRules && !saveAsDraft) {
        const maxDays = Number(leaveRules.max_days_per_request || 90);
        if (durationDays > maxDays) {
          return res.status(400).json({ detail: `Leave duration (${durationDays} days) exceeds institutional maximum (${maxDays} days).` });
        }
        const docReqAbove = Number(leaveRules.require_document_above_days || 0);
        const hasDoc = typeof document_url === 'string' && document_url.startsWith('/leave/document/');
        if (docReqAbove > 0 && durationDays > docReqAbove && !hasDoc) {
          return res.status(400).json({ detail: `Supporting documentation is required for leave requests exceeding ${docReqAbove} days.` });
        }
      }
      const resolvedCategory = ALLOWED_CATEGORIES.includes(category) ? category : (ALLOWED_CATEGORIES.includes(leave_type) ? leave_type : 'Academic');
      const safeDocUrl = typeof document_url === 'string' && document_url.startsWith('/leave/document/') ? document_url : undefined;
      const initialStatus = saveAsDraft ? 'Draft' : 'Pending';

      const newLeave = new Leave({
        user_id: targetUserId,
        college_id: studentUser?.college_id || req.userCollege || undefined,
        department: studentUser?.department || undefined,
        section: studentUser?.section || undefined,
        semester: studentUser?.semester || undefined,
        duration_days: durationDays,
        reason: String(reason).trim().slice(0, 1000),
        category: resolvedCategory,
        start_date: startStr,
        end_date: endStr,
        document_url: safeDocUrl,
        document_name: typeof document_name === 'string' ? document_name.slice(0, 120) : undefined,
        status: initialStatus,
        status_history: [{
          status: initialStatus,
          actor: req.userEmail,
          note: saveAsDraft ? 'Saved as draft' : 'Application submitted',
          timestamp: new Date()
        }]
      });

      await newLeave.save();

      if (!saveAsDraft) {
        // Notify student & institutional admins
        trackJob(notificationService.createNotification(
          targetUserId,
          'Leave Application Submitted',
          `Your ${resolvedCategory} leave (${startStr} to ${endStr}) has been submitted for review.`,
          'leave_status',
          'Info',
          { leave_id: newLeave._id.toString() }
        ).catch(console.error));

        if (studentUser?.college_id) {
          trackJob((async () => {
            const admins = await User.find(
              { college_id: studentUser.college_id, role: { $in: ['admin', 'principal'] }, account_status: 'active' },
              'email'
            ).limit(5).lean();
            for (const adm of admins) {
              await notificationService.createNotification(
                adm.email,
                'New Leave Request',
                `${targetUserId} has requested ${resolvedCategory} leave from ${startStr} to ${endStr}`,
                'leave_request',
                'High',
                { leave_id: newLeave._id.toString(), user_id: targetUserId }
              ).catch(() => {});
            }
          })());
        }
      }

      res.json({
        success: true,
        message: saveAsDraft ? "Leave draft saved" : "Leave application submitted",
        id: newLeave._id.toString(),
        leave: { ...newLeave.toObject(), id: newLeave._id.toString() }
      });
    } catch (error) {
      reportInternalError(res, error, 'Leave');
    }
  });

// ─── GET /leave/preview-sessions ─────────────────────────────────
router.get('/preview-sessions', authenticate, requireRole(['student', 'parent']), async (req, res) => {
  try {
    const startRaw = String(req.query.start_date || '').slice(0, 10);
    const endRaw = String(req.query.end_date || '').slice(0, 10);
    const startDt = new Date(`${startRaw}T00:00:00.000Z`);
    const endDt = new Date(`${endRaw}T00:00:00.000Z`);
    if (!startRaw || !endRaw || Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt < startDt) {
      return res.status(400).json({ detail: 'Valid start_date and end_date (YYYY-MM-DD) are required.' });
    }
    const daySpan = Math.ceil((endDt - startDt) / 86400000) + 1;
    if (daySpan > 90) {
      return res.status(400).json({ detail: 'Preview window cannot exceed 90 days.' });
    }

    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }, 'email college_id college department semester section').lean();
    if (!user) return res.status(404).json({ detail: 'User not found.' });

    const { buildTimetableKeys, toDateKey } = require('../services/studentAttendanceService');
    const Timetable = require('../models/Timetable');
    const Holiday = require('../models/Holiday');
    const keys = buildTimetableKeys(user);
    const ttPublish = { $or: [{ status: 'published' }, { status: { $exists: false } }, { status: null }, { status: '' }] };
    const ttTenant = user.college_id ? { college_id: { $in: [String(user.college_id), '', null] } } : {};
    const holidayFilter = user.college_id
      ? { $or: [{ college_id: String(user.college_id) }, { college_id: null }, { college_id: { $exists: false } }] }
      : { $or: [{ college_id: null }, { college_id: { $exists: false } }] };

    const [slots, holidays] = await Promise.all([
      Timetable.find({ user_id: { $in: keys.length ? keys : [email.toUpperCase()] }, ...ttPublish, ...ttTenant }).lean(),
      Holiday.find(holidayFilter).lean(),
    ]);

    const holidaySet = new Set(holidays.map((h) => toDateKey(h.date)).filter(Boolean));
    const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const affected = [];
    const cursor = new Date(startDt);
    while (cursor <= endDt) {
      const iso = cursor.toISOString().slice(0, 10);
      const dowKey = dayNames[cursor.getUTCDay()];
      if (!holidaySet.has(iso)) {
        for (const s of slots) {
          if (s.is_cancelled) continue;
          const sDay = String(s.day || '').trim().slice(0, 3).toLowerCase();
          if (sDay === dowKey) {
            affected.push({
              date: iso,
              day: s.day,
              time: s.time,
              subject: s.subject,
              subject_code: s.subject_code || '',
              room: s.room || 'TBA',
            });
          }
        }
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    res.json({
      success: true,
      duration_days: daySpan,
      affected_count: affected.length,
      affected_sessions: affected.slice(0, 100),
    });
  } catch (error) {
    reportInternalError(res, error, 'Leave:PreviewSessions');
  }
});

// ─── PATCH /leave/:id/withdraw ──────────────────────────────────
router.patch('/:id/withdraw', authenticate, requireRole(['student', 'parent']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: 'Invalid leave application ID.' });
    }
    const leave = await Leave.findById(id);
    if (!leave) return res.status(404).json({ detail: 'Leave application not found.' });

    if (req.userRole === 'student' && leave.user_id.toLowerCase() !== req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: cannot withdraw another student\'s leave request.' });
    } else if (req.userRole === 'parent') {
      const { authorizeWardAccess } = require('../services/guardianService');
      const authz = await authorizeWardAccess(req, leave.user_id, 'submit_leave');
      if (!authz.allowed) {
        return res.status(403).json({ detail: 'Forbidden: not authorized for this student.' });
      }
    }

    const user = await User.findOne({ email: leave.user_id }, 'college_id college').lean();
    const policy = await getInstitutionPolicy(user);
    if (!policy.allowLeaveWithdrawal) {
      return res.status(403).json({ detail: 'Leave withdrawal is disabled by institutional policy.' });
    }

    if (!['Pending', 'Under Review', 'Clarification', 'Draft'].includes(leave.status)) {
      return res.status(400).json({ detail: `Cannot withdraw leave in "${leave.status}" status.` });
    }

    leave.status = 'Withdrawn';
    leave.updated_at = new Date();
    leave.status_history = leave.status_history || [];
    leave.status_history.push({
      status: 'Withdrawn',
      actor: req.userEmail,
      note: 'Withdrawn by applicant',
      timestamp: new Date()
    });
    await leave.save();

    res.json({ success: true, message: 'Leave application withdrawn.', status: leave.status });
  } catch (error) {
    reportInternalError(res, error, 'Leave:Withdraw');
  }
});

// ─── GET /leave/student/:email ──────────────────────────────────
router.get('/student/:email', authenticate, async (req, res) => {
  try {
    const email = req.params.email.trim().toLowerCase();
    const role = (req.userRole || '').toLowerCase();
    const isSelf = req.userEmail?.toLowerCase() === email;
    if (!isSelf && !leaveReviewRoles.includes(role)) {
      return res.status(403).json({ detail: 'You are not allowed to view these leave requests.' });
    }
    const scope = await staffLeaveScope(req);
    if (!isSelf && scope.user_id && !scope.user_id.$in.includes(email)) {
      return res.status(403).json({ detail: 'You are not allowed to view leave requests outside your department.' });
    }

    const leaves = await Leave.find({ user_id: email }).sort({ created_at: -1 }).lean();

    const result = leaves.map(l => {
      l.id = l._id.toString();
      delete l._id;
      return l;
    });

    res.json(result);
  } catch (error) {
    reportInternalError(res, error, 'Leave');
  }
});

// ─── GET /leave/admin/pending ───────────────────────────────────
router.get('/admin/pending', authenticate, requireRole(leaveReviewRoles), async (req, res) => {
  try {
    const scope = await staffLeaveScope(req);
    const leaves = await Leave.find({
      ...scope,
      status: { $in: ['Pending', 'Under Review', 'Clarification'] },
    }).sort({ created_at: 1 }).lean();

    const result = leaves.map(l => {
      l.id = l._id.toString();
      delete l._id;
      return l;
    });

    res.json(result);
  } catch (error) {
    reportInternalError(res, error, 'Leave');
  }
});

// ─── GET /leave/teacher ─────────────────────────────────────────
// Complete leave review dashboard for teachers/staff with status, category, date-range, search, and overlap flags.
router.get('/teacher', authenticate, requireRole(leaveReviewRoles), async (req, res) => {
  try {
    const scope = await staffLeaveScope(req);
    const filter = { ...scope };
    if (req.query.status && req.query.status !== 'all') {
      const s = String(req.query.status);
      if (s === 'pending') {
        filter.status = { $in: ['Pending', 'Under Review', 'Clarification'] };
      } else if (s === 'upcoming_approved') {
        const todayIso = new Date().toISOString().slice(0, 10);
        filter.status = 'Approved';
        filter.end_date = { $gte: todayIso };
      } else {
        filter.status = s;
      }
    }
    if (req.query.category && req.query.category !== 'all') {
      filter.category = String(req.query.category);
    }
    if (req.query.start_date) {
      const requestedStart = String(req.query.start_date).slice(0, 10);
      const existingGte = filter.end_date?.$gte;
      const lowerBound = existingGte && existingGte > requestedStart ? existingGte : requestedStart;
      filter.end_date = { ...(filter.end_date || {}), $gte: lowerBound };
    }
    if (req.query.end_date) {
      filter.start_date = { ...(filter.start_date || {}), $lte: String(req.query.end_date).slice(0, 10) };
    }

    const searchQ = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    if (searchQ) {
      const escapedSearch = searchQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedSearch, 'i');
      const studentSearchFilter = {
        ...(scope.user_id ? { email: scope.user_id } : { role: 'student', ...(scope.college_id ? { college_id: scope.college_id } : {}) }),
        $or: [
          { full_name: searchRegex },
          { student_id: searchRegex },
          { roll_number: searchRegex },
          { email: searchRegex },
        ],
      };
      const matchingStudents = await User.find(studentSearchFilter, 'email').lean();
      const matchingEmails = matchingStudents.map((s) => s.email.toLowerCase());
      filter.$or = [
        { user_id: searchRegex },
        { reason: searchRegex },
        ...(matchingEmails.length ? [{ user_id: { $in: matchingEmails } }] : []),
      ];
    }

    const leaves = await Leave.find(filter).sort({ created_at: -1 }).limit(200).lean();
    const emails = [...new Set(leaves.map((l) => String(l.user_id).toLowerCase()))];
    const rawUserIds = [...new Set(leaves.flatMap((l) => [l.user_id, String(l.user_id).toLowerCase()]))];
    const students = emails.length
      ? await User.find({ email: { $in: emails } }, 'email full_name student_id roll_number department semester section').lean()
      : [];
    const studentMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));

    // Check overlaps per student among all active/approved leaves (unrestricted by listing filters/cap)
    const activeOverlapStatuses = ['Pending', 'Under Review', 'Clarification', 'Approved'];
    let overlapCandidates = [];
    if (rawUserIds.length > 0) {
      const minStart = leaves.reduce((min, l) => (l.start_date < min ? l.start_date : min), leaves[0].start_date);
      const maxEnd = leaves.reduce((max, l) => (l.end_date > max ? l.end_date : max), leaves[0].end_date);
      const overlapFilter = {
        user_id: { $in: rawUserIds },
        status: { $in: activeOverlapStatuses },
        start_date: { $lte: maxEnd },
        end_date: { $gte: minStart },
      };
      if (scope.college_id) overlapFilter.college_id = scope.college_id;
      overlapCandidates = await Leave.find(overlapFilter, '_id user_id status start_date end_date').lean();
    }

    let result = leaves.map((l) => {
      const st = studentMap.get(String(l.user_id).toLowerCase());
      const hasOverlap = overlapCandidates.some((other) =>
        other._id.toString() !== l._id.toString() &&
        other.user_id.toLowerCase() === l.user_id.toLowerCase() &&
        activeOverlapStatuses.includes(other.status) &&
        other.start_date <= l.end_date &&
        other.end_date >= l.start_date
      );
      return {
        ...l,
        id: l._id.toString(),
        _id: undefined,
        student_name: st?.full_name || l.user_id.split('@')[0],
        student_id: st?.student_id || st?.roll_number || null,
        department: st?.department || null,
        semester: st?.semester || null,
        section: st?.section || null,
        has_overlap: hasOverlap,
      };
    });

    if (searchQ) {
      result = result.filter((l) =>
        l.user_id.toLowerCase().includes(searchQ) ||
        l.student_name.toLowerCase().includes(searchQ) ||
        (l.student_id || '').toLowerCase().includes(searchQ) ||
        (l.reason || '').toLowerCase().includes(searchQ)
      );
    }

    res.json({ leaves: result, total: result.length });
  } catch (error) {
    reportInternalError(res, error, 'Leave:Teacher');
  }
});

// ─── PATCH /leave/action ──────────────────────────────────────────
router.patch('/action', authenticate, requireRole(leaveReviewRoles), async (req, res) => {
  try {
    const { leave_id, status, remarks } = req.body;
    if (!mongoose.Types.ObjectId.isValid(leave_id) || !['Under Review', 'Clarification', 'Approved', 'Rejected'].includes(status) || (remarks != null && (typeof remarks !== 'string' || remarks.length > 1000))) {
      return res.status(400).json({ detail: 'Invalid leave status.' });
    }

    const scope = await staffLeaveScope(req);
    const now = new Date();
    const cleanRemarks = remarks ? String(remarks).trim() : '';
    const actorRole = String(req.userRole || '').toLowerCase();

    const preCheck = await Leave.findOne({ _id: leave_id, ...scope }).lean();
    if (!preCheck) return res.status(404).json({ detail: 'Leave request not found.' });

    let nextStatus = status;
    let nextStage = ['Approved', 'Rejected'].includes(status) ? 'completed' : preCheck.approval_stage || 'teacher';
    let extraSet = {};

    if (preCheck.college_id && mongoose.Types.ObjectId.isValid(preCheck.college_id)) {
      const colDoc = await require('../models/College').findById(preCheck.college_id, 'leave_rules').lean();
      const chain = colDoc?.leave_rules?.approval_chain || 'teacher_or_admin';
      if (chain === 'admin_only' && !['admin', 'super_admin', 'principal'].includes(actorRole)) {
        return res.status(403).json({ detail: 'Institutional leave policy restricts leave decisions to Admin/Principal only.' });
      }
      if (chain === 'teacher_then_hod' && status === 'Approved' && actorRole === 'teacher') {
        nextStatus = 'Under Review';
        nextStage = 'hod';
        extraSet = { teacher_approved_by: req.userEmail, teacher_approved_at: now };
      }
    }

    // Atomic conditional update prevents duplicate final decisions on already Approved/Rejected/Withdrawn requests
    const leave = await Leave.findOneAndUpdate(
      {
        _id: leave_id,
        ...scope,
        status: { $in: ['Pending', 'Under Review', 'Clarification'] },
      },
      {
        $set: {
          status: nextStatus,
          approval_stage: nextStage,
          ...extraSet,
          remarks: cleanRemarks,
          reviewed_by: req.userEmail,
          reviewed_at: now,
          updated_at: now,
        },
        $push: {
          status_history: {
            status: nextStatus,
            actor: req.userEmail,
            note: cleanRemarks || (nextStatus !== status ? `Stage 1 teacher endorsement; escalated to HOD` : `Marked ${nextStatus}`),
            timestamp: now,
          },
        },
      },
      { new: true }
    );

    if (!leave) {
      const existing = await Leave.findOne({ _id: leave_id, ...scope }).lean();
      if (existing) {
        return res.status(409).json({ detail: `Leave request has already been finalized (${existing.status}).` });
      }
      return res.status(404).json({ detail: 'Leave request not found.' });
    }

    cache.invalidateAnalyticsForUser(leave.user_id);

    await AttendanceAuditLog.create({
      actor_email: req.userEmail,
      college_id: leave.college_id,
      role: req.userRole,
      action: 'LEAVE_DECISION',
      target_resource: `leave:${leave_id}`,
      details: { student_email: leave.user_id, status: leave.status, approval_stage: leave.approval_stage, remarks: cleanRemarks || null },
      ip_address: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1',
    }).catch(() => { });

    trackJob(EmailService.sendLeaveStatusUpdate(leave.user_id, leave.status, cleanRemarks).catch(console.error));
    trackJob(notificationService.createNotification(
      leave.user_id,
      'Leave Application Status',
      `Your leave request from ${leave.start_date} to ${leave.end_date} is now ${leave.status.toLowerCase()}.`,
      'leave_status',
      'High',
      { leave_id, status: leave.status, approval_stage: leave.approval_stage }
    ).catch(console.error));

    // Also notify all active authorized guardians of the student
    trackJob((async () => {
      try {
        const studentUser = await User.findOne({ email: leave.user_id }, 'full_name').lean();
        await notifyAuthorizedGuardians(leave.user_id, {
          title: 'Ward Leave Status Update',
          message: `Leave request for ${studentUser?.full_name || leave.user_id} (${leave.start_date} to ${leave.end_date}) is now ${leave.status.toLowerCase()}.`,
          type: 'leave_status',
          priority: 'High',
          extraData: { leave_id, status: leave.status },
          permissionKey: 'view_leaves',
        });
      } catch (err) {
        console.error('Parent leave notification error:', err);
      }
    })());

    res.json({ success: true, status: leave.status, approval_stage: leave.approval_stage, message: `Leave ${leave.status.toLowerCase()} successfully` });
  } catch (error) {
    console.error('[Leave] Review action error:', error);
    res.status(500).json({ detail: 'Unable to update leave request.' });
  }
});

router.get('/analytics', authenticate, requireRole(leaveReviewRoles), async (req, res) => {
  try {
    const scope = await staffLeaveScope(req);
    const leaves = await Leave.find(scope, 'user_id status created_at').lean();
    const userEmails = [...new Set(leaves.map((leave) => leave.user_id))];
    const users = await User.find({ email: { $in: userEmails } }, 'email department').lean();
    const departmentByEmail = new Map(users.map((user) => [user.email.toLowerCase(), user.department || 'Unassigned']));
    const departmentCounts = new Map();
    const monthlyCounts = new Map();
    const monthStarts = [];
    const currentMonth = new Date();
    currentMonth.setUTCDate(1);
    currentMonth.setUTCHours(0, 0, 0, 0);
    for (let offset = 5; offset >= 0; offset--) {
      monthStarts.push(new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() - offset, 1)));
    }
    const recentMonthKeys = new Set(monthStarts.map((month) => month.toISOString().slice(0, 7)));
    let approved = 0;

    for (const leave of leaves) {
      if (leave.status === 'Approved') approved++;
      const department = departmentByEmail.get(leave.user_id.toLowerCase()) || 'Unassigned';
      departmentCounts.set(department, (departmentCounts.get(department) || 0) + 1);
      const monthKey = leave.created_at?.toISOString().slice(0, 7);
      if (monthKey && recentMonthKeys.has(monthKey)) {
        monthlyCounts.set(monthKey, (monthlyCounts.get(monthKey) || 0) + 1);
      }
    }

    const totalRequests = leaves.length;
    const departmentStatistics = Object.fromEntries(
      [...departmentCounts].map(([department, count]) => [
        department,
        totalRequests ? Math.round((count / totalRequests) * 1000) / 10 : 0,
      ])
    );
    const monthlyTrends = Object.fromEntries(monthStarts.map((month) => [
      month.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
      monthlyCounts.get(month.toISOString().slice(0, 7)) || 0,
    ]));

    res.json({
      total_requests: totalRequests,
      approval_rate: totalRequests ? approved / totalRequests : 0,
      department_statistics: departmentStatistics,
      monthly_trends: monthlyTrends,
    });
  } catch (error) {
    console.error('[Leave] Analytics error:', error);
    res.status(500).json({ detail: 'Unable to load leave analytics.' });
  }
});

// ─── PATCH /leave/:id (edit Draft or Pending/Clarification request or submit Draft) ──
router.patch('/:id', authenticate, requireRole(['student', 'parent']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: 'Invalid leave ID.' });
    }
    const leave = await Leave.findById(id);
    if (!leave) return res.status(404).json({ detail: 'Leave request not found.' });

    if (req.userRole === 'student' && leave.user_id.toLowerCase() !== req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: cannot edit another student\'s leave request.' });
    }
    if (!['Draft', 'Pending', 'Clarification'].includes(leave.status)) {
      return res.status(400).json({ detail: `Cannot edit leave in "${leave.status}" status.` });
    }

    const startRaw = req.body.start_date !== undefined ? String(req.body.start_date).slice(0, 10) : leave.start_date;
    const endRaw = req.body.end_date !== undefined ? String(req.body.end_date).slice(0, 10) : leave.end_date;
    const startDt = new Date(`${startRaw}T00:00:00.000Z`);
    const endDt = new Date(`${endRaw}T00:00:00.000Z`);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt < startDt) {
      return res.status(400).json({ detail: 'Valid start_date and end_date are required.' });
    }
    const durationDays = Math.ceil((endDt - startDt) / 86400000) + 1;
    if (durationDays > 90) {
      return res.status(400).json({ detail: 'Single leave application cannot exceed 90 days.' });
    }

    const submitDraft = req.body.submit === true || String(req.body.status || '').toLowerCase() === 'pending';
    const nextStatus = leave.status === 'Draft' ? (submitDraft ? 'Pending' : 'Draft') : leave.status;

    if (nextStatus !== 'Draft') {
      const overlapping = await Leave.findOne({
        _id: { $ne: leave._id },
        user_id: leave.user_id,
        status: { $in: ['Pending', 'Under Review', 'Clarification', 'Approved'] },
        start_date: { $lte: endRaw },
        end_date: { $gte: startRaw },
      }).lean();
      if (overlapping) {
        return res.status(409).json({
          detail: `Overlapping ${overlapping.status.toLowerCase()} leave exists (${overlapping.start_date} to ${overlapping.end_date}).`
        });
      }
    }

    if (typeof req.body.reason === 'string' && req.body.reason.trim().length >= 3) {
      leave.reason = req.body.reason.trim().slice(0, 1000);
    }
    if (ALLOWED_CATEGORIES.includes(req.body.category)) {
      leave.category = req.body.category;
    }
    if (typeof req.body.document_url === 'string' && req.body.document_url.startsWith('/leave/document/')) {
      leave.document_url = req.body.document_url;
      leave.document_name = typeof req.body.document_name === 'string' ? req.body.document_name.slice(0, 120) : leave.document_name;
    }
    leave.start_date = startRaw;
    leave.end_date = endRaw;
    leave.duration_days = durationDays;
    leave.status = nextStatus;
    leave.updated_at = new Date();
    leave.status_history = leave.status_history || [];
    leave.status_history.push({
      status: nextStatus,
      actor: req.userEmail,
      note: submitDraft ? 'Draft submitted for review' : 'Leave request updated',
      timestamp: new Date(),
    });
    await leave.save();

    res.json({ success: true, leave: { ...leave.toObject(), id: leave._id.toString() } });
  } catch (error) {
    reportInternalError(res, error, 'Leave:Update');
  }
});

module.exports = router;

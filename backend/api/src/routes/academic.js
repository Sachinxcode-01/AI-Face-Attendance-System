const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const User = require('../models/User');
const Timetable = require('../models/Timetable');
const Holiday = require('../models/Holiday');
const Leave = require('../models/Leave');
const Session = require('../models/Session');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const { authenticate, requireRole } = require('../middleware/auth');
const { resolveAdminTenant, isSameTenant } = require('../utils/tenantScope');
const { getInstitutionPolicy, buildTimetableKeys, parseSlotTimes, toDateKey } = require('../services/studentAttendanceService');
const cache = require('../utils/cache');
const auditService = require('../services/auditService');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../modules/admin/interconnection.service');

// Explicit compatibility filter: treat 'published' and legacy status-less slots as active delivery, excluding 'draft'/'archived'
const PUBLISHED_SLOT_FILTER = {
  $or: [{ status: 'published' }, { status: { $exists: false } }, { status: null }, { status: '' }],
};

function buildAcademicYearConflictFilter(academicYear) {
  const cleanYear = String(academicYear || '').trim();
  if (!cleanYear) return {};
  return {
    $or: [
      { academic_year: cleanYear },
      { academic_year: { $in: ['', null] } },
      { academic_year: { $exists: false } },
    ],
  };
}

function timesOverlap(timeA, timeB) {
  const base = new Date(2000, 0, 1);
  const a = parseSlotTimes(timeA, base);
  const b = parseSlotTimes(timeB, base);
  if (a.start && a.end && b.start && b.end && a.start < a.end && b.start < b.end) {
    return a.start < b.end && b.start < a.end;
  }
  return String(timeA || '').trim().toLowerCase() === String(timeB || '').trim().toLowerCase();
}

async function findTimetableConflict({ slotCollege, userId, day, time, room, teacherEmail, academicYear, excludeId = null }) {
  const tenantScope = slotCollege ? { college_id: slotCollege } : {};
  const conflictOr = [{ user_id: userId }];
  if (room) conflictOr.push({ room });
  if (teacherEmail) conflictOr.push({ teacher_email: teacherEmail });

  const candidates = await Timetable.find({
    ...tenantScope,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    day,
    status: { $ne: 'archived' },
    is_cancelled: { $ne: true },
    ...buildAcademicYearConflictFilter(academicYear),
    $or: conflictOr,
  }).lean();

  return candidates.find((c) => timesOverlap(c.time, time)) || null;
}

async function safeAuditAndEmit(auditArgs, eventName, eventPayload) {
  try {
    await auditService.log(...auditArgs);
  } catch (err) {
    console.error('[Academic] Post-commit audit log failed:', err?.message || err);
  }
  if (eventName) {
    try {
      emitAdminDomainEvent(eventName, eventPayload);
    } catch (err) {
      console.error('[Academic] Post-commit domain event failed:', err?.message || err);
    }
  }
}

// GET /academic/dashboard
router.get('/dashboard', authenticate, async (req, res) => {
  try {
    const userEmail = req.userEmail;
    const user = await User.findOne({ email: userEmail }).lean();
    if (!user) return res.status(404).json({ detail: 'User not found' });
    const totalAtt = await Attendance.countDocuments({ student_email: userEmail });
    const presentAtt = await Attendance.countDocuments({ student_email: userEmail, status: 'Present' });
    const pct = totalAtt > 0 ? Math.round((presentAtt / totalAtt) * 100) : null;
    res.json({
      student: {
        name: user.full_name,
        email: user.email
      },
      ai_insights: pct !== null
        ? [`Current verified attendance rate is ${pct}% (${presentAtt}/${totalAtt} sessions).`]
        : ['No attendance records found yet for insight generation.']
    });
  } catch (error) {
    res.status(500).json({ detail: 'Unable to load academic dashboard.' });
  }
});

// GET /academic/timetable
router.get('/timetable', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    let queryIds = [email.toUpperCase()];

    if (req.userRole === 'student') {
      const user = await User.findOne({ email }).select('email department semester section college_id college').lean();
      const keys = buildTimetableKeys(user);
      if (keys.length > 0) queryIds = keys;
      req._studentTenantCol = user?.college_id || user?.college || null;
    }

    const colScope = req._studentTenantCol || req.userCollegeId || null;
    const tenantFilter = colScope ? { college_id: { $in: [String(colScope), '', null] } } : {};
    const cacheKey = cache.tenantKey(colScope || 'global', 'timetable', queryIds.join(','));
    const formatted = await cache.getOrLoad(
      cacheKey,
      async () => {
        const timetable = await Timetable.find({ user_id: { $in: queryIds }, ...PUBLISHED_SLOT_FILTER, ...tenantFilter }).lean();
        return timetable.map(item => {
          const out = { ...item, id: item._id.toString() };
          delete out._id;
          return out;
        });
      },
      30 * 1000
    );

    res.json(formatted);
  } catch (error) {
    res.status(500).json({ detail: 'Unable to load timetable.' });
  }
});

// GET /academic/timetable/summary
router.get('/timetable/summary', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }).lean();
    if (!user) return res.status(404).json({ detail: 'User not found.' });

    const policy = await getInstitutionPolicy(user);
    const keys = buildTimetableKeys(user);
    const queryIds = keys.length > 0 ? keys : [email.toUpperCase()];

    const holidayFilter = user.college_id
      ? { $or: [{ college_id: user.college_id }, { college_id: null }, { college_id: { $exists: false } }] }
      : { $or: [{ college_id: null }, { college_id: { $exists: false } }] };
    const slotTenantFilter = user.college_id ? { college_id: { $in: [String(user.college_id), '', null] } } : {};

    const [slots, holidays] = await Promise.all([
      Timetable.find({ user_id: { $in: queryIds }, ...PUBLISHED_SLOT_FILTER, ...slotTenantFilter }).lean(),
      cache.getOrLoad(
        cache.tenantKey(user.college_id || 'global', 'holidays_all'),
        () => Holiday.find(holidayFilter).sort({ date: 1 }).lean(),
        60 * 1000
      ),
    ]);

    const now = new Date();
    const todayIso = toDateKey(now);
    const todayLong = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()];
    const todayShort = todayLong.slice(0, 3).toLowerCase();
    const holidayDates = new Set(holidays.map((h) => toDateKey(h.date)).filter(Boolean));
    const isTodayHoliday = holidayDates.has(todayIso);

    const enrichedSlots = slots.map((s) => {
      const sDay = String(s.day || '').trim();
      const isToday = sDay.toLowerCase() === todayLong.toLowerCase() || sDay.slice(0, 3).toLowerCase() === todayShort;
      const { start, end } = isToday ? parseSlotTimes(s.time, now) : { start: null, end: null };
      let status = 'upcoming';
      let minutesUntilStart = null;
      if (s.is_cancelled) {
        status = 'cancelled';
      } else if (isToday && start && end) {
        if (now >= start && now <= end) status = 'live';
        else if (now > end) status = 'completed';
        else minutesUntilStart = Math.max(0, Math.round((start.getTime() - now.getTime()) / 60000));
      }

      return {
        id: s._id.toString(),
        day: sDay.slice(0, 3),
        day_full: sDay,
        time: s.time,
        subject: s.subject,
        subject_code: s.subject_code || '',
        professor: s.substitute_faculty || s.faculty_name || s.teacher_email || 'Faculty',
        substitute_faculty: s.substitute_faculty || '',
        room: s.room || 'TBA',
        session_type: s.session_type || 'lecture',
        semester: s.semester || policy.currentSemester,
        is_cancelled: Boolean(s.is_cancelled),
        cancellation_reason: s.cancellation_reason || '',
        rescheduled_to: s.rescheduled_to || '',
        status,
        minutes_until_start: minutesUntilStart,
      };
    });

    const todaySlots = enrichedSlots.filter((s) => s.day.toLowerCase() === todayShort);
    const currentClass = todaySlots.find((s) => s.status === 'live') || null;
    const nextClass = todaySlots
      .filter((s) => s.status === 'upcoming' && s.minutes_until_start != null)
      .sort((a, b) => a.minutes_until_start - b.minutes_until_start)[0] || null;

    res.json({
      slots: enrichedSlots,
      today_slots: todaySlots,
      current_class: currentClass,
      next_class: nextClass,
      is_today_holiday: isTodayHoliday,
      holidays: holidays.map((h) => ({
        id: h._id.toString(),
        title: h.title,
        date: toDateKey(h.date),
        description: h.description || '',
      })),
      timezone: policy.timezone,
      semester: policy.currentSemester,
      academic_year: policy.academicYear,
    });
  } catch (error) {
    res.status(500).json({ detail: 'Unable to load timetable summary.' });
  }
});

// GET /academic/timetable/export.ics
router.get('/timetable/export.ics', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }).lean();
    const policy = await getInstitutionPolicy(user);
    const keys = buildTimetableKeys(user);
    const queryIds = keys.length > 0 ? keys : [email.toUpperCase()];
    const callerCollege = user?.college_id || user?.college || req.userCollege || null;
    const teacherEmailBranch = callerCollege
      ? { teacher_email: email, college_id: callerCollege }
      : { teacher_email: email, college_id: { $in: [null, ''] } };
    const slotQuery = (req.userRole || '').toLowerCase() === 'teacher'
      ? { $and: [PUBLISHED_SLOT_FILTER, { $or: [teacherEmailBranch, { user_id: { $in: queryIds } }] }] }
      : { user_id: { $in: queryIds }, ...PUBLISHED_SLOT_FILTER };
    const slots = await Timetable.find(slotQuery).lean();

    const dayToByDay = { sun: 'SU', mon: 'MO', tue: 'TU', wed: 'WE', thu: 'TH', fri: 'FR', sat: 'SA' };
    const dayToDow = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
    const now = new Date();

    const formatIcsDate = (d) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const esc = (v) => String(v || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SmartFace Attendance//Student Timetable//EN',
      `X-WR-CALNAME:${esc(policy.collegeName || 'SmartFace')} Timetable`,
      `X-WR-TIMEZONE:${esc(policy.timezone)}`,
    ];

    for (const slot of slots) {
      if (slot.is_cancelled) continue;
      const dKey = String(slot.day || 'Mon').slice(0, 3).toLowerCase();
      const targetDow = dayToDow[dKey] ?? 1;
      const diff = (targetDow - now.getDay() + 7) % 7;
      const base = new Date(now);
      base.setDate(now.getDate() + diff);
      const { start, end } = parseSlotTimes(slot.time, base);
      const dtStart = start || base;
      const dtEnd = end || new Date(dtStart.getTime() + 60 * 60000);

      lines.push(
        'BEGIN:VEVENT',
        `UID:${slot._id.toString()}@smartface.pro`,
        `DTSTAMP:${formatIcsDate(now)}`,
        `DTSTART:${formatIcsDate(dtStart)}`,
        `DTEND:${formatIcsDate(dtEnd)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${dayToByDay[dKey] || 'MO'}`,
        `SUMMARY:${esc(slot.subject)}${slot.subject_code ? ` (${esc(slot.subject_code)})` : ''}`,
        `LOCATION:${esc(slot.room || 'Campus')}`,
        `DESCRIPTION:${esc(`Faculty: ${slot.substitute_faculty || slot.faculty_name || slot.teacher_email || 'Faculty'} | Type: ${slot.session_type || 'lecture'}`)}`,
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');

    res.setHeader('Content-Disposition', 'attachment; filename="smartface_timetable.ics"');
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.send(lines.join('\r\n'));
  } catch (error) {
    res.status(500).json({ detail: 'Unable to export ICS calendar.' });
  }
});

// GET /academic/announcements
router.get('/announcements', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const priority = typeof req.query.priority === 'string' ? req.query.priority : 'all';

    const items = await Notification.find({
      user_id: email,
      type: { $in: ['announcement', 'exam', 'holiday', 'policy'] }
    }).sort({ created_at: -1 }).limit(100).lean();

    const now = new Date();
    let announcements = items
      .filter((a) => !a.extra_data?.expires_at || new Date(a.extra_data.expires_at) > now)
      .map((a) => ({
        id: a._id.toString(),
        title: a.title,
        message: a.message,
        type: a.type,
        priority: a.priority || 'Info',
        pinned: Boolean(a.extra_data?.pinned),
        sender: a.extra_data?.sender || 'Administration',
        attachment_url: a.extra_data?.attachment_url || null,
        read: Boolean(a.is_read),
        created_at: a.created_at,
        expires_at: a.extra_data?.expires_at || null,
      }));

    if (priority !== 'all') {
      announcements = announcements.filter((a) => a.priority.toLowerCase() === priority.toLowerCase());
    }
    if (search) {
      announcements = announcements.filter((a) =>
        a.title.toLowerCase().includes(search) || a.message.toLowerCase().includes(search)
      );
    }

    announcements.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    res.json({ announcements });
  } catch (error) {
    res.status(500).json({ detail: 'Unable to fetch announcements.' });
  }
});

// GET /academic/timetable/institution (Admin institutional timetable list)
router.get('/timetable/institution', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = {};
    if (!tenant.isSuperAdmin || tenant.collegeId || tenant.collegeName) {
      const orClauses = [];
      if (tenant.collegeId) orClauses.push({ college_id: tenant.collegeId });
      if (tenant.collegeName) orClauses.push({ college_id: tenant.collegeName });
      if (orClauses.length > 0) filter.$or = orClauses;
      else if (!tenant.isSuperAdmin) filter._id = null;
    }
    const slots = await Timetable.find(filter).sort({ day: 1, time: 1 }).limit(300).lean();
    res.json({
      success: true,
      slots: slots.map((s) => ({ ...s, id: s._id.toString(), _id: undefined })),
    });
  } catch (error) {
    res.status(500).json({ detail: 'Unable to load institutional timetable.' });
  }
});

// POST /academic/timetable
router.post('/timetable', authenticate, requireRole(['admin', 'teacher', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const {
      user_id, subject, day, time, room, college_id, teacher_email,
      subject_code, session_type, semester, status, academic_year,
    } = req.body;
    if (typeof user_id !== 'string' || !user_id.trim() || typeof subject !== 'string' || !subject.trim() || typeof day !== 'string' || !day.trim() || typeof time !== 'string' || !time.trim()) {
      return res.status(400).json({ detail: "Missing or invalid required fields (user_id, subject, day, time must be non-empty strings)." });
    }

    const tenant = await resolveAdminTenant(req);
    if (!tenant.isSuperAdmin && !tenant.collegeId && !tenant.collegeName) {
      return res.status(403).json({ detail: 'Institution assignment is required to schedule timetable slots.' });
    }
    const callerCollege = tenant.collegeId || tenant.collegeName || "";
    const slotCollege = req.userRole === 'super_admin' ? (typeof college_id === 'string' && college_id.trim() ? college_id.trim() : callerCollege) : callerCollege;
    const { parseTimeSlotRange, timeRangesOverlap, resolveCollegeContext } = require('../modules/faculty/faculty.helpers');
    let slotCollegeCtx = slotCollege ? await resolveCollegeContext({ collegeId: slotCollege, collegeDoc: slotCollege === tenant.collegeId ? tenant.collegeDoc : undefined }) : null;
    if (!slotCollegeCtx && slotCollege) {
      const College = require('../models/College');
      const cDoc = await College.findOne({ name: slotCollege }).lean();
      if (cDoc) slotCollegeCtx = { collegeId: cDoc._id, collegeIdStr: cDoc._id.toString(), collegeDoc: cDoc };
    }
    const availCollegeId = slotCollegeCtx?.collegeId || null;

    const cleanUserId = user_id.trim().toUpperCase();
    const cleanDay = day.trim();
    const cleanTime = time.trim();
    const cleanRoom = typeof room === 'string' ? room.trim() : "";
    const cleanTeacher = typeof teacher_email === 'string' ? teacher_email.trim().toLowerCase() : "";
    const cleanAcademicYear = academic_year ? String(academic_year).trim() : "";

    if (cleanTeacher) {
      const teacherDoc = await User.findOne({ email: cleanTeacher, role: { $in: ['teacher', 'hod', 'principal', 'admin'] } }, 'account_status college_id college').lean();
      if (!teacherDoc || (teacherDoc.account_status && teacherDoc.account_status !== 'active')) {
        return res.status(400).json({ detail: `Assigned faculty (${cleanTeacher}) is not an active institutional teacher.` });
      }
      if (!tenant.isSuperAdmin && !isSameTenant(tenant, teacherDoc)) {
        return res.status(403).json({ detail: 'Forbidden: Cannot assign faculty from another institution.' });
      }
      if (availCollegeId) {
        const FacultyAvailability = require('../models/FacultyAvailability');
        const avail = await FacultyAvailability.findOne({ college_id: availCollegeId, faculty_user_id: teacherDoc._id }).lean();
        if (avail) {
          const dayPrefix = String(cleanDay).slice(0, 3).toLowerCase();
          if ((avail.working_days || []).length > 0 && !avail.working_days.some((d) => String(d).slice(0, 3).toLowerCase() === dayPrefix)) {
            return res.status(409).json({ detail: `Faculty ${cleanTeacher} is unavailable on ${cleanDay} per configured availability schedule.` });
          }
          const slotR = parseTimeSlotRange(cleanTime);
          for (const unav of avail.unavailable_slots || []) {
            if (String(unav.day).slice(0, 3).toLowerCase() === dayPrefix) {
              const uR = parseTimeSlotRange(`${unav.start_time}-${unav.end_time}`);
              if (timeRangesOverlap(slotR.startMinutes, slotR.endMinutes, uR.startMinutes, uR.endMinutes)) {
                return res.status(409).json({ detail: `Requested time ${cleanTime} conflicts with faculty unavailable window (${unav.start_time}-${unav.end_time}).` });
              }
            }
          }
        }
      }
    }

    if (cleanRoom && tenant.collegeId) {
      const Classroom = require('../models/Classroom');
      const roomDoc = await Classroom.findOne({ college_id: tenant.collegeId, room_number: cleanRoom.toUpperCase() }, 'availability name').lean();
      if (roomDoc && roomDoc.availability !== 'available') {
        return res.status(409).json({ detail: `Facility "${roomDoc.name}" (${cleanRoom}) is currently ${roomDoc.availability} and cannot be scheduled.` });
      }
    }
    const existingConflict = await findTimetableConflict({
      slotCollege,
      userId: cleanUserId,
      day: cleanDay,
      time: cleanTime,
      room: cleanRoom,
      teacherEmail: cleanTeacher,
      academicYear: cleanAcademicYear,
    });
    if (existingConflict) {
      const reason = existingConflict.user_id === cleanUserId
        ? `Section/group ${cleanUserId} already has a lecture at ${cleanDay} ${cleanTime}.`
        : (cleanRoom && existingConflict.room === cleanRoom
          ? `Classroom ${cleanRoom} is already booked at ${cleanDay} ${cleanTime}.`
          : `Faculty ${cleanTeacher} is already assigned at ${cleanDay} ${cleanTime}.`);
      return res.status(409).json({ detail: reason });
    }

    const entry = new Timetable({
      user_id: cleanUserId,
      subject: subject.trim(),
      subject_code: typeof subject_code === 'string' ? subject_code.trim().toUpperCase() : "",
      day: cleanDay,
      time: cleanTime,
      room: cleanRoom,
      college_id: slotCollege,
      teacher_email: cleanTeacher,
      session_type: ['lecture', 'lab', 'practical', 'special', 'exam'].includes(session_type) ? session_type : 'lecture',
      semester: semester ? String(semester).trim() : "",
      academic_year: cleanAcademicYear,
      status: ['draft', 'published', 'archived'].includes(status) ? status : 'published',
      published_at: status === 'draft' ? null : new Date(),
      published_by: status === 'draft' ? null : req.userEmail,
    });

    await entry.save();
    const entryObj = entry.toObject();
    entryObj.id = entryObj._id.toString();
    delete entryObj._id;
    cache.invalidate('t:');

    await safeAuditAndEmit(
      ['TIMETABLE_SLOT_CREATED', req.userEmail, req.userRole, {
        slot_id: entryObj.id,
        user_id: cleanUserId,
        subject: entryObj.subject,
        day: cleanDay,
        time: cleanTime,
        college_id: slotCollege,
      }, req.ip, { module: 'ACADEMIC', entityId: entryObj.id, collegeId: slotCollege }],
      DOMAIN_EVENTS.TIMETABLE_UPDATED,
      {
        collegeId: slotCollege,
        actorEmail: req.userEmail,
        resourceType: 'timetable',
        resourceId: entryObj.id,
        summary: { action: 'created', subject: entryObj.subject, day: cleanDay, time: cleanTime },
        targetEmails: cleanTeacher ? [cleanTeacher] : [],
      }
    );

    res.status(201).json(entryObj);
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ detail: 'Timetable booking conflict: section, room, or faculty is already booked at this day and time.' });
    }
    res.status(500).json({ detail: error.message });
  }
});

// PUT /academic/timetable/:id
router.put('/timetable/:id', authenticate, requireRole(['admin', 'teacher', 'super_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: "Invalid timetable ID." });
    }

    const slot = await Timetable.findById(id);
    if (!slot) {
      return res.status(404).json({ detail: "Timetable slot not found." });
    }

    const tenant = await resolveAdminTenant(req);
    const slotCollege = (slot.college_id || "").trim();
    const matchesTenant = (tenant.collegeId && slotCollege === tenant.collegeId) || (tenant.collegeName && slotCollege === tenant.collegeName);
    if (!tenant.isSuperAdmin && !matchesTenant) {
      return res.status(403).json({ detail: "Forbidden: Cannot edit timetable slot for another college." });
    }

    const updates = {};
    if (req.body.user_id !== undefined) {
      if (typeof req.body.user_id !== 'string' || !req.body.user_id.trim()) {
        return res.status(400).json({ detail: "user_id must be a non-empty string." });
      }
      updates.user_id = req.body.user_id.trim().toUpperCase();
    }
    if (req.body.subject !== undefined) {
      if (typeof req.body.subject !== 'string' || !req.body.subject.trim()) {
        return res.status(400).json({ detail: "subject must be a non-empty string." });
      }
      updates.subject = req.body.subject.trim();
    }
    if (req.body.day !== undefined) {
      if (typeof req.body.day !== 'string' || !req.body.day.trim()) {
        return res.status(400).json({ detail: "day must be a non-empty string." });
      }
      updates.day = req.body.day.trim();
    }
    if (req.body.time !== undefined) {
      if (typeof req.body.time !== 'string' || !req.body.time.trim()) {
        return res.status(400).json({ detail: "time must be a non-empty string." });
      }
      updates.time = req.body.time.trim();
    }
    if (req.body.room !== undefined) updates.room = typeof req.body.room === 'string' ? req.body.room.trim() : "";
    if (req.userRole === 'super_admin' && req.body.college_id !== undefined) {
      updates.college_id = typeof req.body.college_id === 'string' ? req.body.college_id.trim() : "";
    }
    if (req.body.teacher_email !== undefined) {
      const cleanT = typeof req.body.teacher_email === 'string' ? req.body.teacher_email.trim().toLowerCase() : "";
      if (cleanT) {
        const teacherDoc = await User.findOne({ email: cleanT, role: { $in: ['teacher', 'hod', 'principal', 'admin'] } }, 'account_status college_id college').lean();
        if (!teacherDoc || (teacherDoc.account_status && teacherDoc.account_status !== 'active')) {
          return res.status(400).json({ detail: `Assigned faculty (${cleanT}) is not an active institutional teacher.` });
        }
        if (!tenant.isSuperAdmin && !isSameTenant(tenant, teacherDoc)) {
          return res.status(403).json({ detail: 'Forbidden: Cannot assign faculty from another institution.' });
        }
      }
      updates.teacher_email = cleanT;
    }
    if (req.body.academic_year !== undefined) updates.academic_year = typeof req.body.academic_year === 'string' ? req.body.academic_year.trim() : "";
    if (typeof req.body.is_cancelled === 'boolean') updates.is_cancelled = req.body.is_cancelled;
    if (typeof req.body.cancellation_reason === 'string') updates.cancellation_reason = req.body.cancellation_reason.trim();
    if (typeof req.body.substitute_faculty === 'string') updates.substitute_faculty = req.body.substitute_faculty.trim();
    if (typeof req.body.rescheduled_to === 'string') updates.rescheduled_to = req.body.rescheduled_to.trim();
    if (['draft', 'published', 'archived'].includes(req.body.status)) {
      updates.status = req.body.status;
      if (req.body.status === 'published') {
        updates.published_at = new Date();
        updates.published_by = req.userEmail;
      }
    }

    const mergedCancelled = updates.is_cancelled !== undefined ? updates.is_cancelled : Boolean(slot.is_cancelled);
    const mergedStatus = updates.status !== undefined ? updates.status : (slot.status || 'published');
    const mergedUserId = updates.user_id !== undefined ? updates.user_id : slot.user_id;
    const mergedDay = updates.day !== undefined ? updates.day : slot.day;
    const mergedTime = updates.time !== undefined ? updates.time : slot.time;
    const mergedRoom = updates.room !== undefined ? updates.room : (slot.room || '');
    const mergedTeacher = updates.teacher_email !== undefined ? updates.teacher_email : (slot.teacher_email || '');
    const mergedCollege = updates.college_id !== undefined ? updates.college_id : (slot.college_id || '');
    const mergedAcademicYear = updates.academic_year !== undefined ? updates.academic_year : (slot.academic_year || '');

    if (!mergedCancelled && mergedStatus !== 'archived') {
      const conflict = await findTimetableConflict({
        slotCollege: mergedCollege,
        userId: mergedUserId,
        day: mergedDay,
        time: mergedTime,
        room: mergedRoom,
        teacherEmail: mergedTeacher,
        academicYear: mergedAcademicYear,
        excludeId: id,
      });
      if (conflict) {
        const reason = conflict.user_id === mergedUserId
          ? `Section/group ${mergedUserId} already has a lecture at ${mergedDay} ${mergedTime}.`
          : (mergedRoom && conflict.room === mergedRoom
            ? `Classroom ${mergedRoom} is already booked at ${mergedDay} ${mergedTime}.`
            : `Faculty ${mergedTeacher} is already assigned at ${mergedDay} ${mergedTime}.`);
        return res.status(409).json({ detail: reason });
      }
    }

    const updated = await Timetable.findByIdAndUpdate(id, { $set: updates, $inc: { version: 1 } }, { new: true }).lean();
    cache.invalidate('t:');
    updated.id = updated._id.toString();
    delete updated._id;

    await safeAuditAndEmit(
      ['TIMETABLE_SLOT_UPDATED', req.userEmail, req.userRole, {
        slot_id: id,
        updates: Object.keys(updates),
        college_id: updated.college_id || tenant.collegeId || null,
      }, req.ip, { module: 'ACADEMIC', entityId: id, collegeId: updated.college_id || tenant.collegeId || null }],
      DOMAIN_EVENTS.TIMETABLE_UPDATED,
      {
        collegeId: updated.college_id || tenant.collegeId,
        actorEmail: req.userEmail,
        resourceType: 'timetable',
        resourceId: id,
        summary: { action: 'updated', subject: updated.subject },
        targetEmails: updated.teacher_email ? [updated.teacher_email] : [],
      }
    );

    res.json({ success: true, slot: updated });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ detail: 'Timetable booking conflict: section, room, or faculty is already booked at this day and time.' });
    }
    res.status(500).json({ detail: error.message });
  }
});

// DELETE /academic/timetable/:id
router.delete('/timetable/:id', authenticate, requireRole(['admin', 'teacher', 'super_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: "Invalid timetable ID." });
    }

    const slot = await Timetable.findById(id);
    if (!slot) {
      return res.status(404).json({ detail: "Timetable slot not found." });
    }

    const tenant = await resolveAdminTenant(req);
    const slotCollege = (slot.college_id || "").trim();
    const matchesTenant = (tenant.collegeId && slotCollege === tenant.collegeId) || (tenant.collegeName && slotCollege === tenant.collegeName);
    if (!tenant.isSuperAdmin && !matchesTenant) {
      return res.status(403).json({ detail: "Forbidden: Cannot delete timetable slot for another college." });
    }

    await Timetable.findByIdAndDelete(id).lean();
    cache.invalidate('t:');

    await safeAuditAndEmit(
      ['TIMETABLE_SLOT_DELETED', req.userEmail, req.userRole, {
        slot_id: id,
        subject: slot.subject,
        college_id: slot.college_id || tenant.collegeId || null,
      }, req.ip, { module: 'ACADEMIC', entityId: id, collegeId: slot.college_id || tenant.collegeId || null }],
      null,
      null
    );

    res.json({ success: true, message: "Timetable slot deleted successfully.", deleted_id: id });
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

// POST /academic/timetable/bulk
router.post('/timetable/bulk', authenticate, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    const { slots, college_id } = req.body;
    if (!Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({ detail: "slots array is required and must not be empty." });
    }
    if (slots.length > 500) {
      return res.status(400).json({ detail: "Batch limit exceeded (maximum 500 slots per request)." });
    }

    const tenant = await resolveAdminTenant(req);
    const callerCollege = tenant.collegeId || tenant.collegeName || "";
    const targetCollege = req.userRole === 'super_admin' ? (typeof college_id === 'string' && college_id.trim() ? college_id.trim() : callerCollege) : callerCollege;

    const validSlots = [];
    for (const s of slots) {
      if (!s || typeof s.user_id !== 'string' || !s.user_id.trim() || typeof s.subject !== 'string' || !s.subject.trim() || typeof s.day !== 'string' || !s.day.trim() || typeof s.time !== 'string' || !s.time.trim()) {
        return res.status(400).json({ detail: `Invalid entry encountered: ${JSON.stringify(s)}` });
      }
      let slotCollege = callerCollege;
      if (req.userRole === 'super_admin') {
        const trimmed = typeof s.college_id === 'string' ? s.college_id.trim() : "";
        slotCollege = trimmed || targetCollege;
      }
      const cleanU = s.user_id.trim().toUpperCase();
      const cleanD = s.day.trim();
      const cleanT = s.time.trim();
      const cleanR = typeof s.room === 'string' ? s.room.trim() : "";
      const cleanFac = typeof s.teacher_email === 'string' ? s.teacher_email.trim().toLowerCase() : "";
      const conflict = await findTimetableConflict({
        slotCollege,
        userId: cleanU,
        day: cleanD,
        time: cleanT,
        room: cleanR,
        teacherEmail: cleanFac,
        academicYear: typeof s.academic_year === 'string' ? s.academic_year.trim() : "",
      });
      if (conflict) {
        return res.status(409).json({ detail: `Bulk conflict on "${s.subject}" (${cleanD} ${cleanT}): overlaps with "${conflict.subject}" (${conflict.user_id}).` });
      }
      validSlots.push({
        user_id: cleanU,
        subject: s.subject.trim(),
        day: cleanD,
        time: cleanT,
        room: cleanR,
        college_id: slotCollege,
        teacher_email: cleanFac,
        status: ['draft', 'published'].includes(s.status) ? s.status : 'draft',
      });
    }

    const inserted = await Timetable.insertMany(validSlots);
    cache.invalidate('t:');
    res.status(201).json({
      success: true,
      count: inserted.length,
      message: `Successfully created ${inserted.length} timetable entries.`
    });
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

// GET /academic/timetable/conflicts (Smart AI/Heuristic Conflict Detector)
router.get('/timetable/conflicts', authenticate, requireRole(['admin', 'teacher', 'super_admin']), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const { college_id, day } = req.query;
    const filter = {};
    if (tenant.isSuperAdmin) {
      if (typeof college_id === 'string' && college_id.trim()) {
        filter.college_id = college_id.trim();
      }
    } else {
      const orClauses = [];
      if (tenant.collegeId) orClauses.push({ college_id: tenant.collegeId });
      if (tenant.collegeName) orClauses.push({ college_id: tenant.collegeName });
      if (orClauses.length > 0) filter.$or = orClauses;
      else filter._id = null;
    }
    if (typeof day === 'string' && day.trim()) {
      filter.day = day.trim();
    }

    filter.status = { $ne: 'archived' };
    filter.is_cancelled = { $ne: true };
    const allSlots = await Timetable.find(filter).lean();
    const roomConflicts = [];
    const teacherConflicts = [];
    const sectionConflicts = [];

    for (let i = 0; i < allSlots.length; i++) {
      for (let j = i + 1; j < allSlots.length; j++) {
        const a = allSlots[i];
        const b = allSlots[j];
        if (String(a.day).trim().toLowerCase() !== String(b.day).trim().toLowerCase()) continue;
        if (!timesOverlap(a.time, b.time)) continue;
        const pair = [
          { id: a._id.toString(), subject: a.subject, class: a.user_id, time: a.time },
          { id: b._id.toString(), subject: b.subject, class: b.user_id, time: b.time },
        ];
        if (a.room && b.room && a.room.trim().toUpperCase() === b.room.trim().toUpperCase()) {
          roomConflicts.push({ type: "room_double_booked", room: a.room, day: a.day, time: `${a.time} / ${b.time}`, slots: pair });
        }
        if (a.teacher_email && b.teacher_email && a.teacher_email.trim().toLowerCase() === b.teacher_email.trim().toLowerCase()) {
          teacherConflicts.push({ type: "teacher_double_booked", teacher_email: a.teacher_email, day: a.day, time: `${a.time} / ${b.time}`, slots: pair });
        }
        if (a.user_id && b.user_id && a.user_id === b.user_id && (!a.batch_group || !b.batch_group || a.batch_group === b.batch_group)) {
          sectionConflicts.push({ type: "section_overlap", user_id: a.user_id, day: a.day, time: `${a.time} / ${b.time}`, slots: pair });
        }
      }
    }

    res.json({
      success: true,
      total_slots_checked: allSlots.length,
      conflicts_found: roomConflicts.length + teacherConflicts.length + sectionConflicts.length,
      room_conflicts: roomConflicts,
      teacher_conflicts: teacherConflicts,
      section_conflicts: sectionConflicts,
    });
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

// GET /academic/assignments
router.get('/assignments', authenticate, async (req, res) => {
  try {
    res.json([]);
  } catch (error) {
    res.status(500).json({ detail: 'Unable to fetch assignments.' });
  }
});

// GET /academic/exams
router.get('/exams', authenticate, async (req, res) => {
  try {
    res.json([]);
  } catch (error) {
    res.status(500).json({ detail: 'Unable to fetch exams.' });
  }
});

// GET /academic/results
router.get('/results', authenticate, async (req, res) => {
  try {
    res.json({ cgpa: null, sgpa: null, results: [] });
  } catch (error) {
    res.status(500).json({ detail: 'Unable to fetch results.' });
  }
});

// GET /academic/success-score
router.get('/success-score', authenticate, async (req, res) => {
  try {
    const email = req.userEmail;
    const totalAtt = await Attendance.countDocuments({ student_email: email });
    const presentAtt = await Attendance.countDocuments({ student_email: email, status: 'Present' });
    const score = totalAtt > 0 ? Math.round((presentAtt / totalAtt) * 100) : null;
    res.json({ success_score: score });
  } catch (error) {
    res.status(500).json({ detail: 'Unable to compute success score.' });
  }
});

// GET /academic/documents
router.get('/documents', authenticate, async (req, res) => {
  try {
    res.json([]);
  } catch (error) {
    res.status(500).json({ detail: 'Unable to fetch documents.' });
  }
});

// GET /academic/holidays
router.get('/holidays', authenticate, async (req, res) => {
  try {
    const collegeId = req.userCollegeId || null;
    const holidayFilter = collegeId
      ? { $or: [{ college_id: collegeId }, { college_id: null }, { college_id: { $exists: false } }] }
      : { $or: [{ college_id: null }, { college_id: { $exists: false } }] };

    const formatted = await cache.getOrLoad(
      cache.tenantKey(collegeId || 'global', 'holidays_formatted'),
      async () => {
        const holidays = await Holiday.find(holidayFilter).sort({ date: 1 }).lean();
        return holidays.map((h) => {
          const item = { ...h, id: h._id.toString() };
          delete item._id;
          return item;
        });
      },
      60 * 1000
    );
    res.json(formatted);
  } catch (error) {
    res.status(500).json({ detail: 'Unable to load holidays.' });
  }
});

// POST /academic/holidays
router.post('/holidays', authenticate, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    const { title, date, description } = req.body;
    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ detail: "Title is required and must be a non-empty string." });
    }
    if (date === null || (typeof date !== 'string' && typeof date !== 'number') || (typeof date === 'string' && !date.trim())) {
      return res.status(400).json({ detail: "Invalid date format." });
    }
    const parsedDate = new Date(date);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({ detail: "Invalid date format." });
    }
    const tenant = await resolveAdminTenant(req);
    const holiday = new Holiday({
      title: title.trim(),
      date: parsedDate,
      college_id: tenant.collegeId || null,
      description: typeof description === 'string' ? description.trim() : ""
    });
    await holiday.save();
    cache.invalidate('t:');
    const hObj = holiday.toObject();
    hObj.id = hObj._id.toString();
    delete hObj._id;
    res.status(201).json(hObj);
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

// PUT /academic/holidays/:id
router.put('/holidays/:id', authenticate, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: "Invalid holiday ID." });
    }
    const updates = {};
    if (req.body.title !== undefined) {
      if (typeof req.body.title !== 'string' || !req.body.title.trim()) {
        return res.status(400).json({ detail: "title must be a non-empty string." });
      }
      updates.title = req.body.title.trim();
    }
    if (req.body.date !== undefined) {
      if (req.body.date === null || (typeof req.body.date !== 'string' && typeof req.body.date !== 'number') || (typeof req.body.date === 'string' && !req.body.date.trim())) {
        return res.status(400).json({ detail: "Invalid date format." });
      }
      const parsedDate = new Date(req.body.date);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ detail: "Invalid date format." });
      }
      updates.date = parsedDate;
    }
    if (req.body.description !== undefined) updates.description = typeof req.body.description === 'string' ? req.body.description.trim() : "";

    const updated = await Holiday.findByIdAndUpdate(id, updates, { new: true }).lean();
    if (!updated) {
      return res.status(404).json({ detail: "Holiday not found." });
    }
    cache.invalidate('academic:holidays');
    updated.id = updated._id.toString();
    delete updated._id;
    res.json({ success: true, holiday: updated });
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

// DELETE /academic/holidays/:id
router.delete('/holidays/:id', authenticate, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ detail: "Invalid holiday ID." });
    }
    const deleted = await Holiday.findByIdAndDelete(id).lean();
    if (!deleted) {
      return res.status(404).json({ detail: "Holiday not found." });
    }
    cache.invalidate('academic:holidays');
    res.json({ success: true, message: "Holiday removed successfully.", deleted_id: id });
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

// GET /academic/calendar
router.get('/calendar', authenticate, async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }, 'college_id college department course semester section').lean();
    const collegeId = user?.college_id || req.userCollegeId || null;

    const holidayFilter = collegeId
      ? { $or: [{ college_id: String(collegeId) }, { college_id: null }, { college_id: { $exists: false } }] }
      : { $or: [{ college_id: null }, { college_id: { $exists: false } }] };

    const AcademicCalendarEvent = require('../models/AcademicCalendarEvent');
    const AcademicTerm = require('../models/AcademicTerm');
    const College = require('../models/College');

    let resolvedCollegeObjId = mongoose.Types.ObjectId.isValid(collegeId) ? new mongoose.Types.ObjectId(collegeId) : null;
    if (!resolvedCollegeObjId && collegeId) {
      const colDoc = await College.findOne({ $or: [{ code: String(collegeId).toUpperCase() }, { name: String(collegeId) }] }, '_id').lean();
      if (colDoc) resolvedCollegeObjId = colDoc._id;
    }

    const [leaves, holidays, publishedEvents, academicTerms] = await Promise.all([
      Leave.find({ user_id: email }).lean(),
      Holiday.find(holidayFilter).sort({ date: 1 }).lean(),
      resolvedCollegeObjId
        ? AcademicCalendarEvent.find({ college_id: resolvedCollegeObjId, status: 'published' }).sort({ start_date: 1 }).limit(200).lean()
        : Promise.resolve([]),
      resolvedCollegeObjId
        ? AcademicTerm.find({ college_id: resolvedCollegeObjId, status: { $in: ['active', 'closed'] } }).sort({ start_date: -1 }).limit(12).lean()
        : Promise.resolve([]),
    ]);

    const leaveEvents = leaves.map(l => ({
      id: l._id.toString(),
      title: `Leave (${l.category || 'Academic'}): ${l.reason}`,
      type: "leave",
      category: 'leave',
      start_date: l.start_date,
      end_date: l.end_date,
      status: l.status // Approved, Pending, Rejected, Draft, Withdrawn
    }));

    const holidayEvents = holidays.map(h => ({
      id: h._id.toString(),
      title: h.title,
      type: "holiday",
      category: 'holiday',
      start_date: h.date,
      end_date: h.date,
      description: h.description || ''
    }));

    const institutionalEvents = publishedEvents.map((ev) => ({
      id: ev._id.toString(),
      title: ev.title,
      type: ev.category === 'holiday' ? 'holiday' : ev.category === 'examination' ? 'exam' : 'academic_event',
      category: ev.category,
      start_date: ev.start_date,
      end_date: ev.end_date,
      description: ev.description || '',
      affects_attendance: Boolean(ev.affects_attendance),
    }));

    const terms = academicTerms.map((t) => ({
      id: t._id.toString(),
      name: t.name,
      term_number: t.term_number,
      academic_year: t.academic_year,
      start_date: t.start_date,
      end_date: t.end_date,
      status: t.status,
    }));

    // Fetch marked attendance logs for student (optimized single session lookup)
    let attendanceEvents = [];
    if (req.userRole === 'student') {
      if (mongoose.connection.readyState === 1) {
        const records = await Attendance.find({ student_email: email }).lean();
        const sessionIds = [...new Set(records.map((r) => r.session_id).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
        const sessions = sessionIds.length ? await Session.find({ _id: { $in: sessionIds } }, 'subject').lean() : [];
        const subjectById = new Map(sessions.map((s) => [s._id.toString(), s.subject]));
        for (const rec of records) {
          const subjectName = rec.subject || subjectById.get(String(rec.session_id)) || 'Class Session';
          attendanceEvents.push({
            id: rec._id.toString(),
            title: `${rec.status || 'Present'}: ${subjectName}`,
            type: "attendance",
            category: 'attendance',
            start_date: rec.timestamp,
            end_date: rec.timestamp,
            status: rec.status || "Present"
          });
        }
      }
    }

    res.json({
      leaves: leaveEvents,
      holidays: holidayEvents,
      events: institutionalEvents,
      terms,
      attendance: attendanceEvents
    });
  } catch (error) {
    res.status(500).json({ detail: error.message });
  }
});

module.exports = router;

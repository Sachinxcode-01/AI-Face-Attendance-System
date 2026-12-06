'use strict';

const express = require('express');
const router = express.Router();
const User = require('../../../models/User');
const AcademicEnrolment = require('../../../models/AcademicEnrolment');
const SubjectRegistration = require('../../../models/SubjectRegistration');
const AcademicHold = require('../../../models/AcademicHold');
const ProgrammeCompletion = require('../../../models/ProgrammeCompletion');
const Section = require('../../../models/Section');
const Course = require('../../../models/Course');
const Department = require('../../../models/Department');
const reportInternalError = require('../../../utils/httpError');

router.get('/enrolment', async (req, res) => {
  try {
    const email = req.userEmail.toLowerCase();
    const user = await User.findOne({ email }, '_id college_id department course semester section academic_year student_id usn roll_number account_status').lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });

    const [enrolments, holds, completion] = await Promise.all([
      AcademicEnrolment.find({ student_user_id: user._id }).sort({ semester_number: -1, created_at: -1 }).lean(),
      AcademicHold.find({ student_user_id: user._id, status: 'active' }).lean(),
      ProgrammeCompletion.findOne({ student_user_id: user._id }).lean(),
    ]);

    const active = enrolments.find((e) => e.status === 'active') || enrolments[0] || null;
    const [regs, prog, dept, sec] = await Promise.all([
      active ? SubjectRegistration.find({ enrolment_id: active._id, status: 'active' }).lean() : [],
      active?.programme_id ? Course.findById(active.programme_id, 'name code').lean() : null,
      active?.department_id ? Department.findById(active.department_id, 'name code').lean() : null,
      active?.section_id ? Section.findById(active.section_id, 'name').lean() : null,
    ]);

    res.json({
      success: true,
      data: {
        active_enrolment: active ? {
          id: active._id.toString(),
          semester_number: active.semester_number,
          academic_year: active.academic_year,
          status: active.status,
          roll_number: active.roll_number || user.roll_number || null,
          programme: prog?.name || user.course || null,
          department: dept?.name || user.department || null,
          section: sec?.name || user.section || null,
        } : null,
        registered_subjects: regs.map((r) => ({ id: r._id.toString(), subject_name: r.subject_name, subject_code: r.subject_code, category: r.registration_category })),
        enrolment_history: enrolments.map((e) => ({ id: e._id.toString(), semester_number: e.semester_number, academic_year: e.academic_year, enrolment_type: e.enrolment_type, status: e.status, start_date: e.start_date, end_date: e.end_date })),
        active_holds: holds.map((h) => ({ id: h._id.toString(), category: h.category, reason: h.reason, blocked_operations: h.blocked_operations })),
        completion: completion ? { status: completion.status, completion_date: completion.completion_date, graduation_recorded: completion.graduation_recorded, graduation_date: completion.graduation_date } : null,
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Enrolment');
  }
});

router.get('/profile', async (req, res) => {
  try {
    const user = await User.findOne(
      { email: req.userEmail.toLowerCase() },
      'email full_name role usn student_id roll_number department semester course section college college_id phone dob gender address profilePhotoUrl avatar_url email_verified mfa_enabled biometric_registered setup_completed language_preference theme_preference notification_preferences'
    ).lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });
    res.json({ success: true, data: user, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:Profile');
  }
});

router.get('/digital-id', async (req, res) => {
  try {
    const user = await User.findOne(
      { email: req.userEmail.toLowerCase() },
      'email full_name usn student_id roll_number department semester course section college college_id profilePhotoUrl avatar_url biometric_registered account_status'
    ).lean();
    if (!user) return res.status(404).json({ detail: 'Student not found.' });
    res.json({
      success: true,
      data: {
        id: user._id.toString(),
        full_name: user.full_name,
        email: user.email,
        usn: user.usn || user.student_id || null,
        roll_number: user.roll_number || null,
        department: user.department || null,
        semester: user.semester || null,
        course: user.course || null,
        section: user.section || null,
        college: user.college || null,
        college_id: user.college_id || null,
        avatar_url: user.profilePhotoUrl || user.avatar_url || null,
        biometric_registered: Boolean(user.biometric_registered),
        status: user.account_status || 'active',
      },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:DigitalId');
  }
});

module.exports = router;

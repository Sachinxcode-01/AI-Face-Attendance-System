'use strict';

const express = require('express');
const router = express.Router();
const User = require('../../../models/User');
const reportInternalError = require('../../../utils/httpError');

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

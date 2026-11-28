'use strict';

const express = require('express');
const router = express.Router();
const Leave = require('../../../models/Leave');
const leaveRoutes = require('../../../routes/leave');
const reportInternalError = require('../../../utils/httpError');

router.get('/summary', async (req, res) => {
  try {
    const leaves = await Leave.find({ student_email: req.userEmail.toLowerCase() })
      .sort({ created_at: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, data: { leaves }, meta: { requestId: req.requestId || null } });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:LeaveSummary');
  }
});

router.use('/', leaveRoutes);

module.exports = router;

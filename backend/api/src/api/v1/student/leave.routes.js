'use strict';

const express = require('express');
const router = express.Router();
const Leave = require('../../../models/Leave');
const leaveRoutes = require('../../../routes/leave');
const reportInternalError = require('../../../utils/httpError');

async function handleStudentLeaveSummary(req, res) {
  try {
    const leaves = await Leave.find({ user_id: req.userEmail.toLowerCase() })
      .sort({ created_at: -1 })
      .limit(50)
      .lean();
    res.json({
      success: true,
      count: leaves.length,
      data: { leaves: leaves.map((l) => ({ ...l, id: l._id.toString(), _id: undefined })) },
      meta: { requestId: req.requestId || null },
    });
  } catch (error) {
    reportInternalError(res, error, 'StudentV1:LeaveSummary');
  }
}

router.get('/', handleStudentLeaveSummary);
router.get('/summary', handleStudentLeaveSummary);
router.use('/', leaveRoutes);

module.exports = router;

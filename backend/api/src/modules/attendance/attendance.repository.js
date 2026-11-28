'use strict';

const Attendance = require('../../models/Attendance');

class AttendanceRepository {
  async create(record, options = {}) {
    if (options.session) {
      const doc = new Attendance(record);
      return doc.save({ session: options.session });
    }
    return Attendance.create(record);
  }

  async findByStudentAndSession(studentEmail, sessionId) {
    return Attendance.findOne({
      student_email: String(studentEmail).toLowerCase().trim(),
      session_id: String(sessionId),
    }).lean();
  }

  async findByStudent(studentEmail, { limit = 200, skip = 0, sort = { timestamp: -1 } } = {}) {
    return Attendance.find({ student_email: String(studentEmail).toLowerCase().trim() })
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean();
  }

  async find(filter = {}, projection = null, options = {}) {
    let query = Attendance.find(filter);
    if (projection) query = query.select(projection);
    if (options.sort) query = query.sort(options.sort);
    if (options.limit) query = query.limit(options.limit);
    if (options.skip) query = query.skip(options.skip);
    return query.lean();
  }

  async count(filter = {}) {
    return Attendance.countDocuments(filter);
  }

  async distinct(field, filter = {}) {
    return Attendance.distinct(field, filter);
  }

  async aggregate(pipeline) {
    return Attendance.aggregate(pipeline);
  }
}

module.exports = new AttendanceRepository();


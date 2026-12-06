'use strict';

const crypto = require('crypto');
const User = require('../../models/User');
const Invitation = require('../../models/Invitation');
const authService = require('../../services/authService');
const auditService = require('../../services/auditService');
const { isEmailValid, INSTITUTIONAL_USER_ROLES } = require('./user.policy');
const { csvCell } = require('./user.export.service');

function sanitizeSpreadsheetInput(val) {
  if (val === null || val === undefined) return '';
  let s = String(val).trim();
  // Strip leading spreadsheet formula triggers so unsafe payloads are never stored/re-emitted
  if (/^[=+\-@\t\r]/.test(s)) {
    s = s.replace(/^[=+\-@\t\r]+/, '').trim();
  }
  return s;
}

function parseDelimitedText(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return [];
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const firstLine = lines[0];
  const sep = firstLine.includes('\t') ? '\t' : ',';
  const splitLine = (line) => {
    const cols = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitLine(lines[i]);
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    rows.push(obj);
  }
  return rows;
}

function mapColumns(row, columnMap = {}) {
  if (!columnMap || typeof columnMap !== 'object' || Object.keys(columnMap).length === 0) {
    return row;
  }
  const mapped = { ...row };
  for (const [targetField, sourceCol] of Object.entries(columnMap)) {
    if (sourceCol && row[sourceCol] !== undefined) {
      mapped[targetField] = row[sourceCol];
    }
  }
  return mapped;
}

function getImportTemplate(type = 'student') {
  const clean = String(type || 'student').toLowerCase();
  if (clean === 'teacher' || clean === 'faculty') {
    return {
      filename: 'faculty_import_template.csv',
      headers: ['email', 'full_name', 'role', 'employee_id', 'department', 'designation', 'phone', 'campus'],
      content: 'email,full_name,role,employee_id,department,designation,phone,campus\nprof.sharma@college.edu,Dr. Ananya Sharma,teacher,EMP1042,Computer Science,Associate Professor,+919800001001,Main Campus\n',
    };
  }
  if (clean === 'guardian' || clean === 'parent') {
    return {
      filename: 'guardian_import_template.csv',
      headers: ['email', 'full_name', 'role', 'phone', 'campus'],
      content: 'email,full_name,role,phone,campus\nparent.verma@example.com,Rajesh Verma,parent,+919800002002,Main Campus\n',
    };
  }
  if (clean === 'staff') {
    return {
      filename: 'staff_import_template.csv',
      headers: ['email', 'full_name', 'role', 'employee_id', 'department', 'designation', 'campus'],
      content: 'email,full_name,role,employee_id,department,designation,campus\nsupport.desk@college.edu,Meera Nair,staff,STF204,Administration,Coordinator,Main Campus\n',
    };
  }
  return {
    filename: 'student_import_template.csv',
    headers: ['email', 'full_name', 'role', 'student_id', 'roll_number', 'department', 'course', 'semester', 'section', 'academic_year', 'campus', 'phone'],
    content: 'email,full_name,role,student_id,roll_number,department,course,semester,section,academic_year,campus,phone\naarav.patel@college.edu,Aarav Patel,student,USN26CS001,01,Computer Science,B.Tech CSE,3,A,2026-2027,Main Campus,+919800003003\n',
  };
}

async function previewImport({ users, csvText, columnMap, defaultRole = 'student', tenant, callerRole }) {
  const rawRows = Array.isArray(users) && users.length > 0
    ? users
    : parseDelimitedText(csvText);

  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { status: 400, body: { detail: 'No valid rows supplied. Provide users array or CSV/TSV text with headers.' } };
  }
  if (rawRows.length > 1000) {
    return { status: 400, body: { detail: 'Batch limit exceeded (maximum 1000 records per upload).' } };
  }

  const normalizedRows = rawRows.map((r) => mapColumns(r, columnMap));
  const emails = normalizedRows.map((u) => sanitizeSpreadsheetInput(u?.email).toLowerCase()).filter(Boolean);
  const sids = normalizedRows.map((u) => sanitizeSpreadsheetInput(u?.student_id || u?.usn)).filter(Boolean);
  const eids = normalizedRows.map((u) => sanitizeSpreadsheetInput(u?.employee_id)).filter(Boolean);

  const scopeFilter = tenant?.collegeId ? { college_id: tenant.collegeId } : {};
  const [existingEmails, existingSids, existingEids] = await Promise.all([
    emails.length ? User.find({ email: { $in: emails } }, 'email').lean() : [],
    sids.length ? User.find({ ...scopeFilter, $or: [{ student_id: { $in: sids } }, { usn: { $in: sids } }] }, 'student_id usn').lean() : [],
    eids.length ? User.find({ ...scopeFilter, employee_id: { $in: eids } }, 'employee_id').lean() : [],
  ]);

  const existingEmailSet = new Set(existingEmails.map((u) => u.email.toLowerCase()));
  const existingSidSet = new Set(existingSids.flatMap((u) => [u.student_id, u.usn].filter(Boolean)));
  const existingEidSet = new Set(existingEids.map((u) => u.employee_id).filter(Boolean));
  const seenEmails = new Set();
  const seenSids = new Set();
  const seenEids = new Set();

  const valid = [];
  const errors = [];

  normalizedRows.forEach((u, idx) => {
    const rowNum = idx + 1;
    const rawEmail = String(u?.email || '').trim();
    const rawName = String(u?.full_name || '').trim();

    if (/^[=+\-@]/.test(rawEmail) || /^[=+\-@]/.test(rawName)) {
      errors.push({ row: rowNum, email: sanitizeSpreadsheetInput(rawEmail), reason: 'Blocked potentially unsafe formula prefix' });
      return;
    }

    const email = sanitizeSpreadsheetInput(rawEmail).toLowerCase();
    const fullName = sanitizeSpreadsheetInput(rawName);
    const sid = sanitizeSpreadsheetInput(u?.student_id || u?.usn);
    const eid = sanitizeSpreadsheetInput(u?.employee_id);
    const targetRole = sanitizeSpreadsheetInput(u?.role || defaultRole || 'student').toLowerCase();

    if (!isEmailValid(email)) {
      errors.push({ row: rowNum, email, reason: 'Invalid or missing email address' });
      return;
    }
    if (!fullName) {
      errors.push({ row: rowNum, email, reason: 'Missing full_name' });
      return;
    }
    if (!INSTITUTIONAL_USER_ROLES.includes(targetRole)) {
      errors.push({ row: rowNum, email, reason: `Unsupported role "${targetRole}"` });
      return;
    }
    if (String(callerRole || '').toLowerCase() !== 'super_admin' && ['admin', 'super_admin'].includes(targetRole)) {
      errors.push({ row: rowNum, email, reason: 'Forbidden to import administrative role' });
      return;
    }
    if (!tenant?.isSuperAdmin && u?.college && tenant?.collegeName && String(u.college).trim().toLowerCase() !== tenant.collegeName.toLowerCase()) {
      errors.push({ row: rowNum, email, reason: 'Cross-institution import blocked' });
      return;
    }
    if (existingEmailSet.has(email) || seenEmails.has(email)) {
      errors.push({ row: rowNum, email, reason: 'Duplicate email' });
      return;
    }
    if (sid && (existingSidSet.has(sid) || seenSids.has(sid))) {
      errors.push({ row: rowNum, email, reason: `Duplicate institutional student ID (${sid})` });
      return;
    }
    if (eid && (existingEidSet.has(eid) || seenEids.has(eid))) {
      errors.push({ row: rowNum, email, reason: `Duplicate employee ID (${eid})` });
      return;
    }

    seenEmails.add(email);
    if (sid) seenSids.add(sid);
    if (eid) seenEids.add(eid);

    valid.push({
      row: rowNum,
      email,
      full_name: fullName,
      role: targetRole,
      student_id: sid || undefined,
      roll_number: sanitizeSpreadsheetInput(u?.roll_number),
      employee_id: eid || undefined,
      department: sanitizeSpreadsheetInput(u?.department),
      course: sanitizeSpreadsheetInput(u?.course),
      semester: sanitizeSpreadsheetInput(u?.semester),
      section: sanitizeSpreadsheetInput(u?.section),
      academic_year: sanitizeSpreadsheetInput(u?.academic_year),
      designation: sanitizeSpreadsheetInput(u?.designation),
      campus: sanitizeSpreadsheetInput(u?.campus) || 'Main Campus',
      phone: sanitizeSpreadsheetInput(u?.phone),
    });
  });

  const failedCsvLines = ['Row,Email,Reason', ...errors.map((e) => [e.row, e.email, e.reason].map(csvCell).join(','))];

  return {
    status: 200,
    body: {
      success: true,
      total: normalizedRows.length,
      valid_count: valid.length,
      error_count: errors.length,
      valid_preview: valid.slice(0, 50),
      valid_rows: valid,
      errors,
      failed_rows_csv: errors.length > 0 ? failedCsvLines.join('\n') : '',
    },
  };
}

async function confirmImport({ users, csvText, columnMap, defaultRole = 'student', issueInvites = false, tenant, actorEmail, callerRole, ip = '0.0.0.0' }) {
  const preview = await previewImport({ users, csvText, columnMap, defaultRole, tenant, callerRole });
  if (preview.status !== 200) return preview;

  const { valid_rows: validRows, errors: skipped } = preview.body;
  const resolvedCollege = tenant?.collegeName || '';
  const resolvedCollegeId = tenant?.collegeId || undefined;
  const now = new Date();
  const outcomes = [];

  for (const err of skipped) {
    outcomes.push({ email: err.email || 'unknown', status: 'failed', reason: err.reason });
  }

  let insertedCount = 0;
  const recordsToInsert = [];
  for (const row of validRows) {
    // Non-predictable cryptographic placeholder hash until onboarding acceptance / reset
    const entropySecret = crypto.randomBytes(24).toString('hex');
    const passHash = await authService.hashPassword(entropySecret);
    recordsToInsert.push({
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      password: passHash,
      college: resolvedCollege,
      college_id: resolvedCollegeId,
      department: row.department || '',
      course: row.course || '',
      semester: row.semester || '',
      section: row.section || '',
      academic_year: row.academic_year || '',
      campus: row.campus || 'Main Campus',
      student_id: row.student_id || '',
      usn: row.student_id || '',
      roll_number: row.roll_number || '',
      employee_id: row.employee_id || '',
      designation: row.designation || '',
      phone: row.phone || '',
      account_status: issueInvites ? 'invited' : 'active',
      setup_completed: false,
      invited_at: issueInvites ? now : null,
      invited_by: issueInvites ? actorEmail : null,
      institutions: resolvedCollegeId
        ? [{
            college_id: resolvedCollegeId,
            college_name: resolvedCollege,
            role: row.role,
            department: row.department || '',
            course: row.course || '',
            section: row.section || '',
            semester: row.semester || '',
            campus: row.campus || 'Main Campus',
            status: issueInvites ? 'invited' : 'active',
            joined_at: now,
          }]
        : [],
    });
  }

  if (recordsToInsert.length > 0) {
    try {
      const inserted = await User.insertMany(recordsToInsert, { ordered: false });
      insertedCount = inserted.length;
      for (const doc of inserted) {
        outcomes.push({ email: doc.email, id: doc._id.toString(), status: 'created' });
      }
    } catch (insertErr) {
      if (insertErr.writeErrors && Array.isArray(insertErr.writeErrors)) {
        insertedCount = insertErr.insertedDocs ? insertErr.insertedDocs.length : Math.max(0, recordsToInsert.length - insertErr.writeErrors.length);
        const failedEmails = new Set();
        for (const we of insertErr.writeErrors) {
          const email = we.err?.op?.email || 'duplicate';
          failedEmails.add(email);
          const reason = we.err?.errmsg || 'Duplicate key or write error';
          skipped.push({ email, reason });
          outcomes.push({ email, status: 'failed', reason });
        }
        for (const r of recordsToInsert) {
          if (!failedEmails.has(r.email)) {
            outcomes.push({ email: r.email, status: 'created' });
          }
        }
      } else {
        throw insertErr;
      }
    }
  }

  if (issueInvites && insertedCount > 0) {
    const createdEmails = outcomes.filter((o) => o.status === 'created').map((o) => o.email);
    const invDocs = createdEmails.map((em) => {
      const row = recordsToInsert.find((r) => r.email === em);
      const tokenHash = crypto.createHash('sha256').update(crypto.randomBytes(24).toString('hex')).digest('hex');
      return {
        token_hash: tokenHash,
        email: em,
        role: row?.role || defaultRole,
        college_id: resolvedCollegeId,
        college_name: resolvedCollege,
        department: row?.department || undefined,
        invited_by: actorEmail,
        status: 'pending',
        expires_at: new Date(Date.now() + 72 * 3600 * 1000),
      };
    });
    await Invitation.insertMany(invDocs, { ordered: false }).catch(() => { });
  }

  await auditService.log('USERS_BULK_IMPORTED', actorEmail, callerRole, {
    total_received: preview.body.total,
    inserted_count: insertedCount,
    skipped_count: skipped.length,
    college_id: resolvedCollegeId || null,
  }, ip, { module: 'ADMIN', collegeId: resolvedCollegeId || null });

  const failedCsvLines = ['Row,Email,Reason', ...skipped.map((e, idx) => [e.row || idx + 1, e.email, e.reason].map(csvCell).join(','))];

  return {
    status: 201,
    body: {
      success: insertedCount > 0 && skipped.length === 0,
      partial_success: insertedCount > 0 && skipped.length > 0,
      total_received: preview.body.total,
      inserted_count: insertedCount,
      skipped_count: skipped.length,
      failed_count: skipped.length,
      skipped,
      outcomes,
      failed_rows_csv: skipped.length > 0 ? failedCsvLines.join('\n') : '',
      message: `Import processed: ${insertedCount} created, ${skipped.length} failed/skipped.`,
    },
  };
}

module.exports = {
  parseDelimitedText,
  getImportTemplate,
  previewImport,
  confirmImport,
};

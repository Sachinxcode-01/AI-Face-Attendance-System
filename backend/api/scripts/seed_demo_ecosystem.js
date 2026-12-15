'use strict';

const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../.env') });

const passwordService = require('../src/modules/auth/credentials/password.service');
const College = require('../src/models/College');
const Department = require('../src/models/Department');
const Course = require('../src/models/Course');
const Section = require('../src/models/Section');
const Subject = require('../src/models/Subject');
const AcademicYear = require('../src/models/AcademicYear');
const AcademicTerm = require('../src/models/AcademicTerm');
const User = require('../src/models/User');
const GuardianRelationship = require('../src/models/GuardianRelationship');
const FacultyTeachingAssignment = require('../src/models/FacultyTeachingAssignment');
const Timetable = require('../src/models/Timetable');
const Session = require('../src/models/Session');
const Attendance = require('../src/models/Attendance');
const Leave = require('../src/models/Leave');
const AttendanceDispute = require('../src/models/AttendanceDispute');
const BiometricProfile = require('../src/models/BiometricProfile');
const FaceRecognitionMetrics = require('../src/models/FaceRecognitionMetrics');
const CampusDevice = require('../src/models/CampusDevice');
const SecurityLog = require('../src/models/SecurityLog');
const Announcement = require('../src/models/Announcement');
const Holiday = require('../src/models/Holiday');
const Notification = require('../src/models/Notification');
const SystemAuditLog = require('../src/models/SystemAuditLog');

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'demo1234';

function makeNormalizedEmbedding(seedStr) {
  const vec = [];
  let sumSq = 0;
  for (let i = 0; i < 512; i++) {
    const h = crypto.createHash('sha256').update(`${seedStr}:${i}`).digest();
    const val = (h.readInt16BE(0) / 32768);
    vec.push(val);
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

function getRecentWeekdays(count) {
  const days = [];
  const cursor = new Date();
  cursor.setUTCHours(9, 0, 0, 0);
  // Start from yesterday so today can host a live/upcoming session without overlapping
  cursor.setUTCDate(cursor.getUTCDate() - 1);
  while (days.length < count) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      days.push(new Date(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return days.reverse();
}

async function seedDemoEcosystem() {
  const mongoUrl = process.env.MONGODB_URL || process.env.MONGO_URI || 'mongodb://localhost:27017/smartface';
  const dbName = process.env.DATABASE_NAME || 'smartface';

  console.log('Connecting to MongoDB...');
  await mongoose.connect(mongoUrl, { dbName, serverSelectionTimeoutMS: 10000 });
  console.log(`Connected to database: ${mongoose.connection.name}`);

  // 1. Ensure Primary & Secondary Colleges
  const semesterEnd = new Date(Date.now() + 75 * 86400000);
  const sfit = await College.findOneAndUpdate(
    { code: 'SFIT' },
    {
      $set: {
        name: 'SmartFace Institute of Technology',
        code: 'SFIT',
        address: 'Knowledge City, Tech Corridor, Bengaluru, India',
        domain: 'smartface.pro',
        admin_email: 'admin@smartface.pro',
        is_active: true,
        lifecycle_status: 'active',
        departments: [
          'Artificial Intelligence & Data Science',
          'Computer Science & Engineering',
          'Electronics & Communication Engineering',
          'Information Science & Engineering',
        ],
        attendance_policy: {
          min_percentage: 75,
          approved_leave_counts_as_present: false,
          excused_counts_as_present: true,
          late_counts_as_present: true,
          dispute_deadline_days: 14,
          allow_leave_withdrawal: true,
          timezone: 'Asia/Kolkata',
          academic_year: '2026-2027',
          current_semester: '6th',
          semester_end_date: semesterEnd,
        },
        biometric_config: {
          similarity_threshold: 0.65,
          liveness_required: true,
          retention_days: 365,
          updated_at: new Date(),
          updated_by: 'admin@smartface.pro',
        },
        subscription: {
          plan: 'enterprise',
          status: 'active',
          max_students: 50000,
          max_teachers: 1000,
        },
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
  const sfitId = sfit._id.toString();

  await College.findOneAndUpdate(
    { code: 'REC' },
    {
      $setOnInsert: {
        name: 'Rajalakshmi Engineering College',
        code: 'REC',
        address: 'Rajalakshmi Nagar, Thandalam, Chennai, India',
        domain: 'rec.edu',
        admin_email: 'registrar@rec.edu',
        is_active: true,
        lifecycle_status: 'active',
        subscription: { plan: 'standard', status: 'active', max_students: 15000, max_teachers: 400 },
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
  console.log(`Colleges ready: SFIT (${sfitId}) & REC`);

  // 2. Academic Year & Active Term for SFIT
  const academicYear = await AcademicYear.findOneAndUpdate(
    { college_id: sfit._id, name: '2026-2027' },
    {
      $set: {
        college_id: sfit._id,
        name: '2026-2027',
        start_date: new Date('2026-07-01T00:00:00Z'),
        end_date: new Date('2027-06-30T23:59:59Z'),
        status: 'active',
        activated_at: new Date('2026-07-01T00:00:00Z'),
        created_by: 'admin@smartface.pro',
      },
    },
    { upsert: true, returnDocument: 'after' }
  );

  // 3. Departments, Courses, Sections & Subjects for SFIT
  const deptAi = await Department.findOneAndUpdate(
    { college_id: sfit._id, code: 'AI' },
    { $set: { college_id: sfit._id, name: 'Artificial Intelligence & Data Science', code: 'AI', status: 'active' } },
    { upsert: true, returnDocument: 'after' }
  );
  const deptCse = await Department.findOneAndUpdate(
    { college_id: sfit._id, code: 'CSE' },
    { $set: { college_id: sfit._id, name: 'Computer Science & Engineering', code: 'CSE', status: 'active' } },
    { upsert: true, returnDocument: 'after' }
  );

  const courseAi = await Course.findOneAndUpdate(
    { department_id: deptAi._id, code: 'BTAI' },
    {
      $set: {
        department_id: deptAi._id,
        name: 'B.Tech AI & Data Science',
        code: 'BTAI',
        course_code: 'SFIT-BTAI',
        credits: 24,
        duration_years: 4,
        total_semesters: 8,
        status: 'active',
      },
    },
    { upsert: true, returnDocument: 'after', strict: false }
  );
  const courseCse = await Course.findOneAndUpdate(
    { department_id: deptCse._id, code: 'BTCSE' },
    {
      $set: {
        department_id: deptCse._id,
        name: 'B.Tech Computer Science & Engineering',
        code: 'BTCSE',
        course_code: 'SFIT-BTCSE',
        credits: 24,
        duration_years: 4,
        total_semesters: 8,
        status: 'active',
      },
    },
    { upsert: true, returnDocument: 'after', strict: false }
  );

  const academicTerm = await AcademicTerm.findOneAndUpdate(
    { college_id: sfit._id, academic_year: '2026-2027', name: 'Semester 6 (Even 2026-2027)' },
    {
      $set: {
        college_id: sfit._id,
        academic_year_id: academicYear._id,
        programme_id: courseAi._id,
        name: 'Semester 6 (Even 2026-2027)',
        term_number: 6,
        term_type: 'semester',
        academic_year: '2026-2027',
        start_date: new Date('2026-08-01T00:00:00Z'),
        end_date: semesterEnd,
        status: 'active',
        activated_at: new Date('2026-08-01T00:00:00Z'),
        created_by: 'admin@smartface.pro',
      },
    },
    { upsert: true, returnDocument: 'after' }
  );

  const secAi = await Section.findOneAndUpdate(
    { course_id: courseAi._id, name: 'A', semester: 6, academic_year: '2026-2027' },
    {
      $set: {
        course_id: courseAi._id,
        name: 'A',
        code: 'AI-6A',
        semester: 6,
        academic_year: '2026-2027',
        term_id: academicTerm._id,
        coordinator_email: 'teacher@smartface.pro',
        classroom: 'AI Lab 4',
        capacity: 60,
        enrolled_count: 42,
        status: 'active',
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
  const secCse = await Section.findOneAndUpdate(
    { course_id: courseCse._id, name: 'A', semester: 6, academic_year: '2026-2027' },
    {
      $set: {
        course_id: courseCse._id,
        name: 'A',
        code: 'CSE-6A',
        semester: 6,
        academic_year: '2026-2027',
        term_id: academicTerm._id,
        coordinator_email: 'teacher@smartface.pro',
        classroom: 'Room 401',
        capacity: 60,
        enrolled_count: 48,
        status: 'active',
      },
    },
    { upsert: true, returnDocument: 'after' }
  );

  const subjectDefs = [
    { name: 'Deep Learning & Vision', code: 'AI-601', dept: deptAi, course: courseAi, sections: ['AI-6A', 'A'], room: 'AI Lab 4' },
    { name: 'Machine Learning', code: 'AI-602', dept: deptAi, course: courseAi, sections: ['AI-6A', 'A'], room: 'Room 302' },
    { name: 'Cloud Architecture', code: 'AI-603', dept: deptAi, course: courseAi, sections: ['AI-6A', 'A'], room: 'Room 401' },
    { name: 'AI Ethics & Cyber Security', code: 'AI-604', dept: deptAi, course: courseAi, sections: ['AI-6A', 'A'], room: 'Auditorium B' },
    { name: 'Computer Networks', code: 'AI-605', dept: deptAi, course: courseAi, sections: ['AI-6A', 'A'], room: 'Room 204' },
    { name: 'Compiler Design', code: 'CSE-601', dept: deptCse, course: courseCse, sections: ['CSE-6A', 'A'], room: 'LH-A' },
  ];

  const subjectDocs = {};
  for (const s of subjectDefs) {
    const doc = await Subject.findOneAndUpdate(
      { college_id: sfit._id, code: s.code },
      {
        $set: {
          college_id: sfit._id,
          department_id: s.dept._id,
          course_id: s.course._id,
          name: s.name,
          code: s.code,
          semester: 6,
          category: 'core',
          delivery_mode: s.code === 'AI-601' ? 'hybrid' : 'theory',
          credits: 4,
          assigned_teachers: ['teacher@smartface.pro'],
          assigned_sections: s.sections,
          status: 'active',
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    subjectDocs[s.code] = doc;
  }
  console.log(`Academic hierarchy ready: ${Object.keys(subjectDocs).length} SFIT subjects`);

  // 4. Provision & Synchronize All 5 Demo Role Accounts (+ Alice & Charlie)
  const demoPasswordHash = await passwordService.hashPassword(DEMO_PASSWORD);

  const demoUsers = [
    {
      email: 'bob@smartface.pro',
      full_name: 'Bob Dylan',
      role: 'student',
      student_id: 'AI2405',
      roll_number: 'AI2405',
      usn: 'AI2405',
      department: 'Artificial Intelligence & Data Science',
      course: 'B.Tech AI & Data Science',
      semester: '6th',
      section: 'A',
      academic_year: '2026-2027',
      phone: '+1 (555) 014-2242',
      parent_details: 'parent@smartface.pro',
      biometric_registered: true,
      avatar_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    {
      email: 'alice@smartface.pro',
      full_name: 'Alice Cooper',
      role: 'student',
      student_id: 'CS2301',
      roll_number: 'CS2301',
      usn: 'CS2301',
      department: 'Computer Science & Engineering',
      course: 'B.Tech Computer Science & Engineering',
      semester: '6th',
      section: 'A',
      academic_year: '2026-2027',
      phone: '+1 (555) 014-1102',
      parent_details: 'parent@smartface.pro',
      biometric_registered: true,
      avatar_url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
    },
    {
      email: 'charlie@smartface.pro',
      full_name: 'Charlie Parker',
      role: 'student',
      student_id: 'CS2312',
      roll_number: 'CS2312',
      usn: 'CS2312',
      department: 'Computer Science & Engineering',
      course: 'B.Tech Computer Science & Engineering',
      semester: '6th',
      section: 'A',
      academic_year: '2026-2027',
      phone: '+1 (555) 014-3312',
      biometric_registered: false,
      avatar_url: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=150&auto=format&fit=crop&q=80',
    },
    {
      email: 'teacher@smartface.pro',
      full_name: 'Prof. Marcus Vance',
      role: 'teacher',
      employee_id: 'EMP-CSE-2024',
      department: 'Computer Science & Engineering',
      designation: 'Associate Professor & AI Lab Director',
      specialization: 'Computer Vision & Deep Learning',
      qualification: 'Ph.D. Artificial Intelligence',
      experience: '11 Years',
      academic_year: '2026-2027',
      assigned_subjects: subjectDefs.map((s) => `${s.name} (${s.code})`),
      assigned_sections: ['AI-6A', 'CSE-6A'],
      phone: '+1 (555) 019-8831',
      biometric_registered: true,
      avatar_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80',
    },
    {
      email: 'admin@smartface.pro',
      full_name: 'System Administrator (SFIT)',
      role: 'admin',
      employee_id: 'ADM-SFIT-001',
      department: 'Administration',
      designation: 'Head of Campus Operations',
      academic_year: '2026-2027',
      phone: '+1 (555) 010-7712',
      biometric_registered: true,
      avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    },
    {
      email: 'parent@smartface.pro',
      full_name: 'Robert & Sarah Cooper',
      role: 'parent',
      phone: '+1 (555) 016-4490',
      children: ['bob@smartface.pro', 'alice@smartface.pro'],
      linked_children: [
        { email: 'bob@smartface.pro', full_name: 'Bob Dylan', student_id: 'AI2405' },
        { email: 'alice@smartface.pro', full_name: 'Alice Cooper', student_id: 'CS2301' },
      ],
      biometric_registered: false,
      avatar_url: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&auto=format&fit=crop&q=80',
    },
    {
      email: 'superadmin@smartface.pro',
      full_name: 'Dr. Evelyn Cross (Global Overseer)',
      role: 'super_admin',
      employee_id: 'SUP-ROOT-001',
      department: 'Governance & Institutional Oversight',
      designation: 'Chief Academic Officer & Platform Overseer',
      academic_year: '2026-2027',
      phone: '+1 (555) 999-0000',
      biometric_registered: true,
      avatar_url: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80',
    },
  ];

  const userDocs = {};
  for (const u of demoUsers) {
    const doc = await User.findOneAndUpdate(
      { email: u.email },
      {
        $set: {
          ...u,
          college: 'SmartFace Institute of Technology',
          college_id: sfitId,
          campus: 'Main Campus',
          account_status: 'active',
          email_verified: true,
          setup_completed: true,
          password: demoPasswordHash,
          failedLoginAttempts: 0,
          lockoutUntil: null,
          loginProgressiveDelay: 0,
          profilePhotoUrl: u.avatar_url,
          'mfa.enabled': false,
          institutions: [
            {
              college_id: sfitId,
              college_name: 'SmartFace Institute of Technology',
              role: u.role,
              department: u.department || '',
              course: u.course || '',
              section: u.section || '',
              semester: u.semester || '',
              campus: 'Main Campus',
              status: 'active',
            },
          ],
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    userDocs[u.email] = doc;
  }
  console.log(`Synced ${Object.keys(userDocs).length} demo users (password: ${DEMO_PASSWORD})`);

  // 5. Link Parent <-> Wards in GuardianRelationship
  const now = new Date();
  for (const [idx, stuEmail] of ['bob@smartface.pro', 'alice@smartface.pro'].entries()) {
    await GuardianRelationship.findOneAndUpdate(
      { parent_email: 'parent@smartface.pro', student_email: stuEmail },
      {
        $set: {
          parent_email: 'parent@smartface.pro',
          student_email: stuEmail,
          college_id: sfitId,
          relationship_type: idx === 0 ? 'father' : 'mother',
          status: 'active',
          verification_method: 'admin_approval',
          consent_granted: true,
          consent_granted_at: now,
          consent_granted_by: stuEmail,
          approved_by: 'admin@smartface.pro',
          approved_at: now,
          permissions: {
            view_attendance: true,
            view_timetable: true,
            view_leaves: true,
            submit_leave: true,
            submit_dispute: true,
            download_reports: true,
            use_nexa: true,
          },
          updated_at: now,
        },
        $unset: { revoked_at: '', revoked_by: '', revocation_reason: '' },
      },
      { upsert: true, returnDocument: 'after' }
    );
  }
  console.log('Guardian relationships active for parent@smartface.pro -> bob & alice');

  // 6. Faculty Teaching Assignments
  const teacherUser = userDocs['teacher@smartface.pro'];
  for (const s of subjectDefs) {
    const subjDoc = subjectDocs[s.code];
    const secDoc = s.dept.code === 'CSE' ? secCse : secAi;
    await FacultyTeachingAssignment.findOneAndUpdate(
      {
        college_id: sfit._id,
        faculty_user_id: teacherUser._id,
        subject_id: subjDoc._id,
        section_id: secDoc._id,
      },
      {
        $set: {
          college_id: sfit._id,
          faculty_user_id: teacherUser._id,
          faculty_email: 'teacher@smartface.pro',
          department_id: s.dept._id,
          programme_id: s.course._id,
          subject_id: subjDoc._id,
          section_id: secDoc._id,
          term_id: academicTerm._id,
          academic_year: '2026-2027',
          subject_name: s.name,
          subject_code: s.code,
          section_name: secDoc.code,
          responsibility: 'primary_lecturer',
          weekly_hours: 4,
          status: 'active',
          approved_by: 'admin@smartface.pro',
          approved_at: now,
        },
      },
      { upsert: true }
    );
  }

  // 7. Timetable (Clean non-conflicting SFIT schedule for AI_6_A & CSE_6_A)
  // Remove legacy stale slots for these demo keys first to guarantee unique-index safety
  await Timetable.deleteMany({
    user_id: {
      $in: [
        'AI_6_A',
        'ARTIFICIAL INTELLIGENCE & DATA SCIENCE_6TH_A',
        'CSE_6_A',
        'COMPUTER SCIENCE & ENGINEERING_6_A',
        'COMPUTER SCIENCE & ENGINEERING_6TH_A',
        'teacher@smartface.pro',
      ],
    },
  });

  const timetableSlots = [
    // Bob's AI_6_A schedule (Mon-Sat)
    { user_id: 'AI_6_A', subject: 'Deep Learning & Vision (AI-601)', subject_code: 'AI-601', day: 'Monday', time: '09:00 AM - 10:30 AM', start_time: '09:00', end_time: '10:30', duration_minutes: 90, room: 'AI Lab 4', session_type: 'lab' },
    { user_id: 'AI_6_A', subject: 'Machine Learning (AI-602)', subject_code: 'AI-602', day: 'Tuesday', time: '09:00 AM - 10:30 AM', start_time: '09:00', end_time: '10:30', duration_minutes: 90, room: 'Room 302', session_type: 'lecture' },
    { user_id: 'AI_6_A', subject: 'Cloud Architecture (AI-603)', subject_code: 'AI-603', day: 'Wednesday', time: '09:00 AM - 10:30 AM', start_time: '09:00', end_time: '10:30', duration_minutes: 90, room: 'Room 401', session_type: 'lecture' },
    { user_id: 'AI_6_A', subject: 'AI Ethics & Cyber Security (AI-604)', subject_code: 'AI-604', day: 'Thursday', time: '09:00 AM - 10:30 AM', start_time: '09:00', end_time: '10:30', duration_minutes: 90, room: 'Auditorium B', session_type: 'lecture' },
    { user_id: 'AI_6_A', subject: 'Computer Networks (AI-605)', subject_code: 'AI-605', day: 'Friday', time: '09:00 AM - 10:30 AM', start_time: '09:00', end_time: '10:30', duration_minutes: 90, room: 'Room 204', session_type: 'lecture' },
    { user_id: 'AI_6_A', subject: 'Deep Learning & Vision (AI-601)', subject_code: 'AI-601', day: 'Saturday', time: '09:30 AM - 11:00 AM', start_time: '09:30', end_time: '11:00', duration_minutes: 90, room: 'AI Lab 4', session_type: 'practical' },
    // Alice's CSE_6_A schedule (different afternoon times so teacher_email + day + time never collides)
    { user_id: 'COMPUTER SCIENCE & ENGINEERING_6_A', subject: 'Compiler Design (CSE-601)', subject_code: 'CSE-601', day: 'Monday', time: '11:00 AM - 12:30 PM', start_time: '11:00', end_time: '12:30', duration_minutes: 90, room: 'LH-A', session_type: 'lecture' },
    { user_id: 'COMPUTER SCIENCE & ENGINEERING_6_A', subject: 'Machine Learning (AI-602)', subject_code: 'AI-602', day: 'Tuesday', time: '11:00 AM - 12:30 PM', start_time: '11:00', end_time: '12:30', duration_minutes: 90, room: 'Room 302', session_type: 'lecture' },
    { user_id: 'COMPUTER SCIENCE & ENGINEERING_6_A', subject: 'Cloud Architecture (AI-603)', subject_code: 'AI-603', day: 'Wednesday', time: '11:00 AM - 12:30 PM', start_time: '11:00', end_time: '12:30', duration_minutes: 90, room: 'Room 401', session_type: 'lecture' },
    { user_id: 'COMPUTER SCIENCE & ENGINEERING_6_A', subject: 'AI Ethics & Cyber Security (AI-604)', subject_code: 'AI-604', day: 'Thursday', time: '11:00 AM - 12:30 PM', start_time: '11:00', end_time: '12:30', duration_minutes: 90, room: 'Auditorium B', session_type: 'lecture' },
    { user_id: 'COMPUTER SCIENCE & ENGINEERING_6_A', subject: 'Computer Networks (AI-605)', subject_code: 'AI-605', day: 'Friday', time: '11:00 AM - 12:30 PM', start_time: '11:00', end_time: '12:30', duration_minutes: 90, room: 'Room 204', session_type: 'lecture' },
  ];

  for (const slot of timetableSlots) {
    const subjDoc = subjectDocs[slot.subject_code];
    await Timetable.create({
      ...slot,
      college_id: sfitId,
      teacher_email: 'teacher@smartface.pro',
      faculty_name: 'Prof. Marcus Vance',
      semester: '6th',
      academic_year: '2026-2027',
      subject_id: subjDoc?._id?.toString() || '',
      section_id: slot.user_id.startsWith('AI_') ? secAi._id.toString() : secCse._id.toString(),
      term_id: academicTerm._id.toString(),
      status: 'published',
      published_at: now,
      published_by: 'admin@smartface.pro',
    });
  }
  console.log(`Seeded ${timetableSlots.length} published SFIT timetable slots.`);

  // 8. Seed Realistic Sessions & Attendance History for Bob, Alice & Charlie
  // First clear previously seeded demo sessions/attendance for clean repeatability
  const existingDemoSessions = await Session.find({
    teacher_id: 'teacher@smartface.pro',
    qr_code: { $regex: /^DEMO_SFIT_/ },
  }).select('_id').lean();
  const existingDemoSessionIds = existingDemoSessions.map((s) => s._id.toString());
  if (existingDemoSessionIds.length > 0) {
    await Attendance.deleteMany({ session_id: { $in: existingDemoSessionIds } });
    await Session.deleteMany({ _id: { $in: existingDemoSessionIds } });
  }

  const weekdays = getRecentWeekdays(15);
  const subjectsForHistory = [
    { name: 'Deep Learning & Vision (AI-601)', code: 'AI-601', room: 'AI Lab 4' },
    { name: 'Machine Learning (AI-602)', code: 'AI-602', room: 'Room 302' },
    { name: 'Cloud Architecture (AI-603)', code: 'AI-603', room: 'Room 401' },
    { name: 'AI Ethics & Cyber Security (AI-604)', code: 'AI-604', room: 'Auditorium B' },
    { name: 'Computer Networks (AI-605)', code: 'AI-605', room: 'Room 204' },
  ];

  let bobDisputeSession = null;
  let totalAttInserted = 0;

  for (let i = 0; i < weekdays.length; i++) {
    const dayDate = weekdays[i];
    const subj = subjectsForHistory[i % subjectsForHistory.length];
    const subjDoc = subjectDocs[subj.code];

    const startTime = new Date(dayDate);
    startTime.setUTCHours(4, 0, 0, 0); // 09:30 AM IST

    const sessionDoc = await Session.create({
      teacher_id: 'teacher@smartface.pro',
      college_id: sfitId,
      department: 'Artificial Intelligence & Data Science',
      department_id: deptAi._id,
      programme_id: courseAi._id,
      subject: subj.name,
      subject_code: subj.code,
      subject_id: subjDoc._id,
      section: 'A',
      section_id: secAi._id,
      semester: '6th',
      class_key: 'AI_6_A',
      academic_year: '2026-2027',
      academic_year_id: academicYear._id,
      academic_term_id: academicTerm._id,
      session_type: subj.code === 'AI-601' ? 'lab' : 'lecture',
      room: subj.room,
      duration: '1 Hour 30 Mins',
      duration_minutes: 90,
      start_time: startTime,
      closed_at: new Date(startTime.getTime() + 90 * 60 * 1000),
      status: 'closed',
      is_active: false,
      qr_code: `DEMO_SFIT_PAST_${i + 1}`,
      verification_methods: ['face', 'qr', 'manual'],
    });

    // Bob: present on 13/15 (~86.7%), 1 Late, 1 Absent (to demonstrate dispute + safe-bunk)
    const bobStatus = i === 4 ? 'Absent' : (i === 9 ? 'Late' : 'Present');
    const bobMethod = i % 3 === 0 ? 'qr' : 'face';
    const bobConf = bobMethod === 'face' ? Number((0.94 + (i % 5) * 0.01).toFixed(3)) : null;

    if (bobStatus === 'Absent') {
      bobDisputeSession = { session: sessionDoc, subject: subj.name, date: startTime };
    }

    const bobAtt = await Attendance.create({
      student_email: 'bob@smartface.pro',
      session_id: sessionDoc._id.toString(),
      college_id: sfitId,
      department: 'Artificial Intelligence & Data Science',
      department_id: deptAi._id,
      programme_id: courseAi._id,
      section: 'A',
      section_id: secAi._id,
      subject_id: subjDoc._id,
      faculty_email: 'teacher@smartface.pro',
      academic_year: '2026-2027',
      academic_year_id: academicYear._id,
      academic_term_id: academicTerm._id,
      timestamp: new Date(startTime.getTime() + 4 * 60 * 1000),
      status: bobStatus,
      verified_by: bobMethod,
      source: bobMethod,
      confidence: bobConf,
      lighting_quality: 'Good',
      face_visibility: 'Excellent',
      subject: subj.name,
      semester: '6th',
      receipt_id: `SF-DEMO-BOB-${i + 1}`,
    });
    totalAttInserted++;

    // Alice: present 14/15 (~93.3%)
    const aliceStatus = i === 6 ? 'Absent' : 'Present';
    const aliceMethod = i % 2 === 0 ? 'face' : 'qr';
    const aliceConf = aliceMethod === 'face' ? 0.972 : null;
    await Attendance.create({
      student_email: 'alice@smartface.pro',
      session_id: sessionDoc._id.toString(),
      college_id: sfitId,
      department: 'Computer Science & Engineering',
      department_id: deptCse._id,
      programme_id: courseCse._id,
      section: 'A',
      section_id: secCse._id,
      subject_id: subjDoc._id,
      faculty_email: 'teacher@smartface.pro',
      academic_year: '2026-2027',
      academic_year_id: academicYear._id,
      academic_term_id: academicTerm._id,
      timestamp: new Date(startTime.getTime() + 3 * 60 * 1000),
      status: aliceStatus,
      verified_by: aliceMethod,
      source: aliceMethod,
      confidence: aliceConf,
      lighting_quality: 'Good',
      face_visibility: 'Excellent',
      subject: subj.name,
      semester: '6th',
      receipt_id: `SF-DEMO-ALC-${i + 1}`,
    });
    totalAttInserted++;

    // Charlie: 10/15 (66.7% -> triggers At-Risk analytics for Teacher & Admin)
    const charlieStatus = i % 3 === 0 ? 'Absent' : 'Present';
    await Attendance.create({
      student_email: 'charlie@smartface.pro',
      session_id: sessionDoc._id.toString(),
      college_id: sfitId,
      department: 'Computer Science & Engineering',
      department_id: deptCse._id,
      programme_id: courseCse._id,
      section: 'A',
      section_id: secCse._id,
      subject_id: subjDoc._id,
      faculty_email: 'teacher@smartface.pro',
      academic_year: '2026-2027',
      academic_year_id: academicYear._id,
      academic_term_id: academicTerm._id,
      timestamp: new Date(startTime.getTime() + 5 * 60 * 1000),
      status: charlieStatus,
      verified_by: 'qr',
      source: 'qr',
      subject: subj.name,
      semester: '6th',
      receipt_id: `SF-DEMO-CHR-${i + 1}`,
    });
    totalAttInserted++;

    if (bobMethod === 'face' && bobConf) {
      await FaceRecognitionMetrics.findOneAndUpdate(
        { attendance_id: bobAtt._id },
        {
          $setOnInsert: {
            attendance_id: bobAtt._id,
            user_email: 'bob@smartface.pro',
            model_version: 'InsightFace-ArcFace-buffalo_l',
            confidence_score: bobConf,
            processing_time_ms: 118 + (i % 5) * 9,
            recognition_result: 'MATCH',
            liveness_score: 0.99,
            metadata: { college_id: sfitId, room: subj.room },
          },
        },
        { upsert: true }
      );
    }
  }

  // Create 1 Active Live Session right now for live QR/Check-in/Teacher Command Center demos
  const liveStart = new Date(Date.now() - 10 * 60 * 1000);
  const liveSession = await Session.create({
    teacher_id: 'teacher@smartface.pro',
    college_id: sfitId,
    department: 'Artificial Intelligence & Data Science',
    department_id: deptAi._id,
    programme_id: courseAi._id,
    subject: 'Deep Learning & Vision (AI-601)',
    subject_code: 'AI-601',
    subject_id: subjectDocs['AI-601']._id,
    section: 'A',
    section_id: secAi._id,
    semester: '6th',
    class_key: 'AI_6_A',
    academic_year: '2026-2027',
    academic_year_id: academicYear._id,
    academic_term_id: academicTerm._id,
    session_type: 'lecture',
    room: 'AI Lab 4',
    duration: '1 Hour 30 Mins',
    duration_minutes: 90,
    start_time: liveStart,
    expires_at: new Date(Date.now() + 80 * 60 * 1000),
    status: 'active',
    is_active: true,
    qr_code: `DEMO_SFIT_LIVE_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    qr_rotation_seconds: 15,
    verification_methods: ['face', 'qr', 'manual'],
  });
  // Alice already checked into the live session; Bob can check in live during demo!
  await Attendance.create({
    student_email: 'alice@smartface.pro',
    session_id: liveSession._id.toString(),
    college_id: sfitId,
    department: 'Computer Science & Engineering',
    department_id: deptCse._id,
    programme_id: courseCse._id,
    section: 'A',
    section_id: secCse._id,
    subject_id: subjectDocs['AI-601']._id,
    faculty_email: 'teacher@smartface.pro',
    academic_year: '2026-2027',
    academic_year_id: academicYear._id,
    academic_term_id: academicTerm._id,
    timestamp: new Date(Date.now() - 5 * 60 * 1000),
    status: 'Present',
    verified_by: 'face',
    source: 'face',
    confidence: 0.986,
    lighting_quality: 'Good',
    face_visibility: 'Excellent',
    subject: 'Deep Learning & Vision (AI-601)',
    semester: '6th',
    receipt_id: 'SF-DEMO-LIVE-ALC',
  });
  totalAttInserted++;
  console.log(`Seeded 15 historical sessions + 1 live active session + ${totalAttInserted} attendance records.`);

  // 9. Biometric Profiles (512-d normalized vectors)
  for (const email of ['bob@smartface.pro', 'alice@smartface.pro', 'teacher@smartface.pro', 'admin@smartface.pro']) {
    const u = userDocs[email];
    await BiometricProfile.findOneAndUpdate(
      { user_email: email },
      {
        $set: {
          user_email: email,
          user_id: u._id,
          embedding: makeNormalizedEmbedding(email),
          vector_version: 'arcface-insightface-512-v1',
          status: 'active',
          quality_score: 0.96,
          consent_given: true,
          consent_timestamp: now,
          updated_at: now,
        },
      },
      { upsert: true }
    );
  }

  // 10. Interconnected Leaves (Student -> Parent -> Teacher -> Admin)
  await Leave.findOneAndUpdate(
    { seed_id: 'demo-leave-bob-pending' },
    {
      $set: {
        seed_id: 'demo-leave-bob-pending',
        user_id: 'bob@smartface.pro',
        college_id: sfitId,
        reason: 'Attending Smart India Hackathon Regional Finals in Bengaluru',
        category: 'Academic',
        start_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        end_date: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
        duration_days: 3,
        status: 'Pending',
        approval_stage: 'teacher',
        department: 'Artificial Intelligence & Data Science',
        section: 'A',
        semester: '6th',
        remarks: 'Awaiting Faculty Advisor Review',
      },
    },
    { upsert: true }
  );

  await Leave.findOneAndUpdate(
    { seed_id: 'demo-leave-bob-approved' },
    {
      $set: {
        seed_id: 'demo-leave-bob-approved',
        user_id: 'bob@smartface.pro',
        college_id: sfitId,
        reason: 'IEEE Student Symposium Paper Presentation',
        category: 'Academic',
        start_date: new Date(Date.now() - 18 * 86400000).toISOString().slice(0, 10),
        end_date: new Date(Date.now() - 17 * 86400000).toISOString().slice(0, 10),
        duration_days: 2,
        status: 'Approved',
        approval_stage: 'completed',
        teacher_approved_by: 'teacher@smartface.pro',
        teacher_approved_at: new Date(Date.now() - 19 * 86400000),
        reviewed_by: 'teacher@smartface.pro',
        reviewed_at: new Date(Date.now() - 19 * 86400000),
        department: 'Artificial Intelligence & Data Science',
        section: 'A',
        semester: '6th',
        remarks: 'Approved with official conference participation letter.',
      },
    },
    { upsert: true }
  );

  await Leave.findOneAndUpdate(
    { seed_id: 'demo-leave-alice-approved' },
    {
      $set: {
        seed_id: 'demo-leave-alice-approved',
        user_id: 'alice@smartface.pro',
        college_id: sfitId,
        reason: 'Medical Rest — Viral Fever (Physician Note)',
        category: 'Medical',
        start_date: new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10),
        end_date: new Date(Date.now() - 9 * 86400000).toISOString().slice(0, 10),
        duration_days: 2,
        status: 'Approved',
        approval_stage: 'completed',
        teacher_approved_by: 'teacher@smartface.pro',
        reviewed_by: 'teacher@smartface.pro',
        department: 'Computer Science & Engineering',
        section: 'A',
        semester: '6th',
        remarks: 'Verified medical certificate.',
      },
    },
    { upsert: true }
  );

  // 11. Attendance Dispute for Bob (connects Student -> Parent -> Teacher -> Admin)
  if (bobDisputeSession) {
    await AttendanceDispute.deleteMany({ student_email: 'bob@smartface.pro' });
    await AttendanceDispute.create({
      student_email: 'bob@smartface.pro',
      session_id: bobDisputeSession.session._id.toString(),
      college_id: sfitId,
      subject: bobDisputeSession.subject,
      original_status: 'Absent',
      session_date: bobDisputeSession.date,
      reason_category: 'facial_recognition_failure',
      reason: 'Attended lecture in AI Lab 4; camera glare delayed face frame capture.',
      requested_status: 'Present',
      status: 'Pending',
      deadline_at: new Date(Date.now() + 7 * 86400000),
      audit_trail: [
        { status: 'Pending', actor: 'bob@smartface.pro', role: 'student', note: 'Dispute submitted for faculty review', timestamp: now },
      ],
    });
  }

  // 12. Campus Devices (Kiosks & Edge Cameras for Admin Sentinel)
  const devices = [
    { device_id: 'SFIT-KIOSK-GATE-A', name: 'North Gate Biometric Turnstile A', device_type: 'kiosk', classroom: 'North Campus Gate A' },
    { device_id: 'SFIT-CAM-LAB-4', name: 'AI Lab 4 ArcFace Terminal', device_type: 'edge_node', classroom: 'AI Lab 4' },
    { device_id: 'SFIT-CAM-LH-A', name: 'Lecture Hall A Overhead Node', device_type: 'ip_camera', classroom: 'LH-A' },
    { device_id: 'SFIT-KIOSK-LIB-1', name: 'Central Library Entry Kiosk', device_type: 'terminal', classroom: 'Library West Entrance' },
  ];
  for (const d of devices) {
    await CampusDevice.findOneAndUpdate(
      { device_id: d.device_id },
      {
        $set: {
          ...d,
          college_id: sfitId,
          college_name: 'SmartFace Institute of Technology',
          campus: 'Main Campus',
          software_version: '2.4.0',
          status: 'active',
          approved_by: 'admin@smartface.pro',
          approved_at: now,
          last_heartbeat: now,
          last_sync: now,
          ai_service_available: true,
          created_by: 'admin@smartface.pro',
        },
      },
      { upsert: true }
    );
  }

  // 13. Security Sentinel Logs (for Admin & Super Admin Security Dashboards)
  await SecurityLog.deleteMany({ college_id: sfitId });
  await SecurityLog.insertMany([
    {
      location: 'North Campus Gate A',
      college_id: sfitId,
      type: 'intruder',
      severity: 'high',
      confidence: 0.24,
      timestamp: new Date(Date.now() - 45 * 60 * 1000),
      status: 'Active',
    },
    {
      location: 'AI Lab 4 Corridor',
      college_id: sfitId,
      type: 'spoof',
      severity: 'medium',
      confidence: 0.31,
      timestamp: new Date(Date.now() - 3 * 3600 * 1000),
      status: 'Under review',
      assigned_to: 'admin@smartface.pro',
      resolution_notes: 'Checking kiosk liveness frame capture.',
    },
    {
      location: 'Library West Entrance',
      college_id: sfitId,
      type: 'unauthorized_face',
      severity: 'low',
      confidence: 0.19,
      timestamp: new Date(Date.now() - 22 * 3600 * 1000),
      status: 'Resolved',
      resolved_by: 'admin@smartface.pro',
      resolved_at: new Date(Date.now() - 20 * 3600 * 1000),
      resolution_notes: 'Verified visiting guest badge at security desk.',
    },
  ]);

  // 14. Announcements & Holidays
  await Announcement.deleteMany({ college_id: sfitId });
  await Announcement.insertMany([
    {
      college_id: sfitId,
      author_email: 'admin@smartface.pro',
      author_name: 'System Administrator (SFIT)',
      title: 'Semester 6 Biometric Threshold & Anti-Proxy Audit Active',
      message: 'All students must maintain >= 75% verified attendance. Rotating QR + ArcFace liveness verification is active across all SFIT labs.',
      category: 'attendance_reminder',
      priority: 'High',
      target_role: 'all',
      target_scope: 'institution',
      status: 'published',
      pinned: true,
      published_at: now,
    },
    {
      college_id: sfitId,
      department: 'Artificial Intelligence & Data Science',
      author_email: 'teacher@smartface.pro',
      author_name: 'Prof. Marcus Vance',
      title: 'Deep Learning & Vision Lab — Live Project Evaluation',
      message: 'Please check in via Face or QR in AI Lab 4 at the start of the session. Submit any excused leave documentation before Friday.',
      category: 'class',
      priority: 'Normal',
      target_role: 'student',
      target_scope: 'department',
      status: 'published',
      published_at: now,
    },
  ]);

  await Holiday.deleteMany({ college_id: sfitId });
  await Holiday.insertMany([
    {
      title: 'Annual Tech & Innovation Convocation',
      date: new Date(Date.now() + 14 * 86400000),
      college_id: sfitId,
      type: 'institutional',
      description: 'Campus-wide annual engineering showcase and convocation.',
      status: 'published',
    },
    {
      title: 'Mid-Semester Research Symposium Break',
      date: new Date(Date.now() + 28 * 86400000),
      college_id: sfitId,
      type: 'institutional',
      description: 'Scheduled academic break following mid-term evaluations.',
      status: 'published',
    },
  ]);

  // 15. Cross-role Notifications & Audit Log
  const demoNotifs = [
    { user_id: 'bob@smartface.pro', title: 'Live Session Open: Deep Learning & Vision', message: 'Prof. Marcus Vance started AI-601 in AI Lab 4. Mark attendance via Face or QR.', type: 'session', priority: 'High', is_read: false },
    { user_id: 'bob@smartface.pro', title: 'Leave Request Received', message: 'Your Smart India Hackathon leave request is pending faculty review.', type: 'leave', priority: 'Normal', is_read: true },
    { user_id: 'alice@smartface.pro', title: 'Biometric Check-in Verified', message: 'Marked Present for Deep Learning & Vision (ArcFace 98.6%).', type: 'attendance', priority: 'Low', is_read: false },
    { user_id: 'parent@smartface.pro', title: 'Ward Campus Arrival: Alice Cooper', message: 'Alice checked in at SFIT AI Lab 4 via ArcFace verification (98.6%).', type: 'attendance', priority: 'Normal', is_read: false },
    { user_id: 'parent@smartface.pro', title: 'Pending Leave Notice: Bob Dylan', message: 'Bob submitted an Academic leave request for Smart India Hackathon Finals.', type: 'leave', priority: 'Normal', is_read: false },
    { user_id: 'teacher@smartface.pro', title: 'Pending Leave & Dispute Review', message: 'Bob Dylan (AI2405) has 1 pending leave request and 1 attendance correction awaiting review.', type: 'leave', priority: 'High', is_read: false },
    { user_id: 'admin@smartface.pro', title: 'Sentinel Alert: North Campus Gate A', message: 'Unrecognized face captured at North Campus Gate A. Review required in Security Sentinel.', type: 'security', priority: 'Critical', is_read: false },
  ];
  for (const n of demoNotifs) {
    await Notification.findOneAndUpdate(
      { user_id: n.user_id, title: n.title },
      { $set: { ...n, created_at: now } },
      { upsert: true }
    );
  }

  await SystemAuditLog.create({
    user_id: userDocs['admin@smartface.pro']._id,
    actor_email: 'admin@smartface.pro',
    role: 'admin',
    action: 'DEMO_ECOSYSTEM_SYNCHRONIZED',
    module: 'ADMIN',
    entity_id: sfitId,
    description: 'Synchronized all 5 demo roles, academic hierarchy, attendance, guardian links, devices, and security telemetry.',
    details: { college_id: sfitId, roles: ['student', 'teacher', 'admin', 'parent', 'super_admin'] },
  });

  console.log('Demo ecosystem synchronization complete!');
  await mongoose.disconnect();
}

seedDemoEcosystem().catch((err) => {
  console.error('Demo seed error:', err);
  process.exit(1);
});

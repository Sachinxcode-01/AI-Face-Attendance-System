'use strict';

const mongoose = require('mongoose');
const Campus = require('../../models/Campus');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Curriculum = require('../../models/Curriculum');
const Subject = require('../../models/Subject');
const SubjectOffering = require('../../models/SubjectOffering');
const Section = require('../../models/Section');
const Classroom = require('../../models/Classroom');
const AcademicYear = require('../../models/AcademicYear');
const AcademicTerm = require('../../models/AcademicTerm');
const AcademicCohort = require('../../models/AcademicCohort');
const User = require('../../models/User');

/**
 * Central Academic Relationship Manager: validates ownership, status, and structural links
 * before mutating academic records.
 */
async function validateRelationshipRefs(tenant, refs = {}) {
  const collegeId = tenant?.collegeId;
  if (!collegeId) return { ok: false, status: 400, detail: 'Institution tenant required.' };

  const assertSameCollege = (doc, label) => {
    if (!doc) return `${label} not found.`;
    const docCid = doc.college_id ? doc.college_id.toString() : null;
    if (!tenant.isSuperAdmin && docCid && docCid !== collegeId) {
      return `Forbidden: ${label} belongs to another institution.`;
    }
    return null;
  };

  if (refs.campus_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.campus_id)) return { ok: false, status: 400, detail: 'Invalid campus_id.' };
    const campus = await Campus.findById(refs.campus_id).lean();
    const err = assertSameCollege(campus, 'Campus');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (campus.status !== 'active') return { ok: false, status: 400, detail: `Campus "${campus.name}" is ${campus.status}.` };
  }

  if (refs.department_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.department_id)) return { ok: false, status: 400, detail: 'Invalid department_id.' };
    const dept = await Department.findById(refs.department_id).lean();
    const err = assertSameCollege(dept, 'Department');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (dept.status === 'archived') return { ok: false, status: 400, detail: `Department "${dept.name}" is archived.` };
  }

  if (refs.programme_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.programme_id)) return { ok: false, status: 400, detail: 'Invalid programme_id.' };
    const prog = await Course.findById(refs.programme_id).lean();
    if (!prog) return { ok: false, status: 404, detail: 'Programme not found.' };
    const dept = await Department.findById(prog.department_id).lean();
    const err = assertSameCollege(dept, 'Programme department');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (prog.status === 'archived') return { ok: false, status: 400, detail: `Programme "${prog.name}" is archived.` };
  }

  if (refs.curriculum_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.curriculum_id)) return { ok: false, status: 400, detail: 'Invalid curriculum_id.' };
    const cur = await Curriculum.findById(refs.curriculum_id).lean();
    const err = assertSameCollege(cur, 'Curriculum');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (refs.programme_id && cur.programme_id.toString() !== String(refs.programme_id)) {
      return { ok: false, status: 400, detail: 'Curriculum does not belong to the selected programme.' };
    }
  }

  if (refs.subject_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.subject_id)) return { ok: false, status: 400, detail: 'Invalid subject_id.' };
    const sub = await Subject.findById(refs.subject_id).lean();
    const err = assertSameCollege(sub, 'Subject');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (sub.status === 'archived') return { ok: false, status: 400, detail: `Subject "${sub.name}" is archived.` };
  }

  if (refs.section_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.section_id)) return { ok: false, status: 400, detail: 'Invalid section_id.' };
    const sec = await Section.findById(refs.section_id).lean();
    if (!sec) return { ok: false, status: 404, detail: 'Section not found.' };
    const prog = await Course.findById(sec.course_id).lean();
    const dept = prog ? await Department.findById(prog.department_id).lean() : null;
    const err = assertSameCollege(dept, 'Section department');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (sec.status === 'archived') return { ok: false, status: 400, detail: `Section "${sec.name}" is archived.` };
  }

  if (refs.classroom_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.classroom_id)) return { ok: false, status: 400, detail: 'Invalid classroom_id.' };
    const room = await Classroom.findById(refs.classroom_id).lean();
    const err = assertSameCollege(room, 'Classroom');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (room.availability !== 'available') {
      return { ok: false, status: 409, detail: `Classroom "${room.room_number}" is currently ${room.availability}.` };
    }
    if (refs.campus_id && room.campus_id && room.campus_id.toString() !== String(refs.campus_id)) {
      return { ok: false, status: 400, detail: 'Classroom belongs to a different campus.' };
    }
  }

  if (refs.academic_year_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.academic_year_id)) return { ok: false, status: 400, detail: 'Invalid academic_year_id.' };
    const yr = await AcademicYear.findById(refs.academic_year_id).lean();
    const err = assertSameCollege(yr, 'Academic year');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
    if (yr.status === 'archived') return { ok: false, status: 400, detail: `Academic year "${yr.name}" is archived.` };
  }

  if (refs.term_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.term_id)) return { ok: false, status: 400, detail: 'Invalid academic term_id.' };
    const term = await AcademicTerm.findById(refs.term_id).lean();
    const err = assertSameCollege(term, 'Academic term');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
  }

  if (refs.cohort_id) {
    if (!mongoose.Types.ObjectId.isValid(refs.cohort_id)) return { ok: false, status: 400, detail: 'Invalid cohort_id.' };
    const cohort = await AcademicCohort.findById(refs.cohort_id).lean();
    const err = assertSameCollege(cohort, 'Academic cohort');
    if (err) return { ok: false, status: err.startsWith('Forbidden') ? 403 : 404, detail: err };
  }

  if (refs.teacher_email) {
    const emailLower = String(refs.teacher_email).trim().toLowerCase();
    const teacher = await User.findOne({
      email: emailLower,
      role: { $in: ['teacher', 'hod', 'principal', 'admin'] },
    }, 'email account_status college_id institutions').lean();
    if (!teacher || (teacher.account_status && teacher.account_status !== 'active')) {
      return { ok: false, status: 400, detail: `Assigned faculty (${emailLower}) is not an active institutional teacher.` };
    }
    if (!tenant.isSuperAdmin && teacher.college_id && teacher.college_id !== collegeId) {
      const hasMembership = (teacher.institutions || []).some((m) => m.college_id === collegeId && m.status === 'active');
      if (!hasMembership) {
        return { ok: false, status: 403, detail: `Forbidden: Faculty ${emailLower} belongs to another institution.` };
      }
    }
  }

  return { ok: true };
}

/**
 * Cascading Dependent Dropdown API: returns filtered active options at each hierarchy tier.
 */
async function getHierarchyOptions(tenant, params = {}) {
  const collegeId = tenant?.collegeId;
  if (!collegeId) return { campuses: [], departments: [], programmes: [], curricula: [], academic_years: [], terms: [], cohorts: [], sections: [], classrooms: [], subjects: [], offerings: [] };

  const deptFilter = { college_id: collegeId, status: { $ne: 'archived' } };
  if (params.campus_id && mongoose.Types.ObjectId.isValid(params.campus_id)) {
    deptFilter.campus_id = params.campus_id;
  }
  const departments = await Department.find(deptFilter, 'name code campus campus_id').sort({ name: 1 }).lean();
  const deptIds = params.department_id && mongoose.Types.ObjectId.isValid(params.department_id)
    ? [params.department_id]
    : departments.map((d) => d._id);

  const progFilter = { department_id: { $in: deptIds }, status: { $ne: 'archived' } };
  const programmes = deptIds.length > 0 ? await Course.find(progFilter, 'name code department_id total_semesters curriculum_version').sort({ code: 1 }).lean() : [];
  const progIds = params.programme_id && mongoose.Types.ObjectId.isValid(params.programme_id)
    ? [params.programme_id]
    : programmes.map((p) => p._id);

  const [campuses, academicYears, curricula, terms, cohorts, sections, classrooms, subjects, offerings] = await Promise.all([
    Campus.find({ college_id: collegeId, status: { $ne: 'archived' } }, 'name code timezone').sort({ name: 1 }).lean(),
    AcademicYear.find({ college_id: collegeId, status: { $ne: 'archived' } }, 'name status start_date end_date').sort({ start_date: -1 }).lean(),
    Curriculum.find({ college_id: collegeId, ...(progIds.length ? { programme_id: { $in: progIds } } : {}), status: { $ne: 'archived' } }, 'name version_label programme_id status').lean(),
    AcademicTerm.find({ college_id: collegeId, ...(params.academic_year_id && mongoose.Types.ObjectId.isValid(params.academic_year_id) ? { academic_year_id: params.academic_year_id } : {}), status: { $ne: 'archived' } }, 'name term_number academic_year status programme_id').sort({ term_number: 1 }).lean(),
    AcademicCohort.find({ college_id: collegeId, ...(progIds.length ? { programme_id: { $in: progIds } } : {}), status: { $ne: 'archived' } }, 'name code programme_id current_semester').lean(),
    progIds.length ? Section.find({ course_id: { $in: progIds }, status: { $ne: 'archived' } }, 'name code course_id semester academic_year classroom classroom_id').sort({ semester: 1, name: 1 }).lean() : [],
    Classroom.find({ college_id: collegeId, ...(params.campus_id && mongoose.Types.ObjectId.isValid(params.campus_id) ? { campus_id: params.campus_id } : {}), availability: { $ne: 'archived' } }, 'name room_number building category capacity availability campus_id').sort({ room_number: 1 }).lean(),
    Subject.find({ college_id: collegeId, ...(deptIds.length ? { department_id: { $in: deptIds } } : {}), status: { $ne: 'archived' } }, 'name code semester department_id category credits').sort({ code: 1 }).lean(),
    SubjectOffering.find({ college_id: collegeId, ...(params.section_id && mongoose.Types.ObjectId.isValid(params.section_id) ? { section_id: params.section_id } : {}), status: { $ne: 'archived' } })
      .populate('subject_id', 'name code')
      .lean(),
  ]);

  const mapId = (arr) => arr.map((x) => ({ ...x, id: x._id.toString() }));
  return {
    campuses: mapId(campuses),
    departments: mapId(departments),
    programmes: mapId(programmes),
    curricula: mapId(curricula),
    academic_years: mapId(academicYears),
    terms: mapId(terms),
    cohorts: mapId(cohorts),
    sections: mapId(sections),
    classrooms: mapId(classrooms),
    subjects: mapId(subjects),
    offerings: mapId(offerings),
  };
}

module.exports = {
  validateRelationshipRefs,
  getHierarchyOptions,
};

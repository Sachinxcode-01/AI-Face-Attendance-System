'use strict';

const mongoose = require('mongoose');
const User = require('../../../models/User');
const College = require('../../../models/College');

async function findUserByEmail(email) {
  const q = User.findOne({ email });
  return typeof q?.select === 'function'
    ? q.select('_id email account_status email_verified').lean()
    : q;
}

async function findCollegeById(collegeId) {
  if (!collegeId || !mongoose.Types.ObjectId.isValid(collegeId)) return null;
  const q = College.findById(collegeId);
  return typeof q?.select === 'function'
    ? q.select('_id name code is_active lifecycle_status registration_policy').lean()
    : q;
}

async function createUserRecord(userData) {
  const newUser = new User(userData);
  await newUser.save();
  const obj = typeof newUser.toObject === 'function' ? newUser.toObject() : { ...newUser };
  delete obj.password;
  obj.id = obj._id ? obj._id.toString() : (obj.id || '');
  delete obj._id;
  return obj;
}

module.exports = {
  findUserByEmail,
  findCollegeById,
  createUserRecord,
};

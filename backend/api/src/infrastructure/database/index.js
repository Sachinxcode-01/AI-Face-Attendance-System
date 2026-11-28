'use strict';

const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../../config/database');

async function getDatabaseHealth() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const state = states[mongoose.connection.readyState] || 'unknown';
  let pingOk = false;
  if (mongoose.connection.readyState === 1) {
    try {
      await mongoose.connection.db.admin().ping({ maxTimeMS: 2000 });
      pingOk = true;
    } catch (_) {
      pingOk = false;
    }
  }
  return {
    connected: mongoose.connection.readyState === 1 && pingOk,
    state,
  };
}

module.exports = { connectDB, disconnectDB, getDatabaseHealth };

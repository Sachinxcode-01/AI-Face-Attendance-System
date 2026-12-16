'use strict';

const permissionEvaluation = require('./permission-evaluation.service');
const workspaceResolution = require('./workspace-resolution.service');
const workspaceSwitching = require('./workspace-switching.service');

module.exports = {
  ...permissionEvaluation,
  ...workspaceResolution,
  ...workspaceSwitching,
};

'use strict';

module.exports = {
  ...require('./user.policy'),
  ...require('./user.lifecycle'),
  ...require('./user.dependencies'),
  ...require('./user.events'),
  ...require('./user.export.service'),
  ...require('./user.import.service'),
  ...require('./user.service'),
};

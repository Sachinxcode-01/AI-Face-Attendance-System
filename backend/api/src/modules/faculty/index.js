'use strict';

module.exports = {
  ...require('./faculty.workload'),
  ...require('./faculty.assignments'),
  ...require('./faculty.substitutions'),
  ...require('./faculty.authorization'),
};

'use strict';

module.exports = {
  ...require('./enrolment.admissions'),
  ...require('./enrolment.identifiers'),
  ...require('./enrolment.lifecycle'),
  ...require('./enrolment.transfers'),
  ...require('./enrolment.progression'),
  ...require('./enrolment.exit-completion'),
  ...require('./enrolment.import-export'),
  ...require('./enrolment.eligibility'),
};

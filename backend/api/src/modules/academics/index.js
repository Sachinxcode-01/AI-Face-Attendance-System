'use strict';

module.exports = {
  ...require('./academics.dependencies'),
  ...require('./academics.relationships'),
  ...require('./academics.validation'),
  ...require('./academics.import-export.service'),
  ...require('./academics.service'),
};

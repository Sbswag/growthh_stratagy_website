'use strict';
const handler = require('../server');

module.exports = (req, res) => {
  // Ensure req.url always preserves /api/... even if invoked with route query param.
  if (req.url && !req.url.startsWith('/api/')) {
    req.url = '/api/' + req.url.replace(/^\/+/, '');
  }
  return handler(req, res);
};

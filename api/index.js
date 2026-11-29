'use strict';
const handler = require('../server');

module.exports = (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.searchParams.get('__path');
  if (p !== null) {
    u.searchParams.delete('__path');
    const qs = u.searchParams.toString();
    req.url = '/api/' + p.replace(/^\/+/, '') + (qs ? '?' + qs : '');
  }
  return handler(req, res);
};

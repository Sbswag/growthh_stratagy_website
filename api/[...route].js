'use strict';
const handler = require('../server');

module.exports = (req, res) => {
  const url = new URL(req.url || '/api', 'http://x');
  const routeParam = req.query && req.query.route;

  // Normalize catch-all rewrites or query-based route params into /api/<path>.
  if (url.pathname === '/api/[...route]' || (!url.pathname.startsWith('/api/') && (url.searchParams.has('route') || routeParam))) {
    const rawSegs = url.searchParams.has('route')
      ? url.searchParams.getAll('route')
      : (Array.isArray(routeParam) ? routeParam : [routeParam]);
    url.searchParams.delete('route');
    const qs = url.searchParams.toString();
    req.url = '/api/' + rawSegs.filter(Boolean).join('/').replace(/^\/+/, '') + (qs ? '?' + qs : '');
  } else if (req.url && !req.url.startsWith('/api/')) {
    req.url = '/api/' + req.url.replace(/^\/+/, '');
  }

  return handler(req, res);
};

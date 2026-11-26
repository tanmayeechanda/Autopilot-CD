/**
 * Prometheus metrics.
 *
 * Uses prom-client to:
 *   1. Collect default Node.js process metrics (CPU, memory, event loop lag, GC...).
 *   2. Track custom HTTP metrics (request count + latency) via an Express middleware.
 *   3. Expose everything in Prometheus text format on GET /metrics.
 */
const express = require('express');
const client = require('prom-client');

// A dedicated registry (instead of the global one) keeps metrics isolated,
// which avoids "metric already registered" errors when tests load the app repeatedly.
const register = new client.Registry();

// Label every metric with the app name so it is easy to filter in Grafana.
register.setDefaultLabels({ app: 'autopilot-cd' });

// Default metrics: process_cpu_seconds_total, process_start_time_seconds,
// nodejs_heap_size_used_bytes, nodejs_eventloop_lag_seconds, etc.
client.collectDefaultMetrics({ register });

// Counter: total number of HTTP requests, broken down by method/route/status.
// Grafana uses rate(http_requests_total[1m]) to plot requests per second.
const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register],
});

// Histogram: request latency in seconds, bucketed for percentile queries (p95, p99).
const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register],
});

/**
 * Express middleware that times every request and records it once the response finishes.
 * Uses the matched route pattern (e.g. /api/items/:id) rather than the raw URL so that
 * label cardinality stays low (one series per route, not one per item id).
 */
function metricsMiddleware(req, res, next) {
  const endTimer = httpRequestDuration.startTimer();

  res.on('finish', () => {
    // A router's "/" route mounted at /health gives "/health" + "/" -> strip that trailing slash.
    let route = 'unmatched';
    if (req.route) {
      route = req.route.path === '/' && req.baseUrl ? req.baseUrl : req.baseUrl + req.route.path;
    }
    const labels = { method: req.method, route, status_code: res.statusCode };
    httpRequestsTotal.inc(labels);
    endTimer(labels);
  });

  next();
}

// Router exposing GET /metrics for Prometheus to scrape.
const router = express.Router();

router.get('/', async (_req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

module.exports = { router, metricsMiddleware, register };

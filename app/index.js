/**
 * Application entry point.
 *
 * Builds the Express app, wires up routes and the metrics middleware, and starts
 * the HTTP server. The app is exported separately from the server so that tests
 * (supertest) can use it without opening a real port.
 */
const express = require('express');

const healthRouter = require('./routes/health');
const itemsRouter = require('./routes/items');
const { router: metricsRouter, metricsMiddleware } = require('./routes/metrics');

const app = express();

// Parse JSON request bodies (needed for POST /api/items).
app.use(express.json());

// Record request count + latency for every request (must come before the routes).
app.use(metricsMiddleware);

// Routes
app.use('/health', healthRouter);   // liveness / readiness probe target
app.use('/api/items', itemsRouter); // CRUD API
app.use('/metrics', metricsRouter); // Prometheus scrape target

// Root route: a small index of available endpoints.
app.get('/', (_req, res) => {
  res.json({
    name: 'autopilot-cd',
    endpoints: ['/health', '/api/items', '/metrics'],
  });
});

// 404 handler for anything not matched above.
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Central error handler (e.g. malformed JSON body -> 400 instead of a crash).
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
});

// Only start listening when run directly (`node index.js`), not when imported by tests.
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  const server = app.listen(PORT, () => {
    console.log(`autopilot-cd listening on port ${PORT}`);
  });

  // Graceful shutdown: Kubernetes sends SIGTERM before killing a pod.
  // Stop accepting new connections and let in-flight requests finish.
  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down gracefully`);
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = app;

/**
 * Health check route.
 *
 * GET /health -> { status, uptime, timestamp }
 *
 * Kubernetes liveness and readiness probes call this endpoint. Returning 200
 * tells K8s the container is alive and ready to receive traffic.
 */
const express = require('express');

const router = express.Router();

router.get('/', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(), // seconds since the Node.js process started
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;

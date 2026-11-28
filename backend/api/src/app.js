'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const { env, validateEnv } = require('./config/env');
validateEnv({ exitOnError: true });

const appConfig = require('./config/app.config');
const requestIdMiddleware = require('./shared/middleware/requestId');
const { inputSanitizer } = require('./shared/middleware/sanitizer');
const { httpSecurityHeaders } = require('./shared/middleware/securityHeaders');
const { notFoundHandler, globalErrorHandler } = require('./shared/errors/errorHandler');
const securityAndLogger = require('./middleware/logger');
const { limitGeneralApi } = require('./middleware/rateLimiter');
const { cacheJson } = require('./infrastructure/cache');
const { register } = require('./infrastructure/monitoring');
const { initScheduledJobs } = require('./jobs');

const app = express();
app.disable('x-powered-by');

app.use(requestIdMiddleware);
app.use(httpSecurityHeaders);

app.use(cors({
  origin: (reqOrigin, callback) => {
      if (!env.isProduction) {
        callback(null, true);
      } else if (!reqOrigin || appConfig.allowedOrigins.includes(reqOrigin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS Policy: Origin not allowed.'));
      }
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-ID'],
        credentials: true,
    exposedHeaders: ['X-Request-ID'],
}));

app.use(express.json({ limit: '2mb' }));
app.use(inputSanitizer);
app.use(securityAndLogger);

// Serve static avatars securely with cross-origin access for web clients
const avatarsDir = path.resolve(__dirname, '../../data/avatars');
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}
app.use('/static/avatars', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(avatarsDir));
app.use('/static', express.static(path.join(__dirname, '../public')));

// Apply the shared API budget to every route alias so clients cannot bypass it by changing prefixes.
app.use(limitGeneralApi);

// ─── Root & Observability Endpoints ─────────────────────────────────
app.get('/', (req, res) => {
  res.json({ message: 'SmartAttendance - Node.js API is online' });
});

  const healthRoutes = require('./routes/health');
  app.use('/health', healthRoutes);
  app.use('/api/health', healthRoutes);
  app.use('/api/v1/health', healthRoutes);

// Kubernetes / Docker Liveness & Readiness Probes
app.get(['/liveness', '/api/liveness', '/api/v1/liveness'], (req, res) => {
  res.status(200).json({ status: 'alive', uptime: process.uptime() });
});

app.get(['/readiness', '/api/readiness', '/api/v1/readiness'], async (req, res) => {
    const { getDatabaseHealth } = require('./infrastructure/database');
    const db = await getDatabaseHealth();
    if (!db.connected) {
      return res.status(503).json({ status: 'not_ready', detail: 'Database unavailable' });
    }
    res.status(200).json({ status: 'ready', database: 'connected' });
  });

// Prometheus Metrics Route
app.get('/metrics', async (req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (ex) {
    res.status(500).end(ex.message);
  }
});

// ─── Unified Versioned API v1 Surface ───────────────────────────────
const apiV1Router = require('./api/v1');
app.use('/api/v1', apiV1Router);

// ─── Legacy / Root / /api Compatibility Mounts ──────────────────────
const authRoutes = require('./routes/auth');
const sessionRoutes = require('./routes/sessions');
const attendanceRoutes = require('./routes/attendance');
const leaveRoutes = require('./routes/leave');
const securityRoutes = require('./routes/security');
const notificationRoutes = require('./routes/notifications');
const aiRoutes = require('./routes/ai');
const telemetryRoutes = require('./routes/telemetry');
const managementRoutes = require('./routes/management');
const teacherRoutes = require('./routes/teacher');
const academicRoutes = require('./routes/academic');
const parentRoutes = require('./routes/parent');
const reportRoutes = require('./routes/reports');
const apiCompatRoutes = require('./routes/apiCompat');
const analyticsRoutes = require('./routes/analytics');
const collegeRoutes = require('./routes/colleges');
const demoRoutes = require('./routes/demo');
const superAdminRoutes = require('./routes/superAdmin');
const accuracyRoutes = require('./routes/accuracy');
const sisRoutes = require('./routes/sis');
const whiteLabelRoutes = require('./routes/whiteLabel');
const billingRoutes = require('./routes/billing');
const customerSuccessRoutes = require('./routes/customerSuccess');
const demoEnvironmentRoutes = require('./routes/demoEnvironment');
const commercialAnalyticsRoutes = require('./routes/commercialAnalytics');
const tenderComplianceRoutes = require('./routes/tenderCompliance');

app.use(['/auth', '/api/auth'], authRoutes);
app.use(['/demo', '/api/demo'], demoRoutes);
app.use(['/colleges', '/api/colleges'], collegeRoutes);
app.use(['/sessions', '/api/sessions'], sessionRoutes);
app.use(['/attendance', '/api/attendance'], attendanceRoutes);
app.use(['/attendance/accuracy', '/api/attendance/accuracy'], accuracyRoutes);
app.use(['/super-admin', '/api/super-admin'], superAdminRoutes);
app.use(['/leave', '/api/leave'], leaveRoutes);
app.use(['/security', '/api/security'], securityRoutes);
app.use(['/notifications', '/api/notifications'], notificationRoutes);
app.use(['/telemetry', '/api/telemetry'], telemetryRoutes);
app.use(['/management', '/api/management'], managementRoutes);
app.use(['/teacher', '/api/teacher'], teacherRoutes);
app.use(['/academic', '/api/academic'], academicRoutes);
app.use(['/parent', '/api/parent'], parentRoutes);
app.use(['/reports', '/api/reports'], reportRoutes);
app.use('/api', apiCompatRoutes);
app.use(['/analytics', '/api/analytics'], cacheJson(30 * 1000), analyticsRoutes);
app.use(['/', '/api'], aiRoutes);

// Enterprise SaaS Commercial & Platform Routes
app.use(['/sis', '/api/sis'], sisRoutes);
app.use(['/white-label', '/api/white-label'], whiteLabelRoutes);
app.use(['/billing', '/api/billing'], billingRoutes);
app.use(['/customer-success', '/api/customer-success'], customerSuccessRoutes);
app.use(['/demo-env', '/api/demo-env'], demoEnvironmentRoutes);
app.use(['/commercial', '/api/commercial'], commercialAnalyticsRoutes);
app.use(['/tender-compliance', '/api/tender-compliance'], tenderComplianceRoutes);

// 404 & Global Error Handlers
app.use(notFoundHandler);
app.use(globalErrorHandler);

if (require.main === module) {
  initScheduledJobs();
  const { startServer } = require('./server');
  startServer(app);
}

module.exports = app;

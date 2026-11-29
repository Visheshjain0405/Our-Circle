const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const env = require('./config/env');
const routes = require('./routes');
const healthRoutes = require('./routes/health.routes');
const { apiLimiter } = require('./middleware/rateLimiter.middleware');
const { notFoundHandler, errorHandler } = require('./middleware/error.middleware');

const app = express();

// Security HTTP headers
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN,
    credentials: true,
  })
);

// JSON body parser with size limit
app.use(express.json({ limit: '10kb' }));

// Cookie parser for secure web session refresh tokens
app.use(cookieParser());

// Apply rate limiting to all requests in production / non-test
if (env.NODE_ENV !== 'test') {
  app.use('/api', apiLimiter);
}

// Top-level legacy health check endpoint (/api/health)
app.use('/api', healthRoutes);

// Version 1 API routes (/api/v1/health, /api/v1/auth)
app.use('/api/v1', routes);

// 404 handler
app.use(notFoundHandler);

// Centralized error handler
app.use(errorHandler);

module.exports = app;

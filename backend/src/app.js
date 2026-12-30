import express from 'express';
import cors from 'cors';
import { config } from './config/config.js';
import { errorHandler } from './middlewares/errorHandler.js';

import authRoutes from './routes/authRoutes.js';
import productRoutes from './routes/productRoutes.js';
import cartRoutes from './routes/cartRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';

function createRateLimiter({ maxRequests, windowMs, enabled = true }) {
  const hits = new Map();

  return (req, res, next) => {
    if (!enabled) return next();

    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const record = hits.get(key);

    if (!record || now >= record.resetAt) {
      if (hits.size > 5000) {
        for (const [k, v] of hits) {
          if (now >= v.resetAt) hits.delete(k);
        }
      }
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (record.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Too many authentication attempts. Please try again later.',
        code: 'TOO_MANY_REQUESTS'
      });
    }

    record.count += 1;
    next();
  };
}

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Baseline HTTP security headers (helmet-equivalent, zero external dependencies)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    next();
  });

  app.use(cors({
    origin: config.corsOrigin,
    credentials: true
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  const authRateLimiter = createRateLimiter({
    maxRequests: options.authRateLimitMax ?? config.authRateLimitMax,
    windowMs: options.authRateLimitWindowMs ?? config.authRateLimitWindowMs,
    enabled: options.enableAuthRateLimit ?? process.env.NODE_ENV !== 'test'
  });

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.status(200).json({
      status: 'UP',
      timestamp: new Date().toISOString(),
      service: 'Marketplace and Order Management API'
    });
  });

  // Mount API Routes
  app.use('/api/auth', authRateLimiter, authRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/webhooks', webhookRoutes);

  // 404 Not Found Handler
  app.use((req, res) => {
    res.status(404).json({
      error: `Cannot ${req.method} ${req.originalUrl}`,
      code: 'ROUTE_NOT_FOUND'
    });
  });

  // Global Error Handler
  app.use(errorHandler);

  return app;
}

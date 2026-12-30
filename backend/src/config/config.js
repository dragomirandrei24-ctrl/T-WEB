import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env first, then fallback to project root ../.env without overriding
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

function parseSafeInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const nodeEnv = process.env.NODE_ENV || 'development';
if (nodeEnv === 'production') {
  if (!process.env.JWT_SECRET || !process.env.WEBHOOK_SECRET) {
    throw new Error('Missing required production environment variables: JWT_SECRET and WEBHOOK_SECRET must be set.');
  }
}

export const config = {
  port: parseSafeInt(process.env.PORT, 5000),
  nodeEnv,
  jwtSecret: process.env.JWT_SECRET || 'dev_insecure_jwt_secret_university_project_2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  externalServiceUrl: process.env.EXTERNAL_SERVICE_URL || 'http://localhost:5001',
  webhookSecret: process.env.WEBHOOK_SECRET || 'marketplace_internal_webhook_secret_key_2026',
  sqliteStorage: process.env.SQLITE_STORAGE || './data/marketplace.sqlite',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  externalTimeoutMs: parseSafeInt(process.env.EXTERNAL_TIMEOUT_MS, 2000),
  externalMaxRetries: Number.isFinite(parseInt(process.env.EXTERNAL_MAX_RETRIES, 10)) && parseInt(process.env.EXTERNAL_MAX_RETRIES, 10) >= 0
    ? parseInt(process.env.EXTERNAL_MAX_RETRIES, 10)
    : 3,
  authRateLimitMax: parseSafeInt(process.env.AUTH_RATE_LIMIT_MAX, 30),
  authRateLimitWindowMs: parseSafeInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 60000)
};

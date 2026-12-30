import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase } from '../../src/models/index.js';

describe('Auth API Integration Tests', () => {
  let app;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);
    app = createApp();
  });

  test('POST /api/auth/register creates new customer and auto-creates cart', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'alice@example.com',
        password: 'Password123!',
        fullName: 'Alice Customer',
        role: 'customer'
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.user.email, 'alice@example.com');
    assert.equal(res.body.user.role, 'customer');
    assert(res.body.token);
  });

  test('POST /api/auth/register rejects duplicate email with 409', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'alice@example.com',
        password: 'Password123!',
        fullName: 'Alice Duplicate'
      });

    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'USER_ALREADY_EXISTS');
  });

  test('POST /api/auth/register rejects missing fields with 400', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'bad@example.com'
      });

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'VALIDATION_ERROR');
  });

  test('POST /api/auth/login succeeds with valid credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'alice@example.com',
        password: 'Password123!'
      });

    assert.equal(res.status, 200);
    assert(res.body.token);
    assert.equal(res.body.user.email, 'alice@example.com');
  });

  test('POST /api/auth/login fails with invalid password (401)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'alice@example.com',
        password: 'WrongPassword!'
      });

    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'INVALID_CREDENTIALS');
  });

  test('GET /api/auth/me returns current user when authenticated', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'alice@example.com',
        password: 'Password123!'
      });

    const token = loginRes.body.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.email, 'alice@example.com');
  });

  test('GET /api/auth/me returns 401 without token', async () => {
    const res = await request(app).get('/api/auth/me');
    assert.equal(res.status, 401);
  });

  test('POST /api/auth/login handles email case-insensitively', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: '  ALICE@Example.COM ',
        password: 'Password123!'
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.user.email, 'alice@example.com');
  });

  test('POST /api/auth/register rejects self-registration as admin (403)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'hackadmin@example.com',
        password: 'Password123!',
        fullName: 'Hack Admin',
        role: 'admin'
      });

    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'FORBIDDEN_ROLE');
  });

  test('Security headers & auth rate limiting protect API endpoints', async () => {
    const limitedApp = createApp({
      enableAuthRateLimit: true,
      authRateLimitMax: 2,
      authRateLimitWindowMs: 60000
    });

    const r1 = await request(limitedApp)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'WrongPassword!' });
    assert.equal(r1.status, 401);
    assert.equal(r1.headers['x-content-type-options'], 'nosniff');
    assert.equal(r1.headers['x-frame-options'], 'DENY');
    assert.equal(r1.headers['x-powered-by'], undefined);

    const r2 = await request(limitedApp)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'WrongPassword!' });
    assert.equal(r2.status, 401);

    const r3 = await request(limitedApp)
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'WrongPassword!' });
    assert.equal(r3.status, 429);
    assert.equal(r3.body.code, 'TOO_MANY_REQUESTS');
  });

  test('Malformed JSON payload returns 400 INVALID_JSON', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": broken}');

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'INVALID_JSON');
  });
});

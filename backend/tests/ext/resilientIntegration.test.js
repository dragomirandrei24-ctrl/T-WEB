import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import http from 'http';
import { createApp } from '../../src/app.js';
import { createExternalApp } from '../../../external-service/src/app.js';
import { SupplierCarrierClient } from '../../src/external/SupplierCarrierClient.js';
import { config } from '../../src/config/config.js';
import { initDatabase, User, Category, Product, Order, OrderItem, ProcessedWebhook, ORDER_STATES } from '../../src/models/index.js';

describe('EXT: Resilient External Integration & Fault Injection Tests', () => {
  let backendApp;
  let externalServer;
  let externalPort = 5009;
  let externalUrl = `http://127.0.0.1:${externalPort}`;
  let client;
  let requestHitCounter = 0;

  let customer, seller, product, testOrder;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);

    backendApp = createApp();

    // Start simulated external service on test port with a hit counter wrapper
    const extApp = createExternalApp();
    await new Promise((resolve) => {
      externalServer = http.createServer((req, res) => {
        if (req.url && req.url.startsWith('/supplier/fulfill')) {
          requestHitCounter++;
        }
        return extApp(req, res);
      }).listen(externalPort, '127.0.0.1', resolve);
    });

    client = new SupplierCarrierClient(externalUrl, 400, 2);

    customer = await User.create({
      email: 'ext_cust@test.com',
      passwordHash: 'dummy',
      fullName: 'EXT Customer',
      role: 'customer'
    });

    seller = await User.create({
      email: 'ext_seller@test.com',
      passwordHash: 'dummy',
      fullName: 'EXT Seller',
      role: 'seller'
    });

    const category = await Category.create({
      name: 'EXT Category',
      slug: 'ext-cat'
    });

    product = await Product.create({
      sellerId: seller.id,
      categoryId: category.id,
      title: 'Resilient Device',
      price: 120.00,
      stock: 20
    });

    testOrder = await Order.create({
      customerId: customer.id,
      orderNumber: 'ORD-EXT-001',
      status: ORDER_STATES.CONFIRMED,
      totalAmount: 120.00,
      shippingAddress: '777 Fault Injection Blvd',
      externalFulfillmentId: 'FULFILL-ORIG-001'
    });

    await OrderItem.create({
      orderId: testOrder.id,
      productId: product.id,
      sellerId: seller.id,
      quantity: 1,
      unitPrice: 120.00,
      subtotal: 120.00
    });
  });

  after(async () => {
    if (externalServer) {
      await new Promise((resolve) => externalServer.close(resolve));
    }
  });

  test('Fault Injection: HTTP 429 (Rate Limit) triggers bounded retries with backoff', async () => {
    requestHitCounter = 0;
    await assert.rejects(
      async () => {
        await client.requestWithRetry(
          `${externalUrl}/supplier/fulfill`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-simulate-fault': '429'
            },
            body: JSON.stringify({ orderId: testOrder.id })
          },
          { maxRetries: 2, timeoutMs: 500, initialDelayMs: 30, maxDelayMs: 100 }
        );
      },
      (err) => {
        assert.equal(err.statusCode, 429);
        assert(err.message.includes('429'));
        return true;
      }
    );
    // Initial call + 2 bounded retries = 3 total attempts
    assert.equal(requestHitCounter, 3);
  });

  test('Fault Injection: HTTP 500 (Server Error) retries bounded number of times', async () => {
    requestHitCounter = 0;
    await assert.rejects(
      async () => {
        await client.requestWithRetry(
          `${externalUrl}/supplier/fulfill`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-simulate-fault': '500'
            },
            body: JSON.stringify({ orderId: testOrder.id })
          },
          { maxRetries: 2, timeoutMs: 500, initialDelayMs: 30, maxDelayMs: 100 }
        );
      },
      (err) => {
        assert.equal(err.statusCode, 500);
        return true;
      }
    );
    assert.equal(requestHitCounter, 3);
  });

  test('Fault Injection: Request timeout triggers AbortController and bounded retry', async () => {
    requestHitCounter = 0;
    // Simulator delays for 1000ms, client timeout is 100ms
    await assert.rejects(
      async () => {
        await client.requestWithRetry(
          `${externalUrl}/supplier/fulfill`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-delay-ms': '1000'
            },
            body: JSON.stringify({ orderId: testOrder.id })
          },
          { maxRetries: 1, timeoutMs: 100, initialDelayMs: 20 }
        );
      },
      (err) => {
        assert(err.statusCode === 408 || err.message.includes('timeout'));
        return true;
      }
    );
    assert.equal(requestHitCounter, 2);
  });

  test('Webhook Security: Missing or invalid x-webhook-secret is rejected with 401', async () => {
    await request(backendApp)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', `WH-UNAUTH-${Date.now()}`)
      .send({
        eventType: 'CARRIER_SHIPPED',
        orderId: testOrder.id,
        payload: { trackingNumber: 'TRK-HACK-1' }
      })
      .expect(401);

    await request(backendApp)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', `WH-BADSECRET-${Date.now()}`)
      .set('x-webhook-secret', 'wrong-secret')
      .send({
        eventType: 'CARRIER_SHIPPED',
        orderId: testOrder.id,
        payload: { trackingNumber: 'TRK-HACK-2' }
      })
      .expect(401);
  });

  test('Webhook Idempotency: Repeated callback with same idempotency key NEVER duplicates processing', async () => {
    const idempotencyKey = `WH-IDEM-KEY-${Date.now()}`;

    // 1. First webhook delivery: order CONFIRMED -> SHIPPED
    const firstRes = await request(backendApp)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', idempotencyKey)
      .set('x-webhook-secret', config.webhookSecret)
      .send({
        idempotencyKey,
        eventType: 'CARRIER_SHIPPED',
        orderId: testOrder.id,
        payload: {
          trackingNumber: 'TRK-DEDUP-999'
        }
      })
      .expect(200);

    assert.equal(firstRes.body.success, true);
    assert.equal(firstRes.body.duplicate, false);
    assert.equal(firstRes.body.status, ORDER_STATES.SHIPPED);

    // Verify order in DB is now SHIPPED with tracking number
    const updatedOrder = await Order.findByPk(testOrder.id);
    assert.equal(updatedOrder.status, ORDER_STATES.SHIPPED);
    assert.equal(updatedOrder.trackingNumber, 'TRK-DEDUP-999');

    // Verify ProcessedWebhook record exists
    const webhookRecord = await ProcessedWebhook.findByPk(idempotencyKey);
    assert(webhookRecord);
    assert.equal(webhookRecord.eventType, 'CARRIER_SHIPPED');

    // 2. Duplicate webhook delivery (same idempotencyKey)
    const duplicateRes = await request(backendApp)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', idempotencyKey)
      .set('x-webhook-secret', config.webhookSecret)
      .send({
        idempotencyKey,
        eventType: 'CARRIER_SHIPPED',
        orderId: testOrder.id,
        payload: {
          trackingNumber: 'TRK-DEDUP-999'
        }
      })
      .expect(200);

    // Critical assertion: duplicate flag is true, state is NOT mutated again
    assert.equal(duplicateRes.body.success, true);
    assert.equal(duplicateRes.body.duplicate, true);
    assert(duplicateRes.body.message.includes('already processed'));

    // Verify order remains unchanged in SHIPPED state
    const orderAfterDupe = await Order.findByPk(testOrder.id);
    assert.equal(orderAfterDupe.status, ORDER_STATES.SHIPPED);
  });

  test('External Simulator: /simulate/trigger-webhook delivers authenticated duplicate webhooks cleanly', async () => {
    const localBackendServer = await new Promise((resolve) => {
      const s = http.createServer(backendApp).listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const backendPort = localBackendServer.address().port;
      const simRes = await fetch(`${externalUrl}/simulate/trigger-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: `http://127.0.0.1:${backendPort}/api/webhooks/delivery`,
          eventType: 'CARRIER_DELIVERED',
          orderId: testOrder.id,
          duplicate: true,
          payload: { signedBy: 'Simulator Test' }
        })
      });

      assert.equal(simRes.status, 200);
      const simBody = await simRes.json();
      assert.equal(simBody.firstCall.status, 200);
      assert.equal(simBody.firstCall.body.duplicate, false);
      assert.equal(simBody.secondCall.status, 200);
      assert.equal(simBody.secondCall.body.duplicate, true);

      const finalOrder = await Order.findByPk(testOrder.id);
      assert.equal(finalOrder.status, ORDER_STATES.DELIVERED);
    } finally {
      await new Promise((resolve) => localBackendServer.close(resolve));
    }
  });

  test('External Simulator: /supplier/fulfill returns same fulfillmentId for repeated idempotency key', async () => {
    const key = `IDEM-SIM-${Date.now()}`;
    const first = await fetch(`${externalUrl}/supplier/fulfill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-idempotency-key': key },
      body: JSON.stringify({ orderId: testOrder.id })
    }).then((r) => r.json());

    const second = await fetch(`${externalUrl}/supplier/fulfill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-idempotency-key': key },
      body: JSON.stringify({ orderId: testOrder.id })
    }).then((r) => r.json());

    assert.equal(first.fulfillmentId, second.fulfillmentId);
  });

  test('Fault Injection: Retry-After header on HTTP 429 is capped at maxDelayMs', async () => {
    requestHitCounter = 0;
    const startedAt = Date.now();

    // Simulator returns Retry-After: 1 (1000ms), but maxDelayMs is capped at 50ms
    await assert.rejects(
      async () => {
        await client.requestWithRetry(
          `${externalUrl}/supplier/fulfill`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-simulate-fault': '429'
            },
            body: JSON.stringify({ orderId: testOrder.id })
          },
          { maxRetries: 1, timeoutMs: 500, initialDelayMs: 20, maxDelayMs: 50 }
        );
      },
      (err) => {
        assert.equal(err.statusCode, 429);
        return true;
      }
    );

    const elapsedMs = Date.now() - startedAt;
    assert.equal(requestHitCounter, 2);
    assert(elapsedMs < 400, `Expected capped Retry-After delay (<400ms), got ${elapsedMs}ms`);
  });

  test('Fault Injection: Non-retryable HTTP 400 does NOT consume retry budget', async () => {
    requestHitCounter = 0;

    // Missing orderId triggers HTTP 400 Bad Request from /supplier/fulfill
    await assert.rejects(
      async () => {
        await client.requestWithRetry(
          `${externalUrl}/supplier/fulfill`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
          },
          { maxRetries: 3, timeoutMs: 500, initialDelayMs: 20, maxDelayMs: 100 }
        );
      },
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.equal(err.name, 'NonRetryableError');
        return true;
      }
    );

    // Must fail immediately on the 1st attempt without retrying
    assert.equal(requestHitCounter, 1);
  });
});

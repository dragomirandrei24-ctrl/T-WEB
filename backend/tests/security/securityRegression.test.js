import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config/config.js';
import {
  initDatabase,
  sequelize,
  User,
  Category,
  Product,
  Cart,
  CartItem,
  Order,
  OrderItem,
  OrderStateHistory,
  ORDER_STATES
} from '../../src/models/index.js';
import { generateToken, hashPassword } from '../../src/utils/security.js';

describe('Security Verification & Defensive Regression Suite (Local In-Process)', () => {
  let app;
  let admin, customer1, customer2, seller1, seller2;
  let adminToken, customer1Token, customer2Token, seller1Token, seller2Token;
  let category, seller1Product, limitedStockProduct;
  let customer1ReservedOrder, customer1ConfirmedOrder, customer1ShippedOrder, customer1DeliveredOrder;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);
    app = createApp();

    const passwordHash = await hashPassword('Password123!');

    admin = await User.create({
      email: 'sec_admin@test.local',
      passwordHash,
      fullName: 'Sec Admin',
      role: 'admin'
    });
    adminToken = generateToken({ id: admin.id, email: admin.email, role: admin.role });

    customer1 = await User.create({
      email: 'sec_customer1@test.local',
      passwordHash,
      fullName: 'Sec Customer 1',
      role: 'customer'
    });
    await Cart.create({ customerId: customer1.id });
    customer1Token = generateToken({ id: customer1.id, email: customer1.email, role: customer1.role });

    customer2 = await User.create({
      email: 'sec_customer2@test.local',
      passwordHash,
      fullName: 'Sec Customer 2',
      role: 'customer'
    });
    await Cart.create({ customerId: customer2.id });
    customer2Token = generateToken({ id: customer2.id, email: customer2.email, role: customer2.role });

    seller1 = await User.create({
      email: 'sec_seller1@test.local',
      passwordHash,
      fullName: 'Sec Seller 1',
      role: 'seller'
    });
    seller1Token = generateToken({ id: seller1.id, email: seller1.email, role: seller1.role });

    seller2 = await User.create({
      email: 'sec_seller2@test.local',
      passwordHash,
      fullName: 'Sec Seller 2',
      role: 'seller'
    });
    seller2Token = generateToken({ id: seller2.id, email: seller2.email, role: seller2.role });

    category = await Category.create({
      name: 'Security Test Category',
      slug: 'sec-test-cat'
    });

    seller1Product = await Product.create({
      sellerId: seller1.id,
      categoryId: category.id,
      title: 'Protected Item',
      description: 'Owned by Seller 1',
      price: 100.0,
      stock: 50,
      isActive: true
    });

    limitedStockProduct = await Product.create({
      sellerId: seller1.id,
      categoryId: category.id,
      title: 'Scarce Item',
      description: 'Limited stock concurrency test item',
      price: 25.0,
      stock: 3,
      isActive: true
    });

    const makeOrder = async (num, status) => {
      const order = await Order.create({
        customerId: customer1.id,
        orderNumber: num,
        status,
        totalAmount: 100.0,
        shippingAddress: '10 Security Verification St',
        version: 2
      });
      await OrderItem.create({
        orderId: order.id,
        productId: seller1Product.id,
        sellerId: seller1.id,
        quantity: 1,
        unitPrice: 100.0,
        subtotal: 100.0
      });
      return order;
    };

    customer1ReservedOrder = await makeOrder('SEC-ORD-RES', ORDER_STATES.RESERVED);
    customer1ConfirmedOrder = await makeOrder('SEC-ORD-CONF', ORDER_STATES.CONFIRMED);
    customer1ShippedOrder = await makeOrder('SEC-ORD-SHIP', ORDER_STATES.SHIPPED);
    customer1DeliveredOrder = await makeOrder('SEC-ORD-DEL', ORDER_STATES.DELIVERED);
  });

  test('1. Privilege Escalation: self-registering with role=admin is denied (403)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'escalate@test.local',
        password: 'Password123!',
        fullName: 'Escalation Check',
        role: 'admin'
      });

    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'FORBIDDEN_ROLE');
  });

  test('2. BOLA/IDOR: Customer 2 cannot read or transition Customer 1 order (403)', async () => {
    const readRes = await request(app)
      .get(`/api/orders/${customer1ReservedOrder.id}`)
      .set('Authorization', `Bearer ${customer2Token}`);
    assert.equal(readRes.status, 403);
    assert.equal(readRes.body.code, 'FORBIDDEN');

    const writeRes = await request(app)
      .post(`/api/orders/${customer1ReservedOrder.id}/transitions`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ targetState: ORDER_STATES.CANCELLED });
    assert.equal(writeRes.status, 403);
    assert.equal(writeRes.body.code, 'FORBIDDEN');
  });

  test('3. BOLA/IDOR: Seller 2 cannot modify/delete Seller 1 product or view Seller 1 order (403)', async () => {
    await request(app)
      .put(`/api/products/${seller1Product.id}`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .send({ price: 0.01 })
      .expect(403);

    await request(app)
      .delete(`/api/products/${seller1Product.id}`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .expect(403);

    await request(app)
      .get(`/api/orders/${customer1ReservedOrder.id}`)
      .set('Authorization', `Bearer ${seller2Token}`)
      .expect(403);
  });

  test('4. Broken Function-Level Authorization: Customer/Seller blocked from privileged actions (403)', async () => {
    // Customer creating product
    await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ title: 'Unauthorized', price: 10, stock: 1, categoryId: category.id })
      .expect(403);

    // Customer trying to mark order SHIPPED
    await request(app)
      .post(`/api/orders/${customer1ConfirmedOrder.id}/transitions`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ targetState: ORDER_STATES.SHIPPED })
      .expect(403);

    // Seller trying to mark order DELIVERED (only carrier/admin/system/webhook)
    await request(app)
      .post(`/api/orders/${customer1ShippedOrder.id}/transitions`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ targetState: ORDER_STATES.DELIVERED })
      .expect(403);

    // Seller accessing cart endpoint
    await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${seller1Token}`)
      .expect(403);
  });

  test('5. JWT Integrity: missing, malformed, wrong-secret, and expired tokens return 401', async () => {
    // Missing token
    await request(app).get('/api/auth/me').expect(401);

    // Malformed / unsigned token
    await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJpZCI6IjEiLCJyb2xlIjoiYWRtaW4ifQ.')
      .expect(401);

    // Wrong signing secret
    const forgedToken = jwt.sign(
      { id: admin.id, email: admin.email, role: 'admin' },
      'wrong-signing-secret'
    );
    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${forgedToken}`)
      .expect(401);

    // Expired token
    const expiredToken = jwt.sign(
      { id: customer1.id, email: customer1.email, role: 'customer' },
      config.jwtSecret,
      { expiresIn: -10 }
    );
    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
  });

  test('6. Webhook Auth & Replay Protection: missing/wrong secret rejected (401), duplicate ignored', async () => {
    // Missing secret
    await request(app)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', 'sec-wh-missing')
      .send({ eventType: 'CARRIER_DELIVERED', orderId: customer1ShippedOrder.id })
      .expect(401);

    // Wrong secret
    await request(app)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', 'sec-wh-wrong')
      .set('x-webhook-secret', 'invalid-secret')
      .send({ eventType: 'CARRIER_DELIVERED', orderId: customer1ShippedOrder.id })
      .expect(401);

    // Missing idempotency key
    await request(app)
      .post('/api/webhooks/delivery')
      .set('x-webhook-secret', config.webhookSecret)
      .send({ eventType: 'CARRIER_DELIVERED', orderId: customer1ShippedOrder.id })
      .expect(400);

    // Valid first webhook + duplicate replay
    const key = `sec-wh-replay-${Date.now()}`;
    const first = await request(app)
      .post('/api/webhooks/delivery')
      .set('x-webhook-secret', config.webhookSecret)
      .set('x-idempotency-key', key)
      .send({ eventType: 'CARRIER_DELIVERED', orderId: customer1ShippedOrder.id })
      .expect(200);
    assert.equal(first.body.duplicate, false);

    const historyCountBefore = await OrderStateHistory.count({
      where: { orderId: customer1ShippedOrder.id }
    });

    const replay = await request(app)
      .post('/api/webhooks/delivery')
      .set('x-webhook-secret', config.webhookSecret)
      .set('x-idempotency-key', key)
      .send({ eventType: 'CARRIER_DELIVERED', orderId: customer1ShippedOrder.id })
      .expect(200);
    assert.equal(replay.body.duplicate, true);

    const historyCountAfter = await OrderStateHistory.count({
      where: { orderId: customer1ShippedOrder.id }
    });
    assert.equal(historyCountAfter, historyCountBefore);
  });

  test('7. Workflow Bypass Prevention: illegal skips and terminal-state mutations return 409', async () => {
    // Admin cannot mutate terminal DELIVERED order
    await request(app)
      .post(`/api/orders/${customer1DeliveredOrder.id}/transitions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ targetState: ORDER_STATES.CANCELLED })
      .expect(409);

    // Seller cannot revert CONFIRMED -> CREATED
    await request(app)
      .post(`/api/orders/${customer1ConfirmedOrder.id}/transitions`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({ targetState: ORDER_STATES.CREATED })
      .expect(409);

    // Admin cannot skip RESERVED -> DELIVERED
    await request(app)
      .post(`/api/orders/${customer1ReservedOrder.id}/transitions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ targetState: ORDER_STATES.DELIVERED })
      .expect(409);
  });

  test('8. Input Validation & Parameterized Queries: SQL metacharacters, unsafe URLs, malformed & oversized bodies', async () => {
    // SQL metacharacters in search treated as literal text
    const sqliRes = await request(app)
      .get("/api/products?search=%27%20OR%20%271%27=%271")
      .expect(200);
    assert.equal(sqliRes.body.products.length, 0);

    // Unsafe URL scheme rejected
    await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'Scheme Check',
        price: 10,
        stock: 5,
        categoryId: category.id,
        imageUrl: 'javascript:alert(1)'
      })
      .expect(400);

    // Negative / non-numeric cart quantities rejected
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ productId: seller1Product.id, quantity: -5 })
      .expect(400);
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ productId: seller1Product.id, quantity: 'abc' })
      .expect(400);

    // Malformed JSON
    await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": invalid}')
      .expect(400);

    // Oversized JSON (> 100kb limit)
    const oversized = JSON.stringify({ shippingAddress: 'A'.repeat(120 * 1024) });
    const bigRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .set('Content-Type', 'application/json')
      .send(oversized);
    assert.equal(bigRes.status, 413);
  });

  test('9. Auth Rate Limiting: repeated failed login attempts trigger 429 TOO_MANY_REQUESTS', async () => {
    const rateLimitedApp = createApp({
      enableAuthRateLimit: true,
      authRateLimitMax: 5,
      authRateLimitWindowMs: 60000
    });

    for (let i = 0; i < 5; i++) {
      await request(rateLimitedApp)
        .post('/api/auth/login')
        .send({ email: customer1.email, password: 'WrongPassword!' })
        .expect(401);
    }

    const blocked = await request(rateLimitedApp)
      .post('/api/auth/login')
      .send({ email: customer1.email, password: 'WrongPassword!' })
      .expect(429);
    assert.equal(blocked.body.code, 'TOO_MANY_REQUESTS');
    assert(blocked.headers['retry-after']);
  });

  test('10. HTTP Security Headers & CORS Policy', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted.example')
      .expect(200);

    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-site');
    assert.equal(res.headers['content-security-policy'], "default-src 'none'; frame-ancestors 'none'");
    assert.equal(res.headers['x-powered-by'], undefined);
    // Untrusted origin is not reflected (cors uses configured origin only)
    assert.notEqual(res.headers['access-control-allow-origin'], 'https://untrusted.example');
    assert.notEqual(res.headers['access-control-allow-origin'], '*');
  });

  test('11. Stock Scarcity & DB CHECK Boundary: cannot reserve beyond stock or write negative stock', async () => {
    const passwordHash = await hashPassword('Password123!');
    const buyerTokens = [];
    for (let i = 1; i <= 4; i++) {
      const buyer = await User.create({
        email: `sec_scarcity_${i}@test.local`,
        passwordHash,
        fullName: `Scarcity Buyer ${i}`,
        role: 'customer'
      });
      const cart = await Cart.create({ customerId: buyer.id });
      await CartItem.create({
        cartId: cart.id,
        productId: limitedStockProduct.id,
        quantity: 1
      });
      buyerTokens.push(generateToken({ id: buyer.id, email: buyer.email, role: buyer.role }));
    }

    const statuses = [];
    for (const token of buyerTokens) {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({ shippingAddress: 'Scarcity Check St 1' });
      statuses.push(res.status);
    }

    assert.equal(statuses.filter((s) => s === 201).length, 3);
    assert.equal(statuses.filter((s) => s === 409).length, 1);

    const updatedProduct = await Product.findByPk(limitedStockProduct.id);
    assert.equal(updatedProduct.stock, 0);

    // Confirm raw DB boundary CHECK constraint rejects negative stock
    await assert.rejects(async () => {
      await sequelize.query(`UPDATE products SET stock = -1 WHERE id = '${limitedStockProduct.id}'`);
    });
  });

  test('11b. Concurrent Checkout Resilience: 10 simultaneous checkouts for 3 units never oversell or crash', async () => {
    const raceProduct = await Product.create({
      sellerId: seller1.id,
      categoryId: category.id,
      title: 'Concurrent Race Item',
      description: 'Dedicated stock=3 product for parallel checkout check',
      price: 30.0,
      stock: 3,
      isActive: true
    });

    const passwordHash = await hashPassword('Password123!');
    const buyerTokens = [];
    for (let i = 1; i <= 10; i++) {
      const buyer = await User.create({
        email: `sec_race_${i}@test.local`,
        passwordHash,
        fullName: `Race Buyer ${i}`,
        role: 'customer'
      });
      const cart = await Cart.create({ customerId: buyer.id });
      await CartItem.create({
        cartId: cart.id,
        productId: raceProduct.id,
        quantity: 1
      });
      buyerTokens.push(generateToken({ id: buyer.id, email: buyer.email, role: buyer.role }));
    }

    const responses = await Promise.all(
      buyerTokens.map((token) =>
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${token}`)
          .send({ shippingAddress: 'Concurrent Checkout Lab 1' })
      )
    );

    assert.equal(responses.filter((r) => r.status === 201).length, 3);
    assert.equal(responses.filter((r) => r.status === 409).length, 7);
    assert.equal(responses.filter((r) => r.status >= 500).length, 0);

    const updatedProduct = await Product.findByPk(raceProduct.id);
    assert.equal(updatedProduct.stock, 0);
  });

  test('12. Sensitive Data Exposure: API responses never return passwordHash', async () => {
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    assert.equal(meRes.body.user.passwordHash, undefined);

    const productsRes = await request(app).get('/api/products?limit=5').expect(200);
    for (const p of productsRes.body.products) {
      assert.equal(p.seller?.passwordHash, undefined);
    }

    const orderRes = await request(app)
      .get(`/api/orders/${customer1ReservedOrder.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    assert.equal(orderRes.body.order.customer?.passwordHash, undefined);
    for (const item of orderRes.body.order.items) {
      assert.equal(item.seller?.passwordHash, undefined);
    }
  });
});

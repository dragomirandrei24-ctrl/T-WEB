import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, User, Category, Product, Order, OrderItem, ORDER_STATES } from '../../src/models/index.js';
import { generateToken } from '../../src/utils/security.js';

describe('Admin & Seller Orders & Error Handling Integration Tests', () => {
  let app;
  let admin, seller, otherSeller, customer;
  let adminToken, sellerToken, otherSellerToken, customerToken;
  let category, product, order;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);
    app = createApp();

    admin = await User.create({
      email: 'admin_test@test.com',
      passwordHash: 'dummy',
      fullName: 'Admin User',
      role: 'admin'
    });
    adminToken = generateToken({ id: admin.id, email: admin.email, role: admin.role });

    seller = await User.create({
      email: 'seller_orders@test.com',
      passwordHash: 'dummy',
      fullName: 'Order Handling Seller',
      role: 'seller'
    });
    sellerToken = generateToken({ id: seller.id, email: seller.email, role: seller.role });

    otherSeller = await User.create({
      email: 'other_seller@test.com',
      passwordHash: 'dummy',
      fullName: 'Other Seller',
      role: 'seller'
    });
    otherSellerToken = generateToken({ id: otherSeller.id, email: otherSeller.email, role: otherSeller.role });

    customer = await User.create({
      email: 'customer_orders@test.com',
      passwordHash: 'dummy',
      fullName: 'Ordering Customer',
      role: 'customer'
    });
    customerToken = generateToken({ id: customer.id, email: customer.email, role: customer.role });

    category = await Category.create({
      name: 'Order Handling Cat',
      slug: 'order-handling-cat'
    });

    product = await Product.create({
      sellerId: seller.id,
      categoryId: category.id,
      title: 'Monitored Drone',
      price: 250.00,
      stock: 12
    });

    order = await Order.create({
      customerId: customer.id,
      orderNumber: 'ORD-ADMIN-01',
      status: ORDER_STATES.CONFIRMED,
      totalAmount: 250.00,
      shippingAddress: '999 Admin Blvd',
      externalFulfillmentId: 'FULFILL-ADM-01'
    });

    await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      sellerId: seller.id,
      quantity: 1,
      unitPrice: 250.00,
      subtotal: 250.00
    });
  });

  test('GET /api/orders: Customer sees own orders with pagination and status filter', async () => {
    const res = await request(app)
      .get('/api/orders?status=CONFIRMED&page=1&limit=5')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    assert.equal(res.body.orders.length, 1);
    assert.equal(res.body.orders[0].id, order.id);
  });

  test('GET /api/orders: Seller sees orders containing their items', async () => {
    const res = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);

    assert.equal(res.body.orders.length, 1);
  });

  test('GET /api/orders: Other seller sees 0 orders for items they do not sell', async () => {
    const res = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${otherSellerToken}`)
      .expect(200);

    assert.equal(res.body.orders.length, 0);
  });

  test('GET /api/orders: Admin sees all platform orders with sorting', async () => {
    const res = await request(app)
      .get('/api/orders?sortBy=total_desc')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert(res.body.orders.length >= 1);
  });

  test('GET /api/orders/:id: Admin can inspect any order', async () => {
    const res = await request(app)
      .get(`/api/orders/${order.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    assert.equal(res.body.order.id, order.id);
  });

  test('POST /api/orders/:id/transitions: Seller transitions CONFIRMED -> SHIPPED', async () => {
    // Customer must be rejected with 403 on CONFIRMED -> SHIPPED
    await request(app)
      .post(`/api/orders/${order.id}/transitions`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ targetState: ORDER_STATES.SHIPPED })
      .expect(403);

    // Illegal jump CONFIRMED -> DELIVERED must be rejected with 409
    await request(app)
      .post(`/api/orders/${order.id}/transitions`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ targetState: ORDER_STATES.DELIVERED })
      .expect(409);

    const res = await request(app)
      .post(`/api/orders/${order.id}/transitions`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        targetState: ORDER_STATES.SHIPPED,
        reason: 'Seller packed and dispatched item'
      })
      .expect(200);

    assert.equal(res.body.order.status, ORDER_STATES.SHIPPED);
    assert(res.body.order.trackingNumber);
    assert(res.body.order.customer);
  });

  test('Error handling: 404 on non-existent order transition', async () => {
    await request(app)
      .post('/api/orders/00000000-0000-0000-0000-000000000000/transitions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetState: ORDER_STATES.CANCELLED
      })
      .expect(404);
  });

  test('Error handling: 400 on missing targetState', async () => {
    await request(app)
      .post(`/api/orders/${order.id}/transitions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);
  });

  test('GET /api/products/categories returns category list', async () => {
    const res = await request(app)
      .get('/api/products/categories')
      .expect(200);

    assert(Array.isArray(res.body.categories));
    assert(res.body.categories.length >= 1);
  });

  test('GET /api/health endpoint returns health status', async () => {
    const res = await request(app)
      .get('/api/health')
      .expect(200);

    assert.equal(res.body.status, 'UP');
  });
});

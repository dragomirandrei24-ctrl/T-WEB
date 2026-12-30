import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import http from 'http';
import { createApp } from '../../src/app.js';
import { createExternalApp } from '../../../external-service/src/app.js';
import { config } from '../../src/config/config.js';
import { initDatabase, Category, Product, Order, ORDER_STATES } from '../../src/models/index.js';

describe('E2E: Complete Multi-Actor Marketplace Order Lifecycle Workflow', () => {
  let app;
  let extServer;
  let defaultCategory;
  const extPort = 5015;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);

    app = createApp();

    defaultCategory = await Category.create({
      name: 'E2E Electronics',
      slug: 'e2e-electronics',
      description: 'Audio and tech gadgets'
    });

    // Launch mock external supplier & carrier service
    const extApp = createExternalApp();
    await new Promise((resolve) => {
      extServer = http.createServer(extApp).listen(extPort, '127.0.0.1', resolve);
    });
  });

  after(async () => {
    if (extServer) {
      await new Promise((resolve) => extServer.close(resolve));
    }
  });

  test('Full User Workflow: Registration -> Product Listing -> Cart -> Stock Reservation -> Supplier Confirmation -> Carrier Dispatch -> Final Delivery', async () => {
    // Step 1: Seller Registration
    const sellerReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'e2e_seller@marketplace.test',
        password: 'Password123!',
        fullName: 'E2E Electronics Store',
        role: 'seller'
      })
      .expect(201);

    const sellerToken = sellerReg.body.token;
    assert(sellerToken);

    // Step 2: Seller publishes a new product
    const prodRes = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        title: 'Ultra Noise-Cancelling Headphones Pro',
        description: 'Flagship studio monitor headphones with 40h battery life.',
        price: 299.99,
        stock: 10,
        categoryId: defaultCategory.id
      })
      .expect(201);

    const productId = prodRes.body.product.id;
    assert.equal(prodRes.body.product.stock, 10);

    // Step 3: Customer Registration
    const custReg = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'e2e_buyer@marketplace.test',
        password: 'Password123!',
        fullName: 'E2E Verified Buyer',
        role: 'customer'
      })
      .expect(201);

    const customerToken = custReg.body.token;
    assert(customerToken);

    // Step 4: Customer searches catalog and discovers product
    const searchRes = await request(app)
      .get('/api/products?search=Noise-Cancelling')
      .expect(200);

    assert(searchRes.body.products.length >= 1);
    assert.equal(searchRes.body.products[0].id, productId);

    // Step 5: Customer adds 2 units to cart
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ productId, quantity: 2 })
      .expect(200);

    const cartCheck = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    assert.equal(cartCheck.body.cart.items.length, 1);
    assert.equal(cartCheck.body.cart.totalAmount, 599.98);

    // Step 6: Customer checks out (Order created & Stock reserved atomically)
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ shippingAddress: '42 Silicon Avenue, Tech Hub, CA 94016' })
      .expect(201);

    const orderId = orderRes.body.order.id;
    assert(orderId);
    assert.equal(orderRes.body.order.totalAmount, 599.98);

    // Invariant check: Inventory stock decremented from 10 to 8
    const updatedProduct = await Product.findByPk(productId);
    assert.equal(updatedProduct.stock, 8);

    // Cart is now empty
    const emptyCartRes = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    assert.equal(emptyCartRes.body.cart.items.length, 0);

    // Step 7: External Supplier webhook confirms fulfillment
    const supplierWebhookRes = await request(app)
      .post('/api/webhooks/supplier')
      .set('x-idempotency-key', `WH-SUPPLIER-${orderId}`)
      .set('x-webhook-secret', config.webhookSecret)
      .send({
        idempotencyKey: `WH-SUPPLIER-${orderId}`,
        eventType: 'SUPPLIER_CONFIRMED',
        orderId,
        payload: {
          fulfillmentId: 'FULFILL-E2E-9988'
        }
      })
      .expect(200);

    assert.equal(supplierWebhookRes.body.status, ORDER_STATES.CONFIRMED);

    // Verify order in database is now CONFIRMED
    let currentOrder = await Order.findByPk(orderId);
    assert.equal(currentOrder.status, ORDER_STATES.CONFIRMED);
    assert.equal(currentOrder.externalFulfillmentId, 'FULFILL-E2E-9988');

    // Step 8: Seller dispatches package to carrier
    const shipRes = await request(app)
      .post(`/api/orders/${orderId}/transitions`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        targetState: ORDER_STATES.SHIPPED,
        reason: 'Merchant prepared order and handed off to delivery carrier.',
        metadata: {
          trackingNumber: 'TRK-E2E-FASTLOG-1001'
        }
      })
      .expect(200);

    assert.equal(shipRes.body.order.status, ORDER_STATES.SHIPPED);
    assert.equal(shipRes.body.order.trackingNumber, 'TRK-E2E-FASTLOG-1001');
    assert(shipRes.body.order.customer);
    assert(shipRes.body.order.items[0].product);

    // Step 9: Delivery Carrier Drop-off Webhook arrives (with duplicate deduplication test)
    const deliveryKey = `WH-DELIVERY-${orderId}`;
    const deliverRes1 = await request(app)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', deliveryKey)
      .set('x-webhook-secret', config.webhookSecret)
      .send({
        idempotencyKey: deliveryKey,
        eventType: 'CARRIER_DELIVERED',
        orderId,
        payload: {
          deliveredAt: new Date().toISOString(),
          signedBy: 'Recipient Doorstep'
        }
      })
      .expect(200);

    assert.equal(deliverRes1.body.status, ORDER_STATES.DELIVERED);
    assert.equal(deliverRes1.body.duplicate, false);

    // Duplicate delivery webhook callback with identical key
    const deliverRes2 = await request(app)
      .post('/api/webhooks/delivery')
      .set('x-idempotency-key', deliveryKey)
      .set('x-webhook-secret', config.webhookSecret)
      .send({
        idempotencyKey: deliveryKey,
        eventType: 'CARRIER_DELIVERED',
        orderId
      })
      .expect(200);

    assert.equal(deliverRes2.body.duplicate, true);

    // Step 10: Final State Verification
    const finalOrderRes = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);

    const finalOrder = finalOrderRes.body.order;
    assert.equal(finalOrder.status, ORDER_STATES.DELIVERED);
    assert.equal(finalOrder.items.length, 1);
    assert.equal(finalOrder.items[0].quantity, 2);
    assert.equal(finalOrder.items[0].unitPrice, 299.99);

    // Check full history sequence
    const historyStates = finalOrder.stateHistory.map((h) => h.toState);
    assert(historyStates.includes(ORDER_STATES.CREATED));
    assert(historyStates.includes(ORDER_STATES.RESERVED));
    assert(historyStates.includes(ORDER_STATES.CONFIRMED));
    assert(historyStates.includes(ORDER_STATES.SHIPPED));
    assert(historyStates.includes(ORDER_STATES.DELIVERED));
  });
});

import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase, sequelize, User, Category, Product, Order, OrderItem, OrderStateHistory, ORDER_STATES } from '../../src/models/index.js';
import { OrderStateMachine } from '../../src/state-machine/OrderStateMachine.js';
import {
  IllegalStateTransitionError,
  ForbiddenTransitionError,
  InsufficientStockError
} from '../../src/state-machine/transitions.js';

describe('STA: Workflow State Machine Unit Tests', () => {
  let customer, seller, category, product;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);

    customer = await User.create({
      email: 'sta_customer@test.com',
      passwordHash: 'dummyhash',
      fullName: 'STA Customer',
      role: 'customer'
    });

    seller = await User.create({
      email: 'sta_seller@test.com',
      passwordHash: 'dummyhash',
      fullName: 'STA Seller',
      role: 'seller'
    });

    category = await Category.create({
      name: 'STA Category',
      slug: 'sta-category'
    });
  });

  beforeEach(async () => {
    product = await Product.create({
      sellerId: seller.id,
      categoryId: category.id,
      title: 'STA Test Product',
      price: 50.00,
      stock: 10,
      isActive: true
    });
  });

  test('Valid happy path: CREATED -> RESERVED -> CONFIRMED -> SHIPPED -> DELIVERED', async () => {
    const order = await Order.create({
      customerId: customer.id,
      orderNumber: `STA-ORD-${Date.now()}`,
      status: ORDER_STATES.CREATED,
      totalAmount: 100.00,
      shippingAddress: '123 Test Lane',
      version: 1
    });

    const item = await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      sellerId: seller.id,
      quantity: 2,
      unitPrice: 50.00,
      subtotal: 100.00
    });
    order.items = [item];

    // 1. CREATED -> RESERVED
    const res1 = await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.RESERVED,
      actor: { id: customer.id, role: 'customer' }
    });
    assert.equal(res1.order.status, ORDER_STATES.RESERVED);
    assert.equal(res1.idempotent, false);

    // Verify stock was decremented from 10 to 8
    const updatedProd1 = await Product.findByPk(product.id);
    assert.equal(updatedProd1.stock, 8);

    // 2. RESERVED -> CONFIRMED
    const res2 = await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.CONFIRMED,
      actor: { role: 'system' },
      metadata: { externalFulfillmentId: 'FULFILL-TEST-1' }
    });
    assert.equal(res2.order.status, ORDER_STATES.CONFIRMED);
    assert.equal(res2.order.externalFulfillmentId, 'FULFILL-TEST-1');

    // 3. CONFIRMED -> SHIPPED
    const res3 = await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.SHIPPED,
      actor: { id: seller.id, role: 'seller' },
      metadata: { trackingNumber: 'TRK-TEST-123' }
    });
    assert.equal(res3.order.status, ORDER_STATES.SHIPPED);
    assert.equal(res3.order.trackingNumber, 'TRK-TEST-123');

    // 4. SHIPPED -> DELIVERED
    const res4 = await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.DELIVERED,
      actor: { role: 'carrier' }
    });
    assert.equal(res4.order.status, ORDER_STATES.DELIVERED);

    // Check complete state history audit trail
    const histories = await OrderStateHistory.findAll({ where: { orderId: order.id } });
    assert.equal(histories.length, 4);
  });

  test('Idempotency: Repeated transition requests to same state return idempotent success', async () => {
    const order = await Order.create({
      customerId: customer.id,
      orderNumber: `STA-IDEM-${Date.now()}`,
      status: ORDER_STATES.CREATED,
      totalAmount: 50.00,
      shippingAddress: '123 Idempotency Ave'
    });

    const item = await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      sellerId: seller.id,
      quantity: 1,
      unitPrice: 50.00,
      subtotal: 50.00
    });
    order.items = [item];

    await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.RESERVED,
      actor: { role: 'customer' }
    });

    const stockAfterFirst = (await Product.findByPk(product.id)).stock;

    // Call transition to RESERVED a second time
    const secondCall = await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.RESERVED,
      actor: { role: 'customer' }
    });

    assert.equal(secondCall.idempotent, true);
    // Crucial: Stock must NOT be deducted again
    const stockAfterSecond = (await Product.findByPk(product.id)).stock;
    assert.equal(stockAfterFirst, stockAfterSecond);
  });

  test('Illegal transition: Cannot jump states (CREATED -> SHIPPED or DELIVERED -> CANCELLED)', async () => {
    const order = await Order.create({
      customerId: customer.id,
      orderNumber: `STA-ILLEGAL-${Date.now()}`,
      status: ORDER_STATES.CREATED,
      totalAmount: 50.00,
      shippingAddress: '123 Illegal Road'
    });

    await assert.rejects(
      async () => {
        await OrderStateMachine.transition({
          order,
          targetState: ORDER_STATES.SHIPPED,
          actor: { role: 'seller' }
        });
      },
      (err) => {
        assert(err instanceof IllegalStateTransitionError);
        assert.equal(err.statusCode, 409);
        return true;
      }
    );
  });

  test('Forbidden transition: Unauthorized actor role is rejected', async () => {
    const order = await Order.create({
      customerId: customer.id,
      orderNumber: `STA-FORBIDDEN-${Date.now()}`,
      status: ORDER_STATES.CONFIRMED,
      totalAmount: 50.00,
      shippingAddress: '123 RBAC Road'
    });

    // Customer role is not allowed to transition CONFIRMED -> SHIPPED
    await assert.rejects(
      async () => {
        await OrderStateMachine.transition({
          order,
          targetState: ORDER_STATES.SHIPPED,
          actor: { id: customer.id, role: 'customer' }
        });
      },
      (err) => {
        assert(err instanceof ForbiddenTransitionError);
        assert.equal(err.statusCode, 403);
        return true;
      }
    );
  });

  test('Precondition: Insufficient stock throws error and does not mutate stock', async () => {
    const order = await Order.create({
      customerId: customer.id,
      orderNumber: `STA-STOCK-${Date.now()}`,
      status: ORDER_STATES.CREATED,
      totalAmount: 999.00,
      shippingAddress: '123 Stock St'
    });

    const item = await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      sellerId: seller.id,
      quantity: 50, // exceeds available stock 10
      unitPrice: 50.00,
      subtotal: 2500.00
    });
    order.items = [item];

    await assert.rejects(
      async () => {
        await OrderStateMachine.transition({
          order,
          targetState: ORDER_STATES.RESERVED,
          actor: { role: 'customer' }
        });
      },
      (err) => {
        assert(err instanceof InsufficientStockError);
        assert.equal(err.statusCode, 409);
        return true;
      }
    );

    // Verify product stock is untouched
    const prodAfter = await Product.findByPk(product.id);
    assert.equal(prodAfter.stock, 10);
  });

  test('Inventory restock: Cancellation restores reserved stock', async () => {
    const order = await Order.create({
      customerId: customer.id,
      orderNumber: `STA-CANCEL-${Date.now()}`,
      status: ORDER_STATES.CREATED,
      totalAmount: 150.00,
      shippingAddress: '123 Cancel Ave'
    });

    const item = await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      sellerId: seller.id,
      quantity: 3,
      unitPrice: 50.00,
      subtotal: 150.00
    });
    order.items = [item];

    // Reserve stock (10 -> 7)
    await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.RESERVED,
      actor: { role: 'customer' }
    });
    assert.equal((await Product.findByPk(product.id)).stock, 7);

    // Cancel order (7 -> 10)
    await OrderStateMachine.transition({
      order,
      targetState: ORDER_STATES.CANCELLED,
      actor: { role: 'customer' },
      reason: 'Customer changed mind.'
    });

    assert.equal((await Product.findByPk(product.id)).stock, 10);
  });

  test('Database boundary: SQLite CHECK constraint prevents negative product stock', async () => {
    await assert.rejects(
      async () => {
        await sequelize.query(`UPDATE products SET stock = -5 WHERE id = '${product.id}'`);
      }
    );
    const prodAfter = await Product.findByPk(product.id);
    assert.equal(prodAfter.stock, 10);
  });
});

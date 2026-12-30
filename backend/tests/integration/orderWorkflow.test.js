import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, User, Category, Product, Cart, ORDER_STATES } from '../../src/models/index.js';
import { generateToken } from '../../src/utils/security.js';

describe('Order & Cart Workflow Integration Tests', () => {
  let app;
  let customer1, customer2, seller;
  let customer1Token, customer2Token, sellerToken;
  let category, product;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);
    app = createApp();

    seller = await User.create({
      email: 'ord_seller@test.com',
      passwordHash: 'dummy',
      fullName: 'Order Seller',
      role: 'seller'
    });
    sellerToken = generateToken({ id: seller.id, email: seller.email, role: seller.role });

    customer1 = await User.create({
      email: 'ord_cust1@test.com',
      passwordHash: 'dummy',
      fullName: 'Customer One',
      role: 'customer'
    });
    customer1Token = generateToken({ id: customer1.id, email: customer1.email, role: customer1.role });
    await Cart.create({ customerId: customer1.id });

    customer2 = await User.create({
      email: 'ord_cust2@test.com',
      passwordHash: 'dummy',
      fullName: 'Customer Two',
      role: 'customer'
    });
    customer2Token = generateToken({ id: customer2.id, email: customer2.email, role: customer2.role });
    await Cart.create({ customerId: customer2.id });

    category = await Category.create({
      name: 'Order Category',
      slug: 'order-category'
    });

    product = await Product.create({
      sellerId: seller.id,
      categoryId: category.id,
      title: 'Gaming Keyboard RGB',
      price: 80.00,
      stock: 5,
      isActive: true
    });
  });

  test('Cart lifecycle: Add, view, update, and remove items', async () => {
    // 1. Add item to cart
    const addRes = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ productId: product.id, quantity: 2 })
      .expect(200);

    assert.equal(addRes.body.item.quantity, 2);

    // 2. View cart
    const viewRes = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);

    assert.equal(viewRes.body.cart.items.length, 1);
    assert.equal(viewRes.body.cart.totalAmount, 160.00);

    // 3. Update item quantity
    const itemId = viewRes.body.cart.items[0].id;
    await request(app)
      .put(`/api/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 3 })
      .expect(200);

    // 4. Exceeding stock in cart is rejected (400)
    await request(app)
      .put(`/api/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 10 })
      .expect(400);

    // 5. Remove item
    await request(app)
      .delete(`/api/cart/items/${itemId}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);

    const emptyRes = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customer1Token}`);
    assert.equal(emptyRes.body.cart.items.length, 0);
  });

  test('POST /api/orders rejects checkout when cart is empty (400)', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ shippingAddress: '100 Empty St' })
      .expect(400);

    assert.equal(res.body.code, 'EMPTY_CART');
  });

  test('Full checkout lifecycle & Object-level authorization protection', async () => {
    // 1. Add product to cart
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ productId: product.id, quantity: 2 })
      .expect(200);

    // Stock before checkout
    const stockBefore = (await Product.findByPk(product.id)).stock;

    // 2. Place order
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ shippingAddress: '456 Buyer Boulevard' })
      .expect(201);

    const createdOrder = orderRes.body.order;
    assert(createdOrder.id);
    assert.equal(createdOrder.totalAmount, 160.00);
    // Should have transitioned through CREATED to at least RESERVED (or CONFIRMED if downstream mock runs)
    assert([ORDER_STATES.RESERVED, ORDER_STATES.CONFIRMED].includes(createdOrder.status));

    // Verify inventory was decremented
    const stockAfter = (await Product.findByPk(product.id)).stock;
    assert.equal(stockAfter, stockBefore - 2);

    // Verify cart was emptied
    const cartRes = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customer1Token}`);
    assert.equal(cartRes.body.cart.items.length, 0);

    // 3. Object-level Authorization: Customer 2 must NOT access Customer 1's order
    await request(app)
      .get(`/api/orders/${createdOrder.id}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(403);

    // Customer 1 CAN access their own order
    const cust1OrderRes = await request(app)
      .get(`/api/orders/${createdOrder.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    assert.equal(cust1OrderRes.body.order.id, createdOrder.id);

    // 4. Cancel order & verify stock restock + illegal post-cancel jump
    const cancelActorToken = createdOrder.status === ORDER_STATES.RESERVED ? customer1Token : sellerToken;
    const cancelRes = await request(app)
      .post(`/api/orders/${createdOrder.id}/transitions`)
      .set('Authorization', `Bearer ${cancelActorToken}`)
      .send({
        targetState: ORDER_STATES.CANCELLED,
        reason: 'Cancellation test'
      })
      .expect(200);

    assert.equal(cancelRes.body.order.status, ORDER_STATES.CANCELLED);

    // Verify stock was restored back
    const stockRestored = (await Product.findByPk(product.id)).stock;
    assert.equal(stockRestored, stockBefore);

    // Illegal transition: Cannot transition from CANCELLED to SHIPPED
    await request(app)
      .post(`/api/orders/${createdOrder.id}/transitions`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({
        targetState: ORDER_STATES.SHIPPED
      })
      .expect(409);
  });

  test('Validation: Cart and Order reject non-numeric quantities and blank shippingAddress with 400', async () => {
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ productId: product.id, quantity: 'abc' })
      .expect(400);

    await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ shippingAddress: '   ' })
      .expect(400);
  });

  test('Cart integrity: Deactivated product flags hasIssues and blocks quantity increase', async () => {
    const tempProd = await Product.create({
      sellerId: seller.id,
      categoryId: category.id,
      title: 'Temporary Item',
      price: 15.00,
      stock: 5,
      isActive: true
    });

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ productId: tempProd.id, quantity: 1 })
      .expect(200);

    // Seller deactivates product while it sits in customer's cart
    await tempProd.update({ isActive: false });

    const cartRes = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    assert.equal(cartRes.body.cart.hasIssues, true);
    const cartItem = cartRes.body.cart.items.find((i) => i.productId === tempProd.id);
    assert.equal(cartItem.isAvailable, false);

    // Increasing quantity is rejected with 400
    await request(app)
      .put(`/api/cart/items/${cartItem.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ quantity: 2 })
      .expect(400);

    // Removing the item via quantity 0 or DELETE works
    await request(app)
      .delete(`/api/cart/items/${cartItem.id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
  });
});

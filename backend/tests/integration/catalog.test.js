import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { initDatabase, User, Category, Product } from '../../src/models/index.js';
import { generateToken } from '../../src/utils/security.js';

describe('Product Catalog API Integration Tests', () => {
  let app;
  let seller1, seller2, customer;
  let seller1Token, seller2Token, customerToken;
  let categoryElectronics, categoryBooks;
  let testProduct;

  before(async () => {
    process.env.NODE_ENV = 'test';
    await initDatabase(true);
    app = createApp();

    seller1 = await User.create({
      email: 'seller1_cat@test.com',
      passwordHash: 'dummy',
      fullName: 'Catalog Seller 1',
      role: 'seller'
    });
    seller1Token = generateToken({ id: seller1.id, email: seller1.email, role: seller1.role });

    seller2 = await User.create({
      email: 'seller2_cat@test.com',
      passwordHash: 'dummy',
      fullName: 'Catalog Seller 2',
      role: 'seller'
    });
    seller2Token = generateToken({ id: seller2.id, email: seller2.email, role: seller2.role });

    customer = await User.create({
      email: 'customer_cat@test.com',
      passwordHash: 'dummy',
      fullName: 'Catalog Customer',
      role: 'customer'
    });
    customerToken = generateToken({ id: customer.id, email: customer.email, role: customer.role });

    categoryElectronics = await Category.create({
      name: 'Electronics',
      slug: 'electronics'
    });

    categoryBooks = await Category.create({
      name: 'Books',
      slug: 'books'
    });

    // Seed sample products
    for (let i = 1; i <= 25; i++) {
      await Product.create({
        sellerId: seller1.id,
        categoryId: i % 2 === 0 ? categoryElectronics.id : categoryBooks.id,
        title: `Item Alpha ${i}`,
        description: `Description for Item Alpha ${i}`,
        price: i * 10.0,
        stock: 50,
        isActive: true
      });
    }

    testProduct = await Product.create({
      sellerId: seller1.id,
      categoryId: categoryElectronics.id,
      title: 'Target Wireless Speaker',
      description: 'Superb sound quality wireless speaker',
      price: 199.99,
      stock: 15,
      isActive: true
    });
  });

  test('GET /api/products returns paginated products with metadata', async () => {
    const res = await request(app)
      .get('/api/products?page=1&limit=10')
      .expect(200);

    assert.equal(res.body.products.length, 10);
    assert.equal(res.body.pagination.currentPage, 1);
    assert.equal(res.body.pagination.limit, 10);
    assert.equal(res.body.pagination.totalItems, 26);
    assert.equal(res.body.pagination.totalPages, 3);
    assert.equal(res.body.pagination.hasNextPage, true);
  });

  test('GET /api/products filters by category, price, and search text', async () => {
    const res = await request(app)
      .get(`/api/products?category=electronics&minPrice=150&search=Speaker`)
      .expect(200);

    assert.equal(res.body.products.length, 1);
    assert.equal(res.body.products[0].title, 'Target Wireless Speaker');
    assert.equal(res.body.products[0].category.slug, 'electronics');
  });

  test('GET /api/products sorts by price_asc', async () => {
    const res = await request(app)
      .get('/api/products?sortBy=price_asc&limit=5')
      .expect(200);

    const prices = res.body.products.map((p) => parseFloat(p.price));
    assert(prices[0] <= prices[1]);
    assert(prices[1] <= prices[2]);
  });

  test('GET /api/products/:id retrieves single product details', async () => {
    const res = await request(app)
      .get(`/api/products/${testProduct.id}`)
      .expect(200);

    assert.equal(res.body.product.id, testProduct.id);
    assert.equal(res.body.product.title, 'Target Wireless Speaker');
  });

  test('POST /api/products allows seller to create product', async () => {
    const res = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'New Seller Gadget',
        description: 'Brand new gadget created by seller',
        price: 89.50,
        stock: 30,
        categoryId: categoryElectronics.id
      })
      .expect(201);

    assert.equal(res.body.product.title, 'New Seller Gadget');
    assert.equal(res.body.product.sellerId, seller1.id);
  });

  test('POST /api/products forbids customer from creating product (403)', async () => {
    await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        title: 'Customer Product Attempt',
        price: 10.0,
        stock: 5,
        categoryId: categoryElectronics.id
      })
      .expect(403);
  });

  test('PUT /api/products/:id forbids unauthorized seller from modifying product (403)', async () => {
    await request(app)
      .put(`/api/products/${testProduct.id}`)
      .set('Authorization', `Bearer ${seller2Token}`) // seller 2 does not own testProduct
      .send({
        price: 9.99
      })
      .expect(403);
  });

  test('PUT /api/products/:id allows owner seller to update product', async () => {
    const res = await request(app)
      .put(`/api/products/${testProduct.id}`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        price: 179.99,
        stock: 25
      })
      .expect(200);

    assert.equal(res.body.product.price, 179.99);
    assert.equal(res.body.product.stock, 25);
  });

  test('DELETE /api/products/:id soft-deactivates product', async () => {
    await request(app)
      .delete(`/api/products/${testProduct.id}`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .expect(200);

    // Product should no longer be in active listing
    const res = await request(app)
      .get(`/api/products/${testProduct.id}`)
      .expect(404);
    assert.equal(res.body.code, 'PRODUCT_NOT_FOUND');
  });

  test('POST /api/products & PUT /api/products/:id reject invalid numbers or missing categoryId with 400', async () => {
    const badCreate = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'Bad Price Product',
        price: 'not-a-number',
        stock: 5,
        categoryId: categoryElectronics.id
      })
      .expect(400);
    assert.equal(badCreate.body.code, 'VALIDATION_ERROR');

    const badCatUpdate = await request(app)
      .put(`/api/products/${testProduct.id}`)
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        categoryId: '00000000-0000-0000-0000-000000000000'
      })
      .expect(400);
    assert.equal(badCatUpdate.body.code, 'INVALID_CATEGORY');

    await request(app)
      .get('/api/products?minPrice=200&maxPrice=50')
      .expect(400);

    await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${seller1Token}`)
      .send({
        title: 'XSS Image Product',
        price: 10,
        stock: 5,
        categoryId: categoryElectronics.id,
        imageUrl: 'javascript:alert(1)'
      })
      .expect(400);
  });
});

import { initDatabase, User, Category, Product, Cart, Order, OrderItem, OrderStateHistory, ORDER_STATES } from '../models/index.js';
import { hashPassword } from '../utils/security.js';

async function seed() {
  console.log('[SEED] Starting database seed process...');
  await initDatabase(true); // force drop and recreate tables

  const defaultPassword = 'Password123!';
  const passwordHash = await hashPassword(defaultPassword);

  // 1. Create Users
  console.log('[SEED] Creating Users (1 Admin, 5 Sellers, 20 Customers)...');
  await User.create({
    email: 'admin@marketplace.local',
    passwordHash,
    fullName: 'Platform Administrator',
    role: 'admin'
  });

  const sellers = [];
  for (let i = 1; i <= 5; i++) {
    const seller = await User.create({
      email: `seller${i}@marketplace.local`,
      passwordHash,
      fullName: `Merchant Seller ${i}`,
      role: 'seller'
    });
    sellers.push(seller);
  }

  const customers = [];
  for (let i = 1; i <= 20; i++) {
    const customer = await User.create({
      email: `customer${i}@marketplace.local`,
      passwordHash,
      fullName: `Customer User ${i}`,
      role: 'customer'
    });
    await Cart.create({ customerId: customer.id });
    customers.push(customer);
  }

  // 2. Create Categories
  console.log('[SEED] Creating Categories...');
  const categoryData = [
    { name: 'Electronics & Gadgets', slug: 'electronics-gadgets', description: 'Smartphones, laptops, accessories, and smart devices.' },
    { name: 'Home & Living', slug: 'home-living', description: 'Furniture, kitchenware, decor, and bedding.' },
    { name: 'Fashion & Apparel', slug: 'fashion-apparel', description: 'Men, women, and kids fashion and shoes.' },
    { name: 'Books & Stationery', slug: 'books-stationery', description: 'Academic books, fiction, office supplies, and art.' },
    { name: 'Sports & Outdoors', slug: 'sports-outdoors', description: 'Fitness gear, outdoor equipment, and sportswear.' },
    { name: 'Toys & Hobbies', slug: 'toys-hobbies', description: 'Board games, collectibles, puzzles, and model kits.' }
  ];

  const categories = await Promise.all(categoryData.map((c) => Category.create(c)));

  // 3. Generate 520 Products
  console.log('[SEED] Generating 520 Products across sellers and categories...');
  const productAdjectives = ['Ultra', 'Smart', 'Pro', 'Ergonomic', 'Vintage', 'Eco', 'Modern', 'Compact', 'Deluxe', 'Essential', 'Wireless', 'Premium', 'Portable', 'High-Performance', 'Sleek'];
  const productNouns = [
    ['Headphones', 'Laptop Stand', 'Mechanical Keyboard', 'USB-C Hub', 'Monitor', 'Smart Watch', 'Webcam', 'Microphone', 'Tablet', 'Earbuds'],
    ['Coffee Maker', 'Air Fryer', 'Desk Lamp', 'Blender', 'Vacuum Cleaner', 'Ceramic Mug', 'Bed Sheet Set', 'Throw Pillow', 'Storage Bin', 'Electric Kettle'],
    ['Cotton T-Shirt', 'Denim Jacket', 'Running Shoes', 'Leather Belt', 'Wool Sweater', 'Canvas Backpack', 'Sunglasses', 'Winter Beanie', 'Sports Cap', 'Casual Sneakers'],
    ['Notebook', 'Fountain Pen', 'Novel: The Tech Odyssey', 'Planner', 'Desk Organizer', 'Gel Pen Pack', 'Sketchbook', 'Highlighter Set', 'Bookmark Set', 'Paperweight'],
    ['Yoga Mat', 'Resistance Bands', 'Dumbbell Set', 'Water Bottle', 'Hiking Backpack', 'Camping Lantern', 'Jump Rope', 'Cycling Gloves', 'Trekking Poles', 'Fitness Tracker'],
    ['Building Blocks', 'Strategy Board Game', 'Drone', 'RC Car', 'Puzzle 1000pc', 'Action Figure', 'Card Game', 'Art Craft Kit', 'Model Airplane', 'Origami Paper']
  ];

  const products = [];
  let productIndex = 1;

  for (let catIdx = 0; catIdx < categories.length; catIdx++) {
    const category = categories[catIdx];
    const nounList = productNouns[catIdx];

    // Generate ~86-87 products per category to reach >= 500
    const countForCategory = catIdx < 4 ? 87 : 86; // 87*4 + 86*2 = 348 + 172 = 520 products

    for (let p = 0; p < countForCategory; p++) {
      const adj = productAdjectives[p % productAdjectives.length];
      const noun = nounList[p % nounList.length];
      const seller = sellers[p % sellers.length];
      const price = parseFloat(((p * 7.35 + 9.99) % 450 + 4.99).toFixed(2));
      const stock = 20 + ((p * 13) % 150);

      const product = await Product.create({
        sellerId: seller.id,
        categoryId: category.id,
        title: `${adj} ${noun} ${productIndex}`,
        description: `High-quality ${adj.toLowerCase()} ${noun.toLowerCase()} designed for everyday reliability and top performance. Produced and backed by ${seller.fullName}.`,
        price,
        stock,
        imageUrl: `https://picsum.photos/seed/prod-${productIndex}/400/300`,
        isActive: true
      });
      products.push(product);
      productIndex++;
    }
  }
  console.log(`[SEED] Created ${products.length} products successfully.`);

  // 4. Generate 110 Orders with complete State Histories
  console.log('[SEED] Generating 110 Orders across customers and lifecycle states...');
  const orderStatesPool = [
    ORDER_STATES.DELIVERED,
    ORDER_STATES.DELIVERED,
    ORDER_STATES.DELIVERED,
    ORDER_STATES.SHIPPED,
    ORDER_STATES.CONFIRMED,
    ORDER_STATES.RESERVED,
    ORDER_STATES.CANCELLED,
    ORDER_STATES.FAILED
  ];

  for (let o = 1; o <= 110; o++) {
    const customer = customers[o % customers.length];
    const targetState = orderStatesPool[o % orderStatesPool.length];
    const itemsCount = 1 + (o % 4); // 1 to 4 items per order

    let orderTotal = 0;
    const selectedProducts = [];
    for (let i = 0; i < itemsCount; i++) {
      const prod = products[(o * 7 + i * 11) % products.length];
      const qty = 1 + ((o + i) % 3);
      const subtotal = parseFloat((parseFloat(prod.price) * qty).toFixed(2));
      orderTotal += subtotal;
      selectedProducts.push({ product: prod, quantity: qty, unitPrice: parseFloat(prod.price), subtotal });
    }

    orderTotal = parseFloat(orderTotal.toFixed(2));
    const orderNumber = `ORD-SEED-${1000 + o}`;

    const order = await Order.create({
      customerId: customer.id,
      orderNumber,
      status: targetState,
      totalAmount: orderTotal,
      shippingAddress: `${100 + o} Innovation Way, Tech City, TC ${20000 + o}`,
      externalFulfillmentId: [ORDER_STATES.CONFIRMED, ORDER_STATES.SHIPPED, ORDER_STATES.DELIVERED].includes(targetState)
        ? `FULFILL-SEED-${1000 + o}`
        : null,
      trackingNumber: [ORDER_STATES.SHIPPED, ORDER_STATES.DELIVERED].includes(targetState)
        ? `TRK-SEED-${1000 + o}`
        : null,
      version: 1
    });

    // Create OrderItems
    for (const item of selectedProducts) {
      await OrderItem.create({
        orderId: order.id,
        productId: item.product.id,
        sellerId: item.product.sellerId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal
      });
    }

    // Build realistic State History Journey based on targetState
    // Journey: CREATED -> RESERVED -> [CONFIRMED] -> [SHIPPED] -> [DELIVERED]
    // Or -> CANCELLED or FAILED
    const historySteps = [
      { from: 'NONE', to: ORDER_STATES.CREATED, role: 'customer', reason: 'Customer initiated checkout.' }
    ];

    if (targetState === ORDER_STATES.FAILED && o % 2 === 0) {
      // Failed immediately at creation (e.g. stock failure)
      historySteps.push({ from: ORDER_STATES.CREATED, to: ORDER_STATES.FAILED, role: 'system', reason: 'Stock reservation failed.' });
    } else {
      historySteps.push({ from: ORDER_STATES.CREATED, to: ORDER_STATES.RESERVED, role: 'customer', reason: 'Inventory reserved atomically.' });

      if (targetState === ORDER_STATES.CANCELLED) {
        historySteps.push({ from: ORDER_STATES.RESERVED, to: ORDER_STATES.CANCELLED, role: 'customer', reason: 'Customer requested cancellation.' });
      } else if (targetState === ORDER_STATES.FAILED) {
        historySteps.push({ from: ORDER_STATES.RESERVED, to: ORDER_STATES.FAILED, role: 'webhook', reason: 'Supplier rejected fulfillment.' });
      } else if ([ORDER_STATES.CONFIRMED, ORDER_STATES.SHIPPED, ORDER_STATES.DELIVERED].includes(targetState)) {
        historySteps.push({ from: ORDER_STATES.RESERVED, to: ORDER_STATES.CONFIRMED, role: 'webhook', reason: 'Supplier confirmed availability.' });

        if ([ORDER_STATES.SHIPPED, ORDER_STATES.DELIVERED].includes(targetState)) {
          historySteps.push({ from: ORDER_STATES.CONFIRMED, to: ORDER_STATES.SHIPPED, role: 'carrier', reason: 'Carrier dispatched package.' });

          if (targetState === ORDER_STATES.DELIVERED) {
            historySteps.push({ from: ORDER_STATES.SHIPPED, to: ORDER_STATES.DELIVERED, role: 'carrier', reason: 'Carrier confirmed delivery.' });
          }
        }
      }
    }

    for (const step of historySteps) {
      await OrderStateHistory.create({
        orderId: order.id,
        fromState: step.from,
        toState: step.to,
        triggeredByActorRole: step.role,
        triggeredByUserId: step.role === 'customer' ? customer.id : null,
        reason: step.reason
      });
    }
  }

  console.log('[SEED] 110 Orders created with complete state histories.');
  console.log('[SEED] Database seed finished successfully!');
}

seed()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('[SEED] Error seeding database:', err);
    process.exit(1);
  });

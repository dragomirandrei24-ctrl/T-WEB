import { sequelize, initDatabase } from '../config/database.js';
import { User } from './User.js';
import { Category } from './Category.js';
import { Product } from './Product.js';
import { Cart } from './Cart.js';
import { CartItem } from './CartItem.js';
import { Order, ORDER_STATES } from './Order.js';
import { OrderItem } from './OrderItem.js';
import { OrderStateHistory } from './OrderStateHistory.js';
import { ProcessedWebhook } from './ProcessedWebhook.js';

// Setup Associations
// User <-> Product (Seller)
User.hasMany(Product, { foreignKey: 'sellerId', as: 'products', onDelete: 'CASCADE' });
Product.belongsTo(User, { foreignKey: 'sellerId', as: 'seller' });

// Category <-> Product
Category.hasMany(Product, { foreignKey: 'categoryId', as: 'products', onDelete: 'RESTRICT' });
Product.belongsTo(Category, { foreignKey: 'categoryId', as: 'category' });

// User <-> Cart (Customer)
User.hasOne(Cart, { foreignKey: 'customerId', as: 'cart', onDelete: 'CASCADE' });
Cart.belongsTo(User, { foreignKey: 'customerId', as: 'customer' });

// Cart <-> CartItem
Cart.hasMany(CartItem, { foreignKey: 'cartId', as: 'items', onDelete: 'CASCADE' });
CartItem.belongsTo(Cart, { foreignKey: 'cartId', as: 'cart' });

// Product <-> CartItem
Product.hasMany(CartItem, { foreignKey: 'productId', as: 'cartItems', onDelete: 'CASCADE' });
CartItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// User <-> Order (Customer)
User.hasMany(Order, { foreignKey: 'customerId', as: 'orders', onDelete: 'CASCADE' });
Order.belongsTo(User, { foreignKey: 'customerId', as: 'customer' });

// Order <-> OrderItem
Order.hasMany(OrderItem, { foreignKey: 'orderId', as: 'items', onDelete: 'CASCADE' });
OrderItem.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

// Product <-> OrderItem
Product.hasMany(OrderItem, { foreignKey: 'productId', as: 'orderItems', onDelete: 'RESTRICT' });
OrderItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// User <-> OrderItem (Seller)
User.hasMany(OrderItem, { foreignKey: 'sellerId', as: 'soldItems', onDelete: 'RESTRICT' });
OrderItem.belongsTo(User, { foreignKey: 'sellerId', as: 'seller' });

// Order <-> OrderStateHistory
Order.hasMany(OrderStateHistory, { foreignKey: 'orderId', as: 'stateHistory', onDelete: 'CASCADE' });
OrderStateHistory.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

// Order <-> ProcessedWebhook
Order.hasMany(ProcessedWebhook, { foreignKey: 'orderId', as: 'webhooks', onDelete: 'SET NULL' });
ProcessedWebhook.belongsTo(Order, { foreignKey: 'orderId', as: 'order' });

export {
  sequelize,
  initDatabase,
  User,
  Category,
  Product,
  Cart,
  CartItem,
  Order,
  ORDER_STATES,
  OrderItem,
  OrderStateHistory,
  ProcessedWebhook
};

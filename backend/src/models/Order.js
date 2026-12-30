import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export const ORDER_STATES = {
  CREATED: 'CREATED',
  RESERVED: 'RESERVED',
  CONFIRMED: 'CONFIRMED',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED'
};

export const Order = sequelize.define('Order', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  customerId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  orderNumber: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  status: {
    type: DataTypes.ENUM(...Object.values(ORDER_STATES)),
    allowNull: false,
    defaultValue: ORDER_STATES.CREATED
  },
  totalAmount: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    validate: {
      min: 0.00
    }
  },
  shippingAddress: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notEmpty: true
    }
  },
  externalFulfillmentId: {
    type: DataTypes.STRING,
    allowNull: true
  },
  trackingNumber: {
    type: DataTypes.STRING,
    allowNull: true
  },
  version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  }
}, {
  tableName: 'orders',
  timestamps: true,
  indexes: [
    { fields: ['customerId'] },
    { fields: ['status'] },
    { fields: ['orderNumber'] },
    { fields: ['createdAt'] }
  ]
});

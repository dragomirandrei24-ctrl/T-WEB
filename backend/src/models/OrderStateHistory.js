import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export const OrderStateHistory = sequelize.define('OrderStateHistory', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  orderId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  fromState: {
    type: DataTypes.STRING,
    allowNull: false
  },
  toState: {
    type: DataTypes.STRING,
    allowNull: false
  },
  triggeredByActorRole: {
    type: DataTypes.STRING,
    allowNull: false
  },
  triggeredByUserId: {
    type: DataTypes.UUID,
    allowNull: true
  },
  reason: {
    type: DataTypes.STRING,
    allowNull: true
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true
  }
}, {
  tableName: 'order_state_histories',
  timestamps: true,
  indexes: [
    { fields: ['orderId'] },
    { fields: ['createdAt'] }
  ]
});

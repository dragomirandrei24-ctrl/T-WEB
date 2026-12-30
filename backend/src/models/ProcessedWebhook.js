import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export const ProcessedWebhook = sequelize.define('ProcessedWebhook', {
  idempotencyKey: {
    type: DataTypes.STRING,
    primaryKey: true,
    allowNull: false
  },
  orderId: {
    type: DataTypes.UUID,
    allowNull: true
  },
  eventType: {
    type: DataTypes.STRING,
    allowNull: false
  },
  payload: {
    type: DataTypes.JSON,
    allowNull: true
  },
  processedAt: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
    allowNull: false
  }
}, {
  tableName: 'processed_webhooks',
  timestamps: false
});

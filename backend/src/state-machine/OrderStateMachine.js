import { runSerializedTransaction } from '../config/database.js';
import { Order, ORDER_STATES } from '../models/Order.js';
import { OrderItem } from '../models/OrderItem.js';
import { Product } from '../models/Product.js';
import { OrderStateHistory } from '../models/OrderStateHistory.js';
import {
  TRANSITIONS,
  IllegalStateTransitionError,
  ForbiddenTransitionError,
  InsufficientStockError
} from './transitions.js';

export class OrderStateMachine {
  /**
   * Find matching transition definition
   */
  static findTransition(fromState, toState) {
    return Object.values(TRANSITIONS).find(
      (t) => t.from === fromState && t.to === toState
    );
  }

  /**
   * Transition an order to a new state safely and idempotently.
   *
   * @param {Object} params
   * @param {string|Order} params.order - Order instance or Order ID
   * @param {string} params.targetState - Desired ORDER_STATES value
   * @param {Object} params.actor - { id: string, role: string }
   * @param {string} [params.reason] - Human-readable reason for audit
   * @param {Object} [params.metadata] - Extra payload details (trackingNumber, fulfillmentId, etc.)
   * @param {Transaction} [params.transaction] - Optional external Sequelize transaction
   */
  static async transition({
    order,
    targetState,
    actor = { role: 'system' },
    reason = '',
    metadata = {},
    transaction: externalTx = null
  }) {
    const safeMetadata = metadata || {};
    const runInTransaction = async (t) => {
      // Fetch fresh order with row lock inside the transaction to prevent stale reads
      let orderInstance = order;
      const orderId = typeof order === 'string' ? order : order?.id;
      if (!orderId) {
        throw new Error('Order not found');
      }

      if (typeof order === 'string' || !orderInstance.items || !externalTx) {
        orderInstance = await Order.findByPk(orderId, {
          include: [{ model: OrderItem, as: 'items' }],
          transaction: t,
          lock: t.LOCK?.UPDATE
        });
      }

      if (!orderInstance) {
        throw new Error('Order not found');
      }

      const currentState = orderInstance.status;

      // Idempotency: If order is already in the target state, return without side effects
      if (currentState === targetState) {
        return {
          order: orderInstance,
          idempotent: true,
          message: `Order is already in '${targetState}' state.`
        };
      }

      // Check transition legality
      const transitionDef = this.findTransition(currentState, targetState);
      if (!transitionDef) {
        throw new IllegalStateTransitionError(
          currentState,
          targetState,
          `No valid transition exists from ${currentState} to ${targetState}.`
        );
      }

      // Check actor permissions
      const actorRole = actor.role || 'system';
      if (!transitionDef.allowedRoles.includes(actorRole)) {
        throw new ForbiddenTransitionError(actorRole, `${currentState}->${targetState}`);
      }

      // Execute State-specific Preconditions & Side Effects
      if (currentState === ORDER_STATES.CREATED && targetState === ORDER_STATES.RESERVED) {
        await this._reserveStock(orderInstance.items, t);
      } else if (
        (currentState === ORDER_STATES.RESERVED || currentState === ORDER_STATES.CONFIRMED) &&
        (targetState === ORDER_STATES.CANCELLED || targetState === ORDER_STATES.FAILED)
      ) {
        // Order failed or cancelled after stock was reserved -> restore inventory
        await this._releaseStock(orderInstance.items, t);
      }

      // Update Order Fields
      if (safeMetadata.externalFulfillmentId) {
        orderInstance.externalFulfillmentId = safeMetadata.externalFulfillmentId;
      }
      if (safeMetadata.trackingNumber) {
        orderInstance.trackingNumber = safeMetadata.trackingNumber;
      }

      orderInstance.status = targetState;
      orderInstance.version = (orderInstance.version || 1) + 1;
      await orderInstance.save({ transaction: t });

      // Create Audit Trail Entry
      await OrderStateHistory.create(
        {
          orderId: orderInstance.id,
          fromState: currentState,
          toState: targetState,
          triggeredByActorRole: actorRole,
          triggeredByUserId: actor.id || null,
          reason: reason || transitionDef.description,
          metadata: Object.keys(safeMetadata).length > 0 ? safeMetadata : null
        },
        { transaction: t }
      );

      return {
        order: orderInstance,
        idempotent: false,
        message: `Order transitioned from '${currentState}' to '${targetState}'.`
      };
    };

    if (externalTx) {
      return runInTransaction(externalTx);
    }
    return runSerializedTransaction(runInTransaction);
  }

  /**
   * Atomically verify stock and decrement for all items.
   */
  static async _reserveStock(items, t) {
    if (!items || items.length === 0) return;

    for (const item of items) {
      const product = await Product.findByPk(item.productId, {
        transaction: t,
        lock: t.LOCK?.UPDATE
      });

      if (!product) {
        throw new Error(`Product ${item.productId} not found during stock reservation.`);
      }

      if (product.stock < item.quantity) {
        throw new InsufficientStockError(product.id, item.quantity, product.stock);
      }

      product.stock -= item.quantity;
      await product.save({ transaction: t });
    }
  }

  /**
   * Restock items when an order is cancelled or rejected.
   */
  static async _releaseStock(items, t) {
    if (!items || items.length === 0) return;

    for (const item of items) {
      const product = await Product.findByPk(item.productId, {
        transaction: t,
        lock: t.LOCK?.UPDATE
      });

      if (product) {
        product.stock += item.quantity;
        await product.save({ transaction: t });
      }
    }
  }
}

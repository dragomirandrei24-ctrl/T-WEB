import { ORDER_STATES } from '../models/Order.js';

export class StateMachineError extends Error {
  constructor(message, statusCode = 400, code = 'STATE_MACHINE_ERROR') {
    super(message);
    this.name = 'StateMachineError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class IllegalStateTransitionError extends StateMachineError {
  constructor(fromState, toState, reason) {
    super(
      `Illegal order state transition from '${fromState}' to '${toState}'. ${reason || ''}`.trim(),
      409,
      'ILLEGAL_STATE_TRANSITION'
    );
    this.fromState = fromState;
    this.toState = toState;
  }
}

export class ForbiddenTransitionError extends StateMachineError {
  constructor(role, transitionName) {
    super(
      `Actor role '${role}' is not authorized to execute transition '${transitionName}'.`,
      403,
      'FORBIDDEN_TRANSITION'
    );
    this.role = role;
    this.transitionName = transitionName;
  }
}

export class InsufficientStockError extends StateMachineError {
  constructor(productId, requested, available) {
    super(
      `Insufficient stock for product ${productId}. Requested: ${requested}, Available: ${available}.`,
      409,
      'INSUFFICIENT_STOCK'
    );
    this.productId = productId;
    this.requested = requested;
    this.available = available;
  }
}

export const TRANSITIONS = {
  RESERVE_STOCK: {
    from: ORDER_STATES.CREATED,
    to: ORDER_STATES.RESERVED,
    allowedRoles: ['customer', 'admin', 'system'],
    description: 'Reserve inventory for order'
  },
  FAIL_CREATION: {
    from: ORDER_STATES.CREATED,
    to: ORDER_STATES.FAILED,
    allowedRoles: ['system', 'admin'],
    description: 'Fail order creation due to stock or checkout error'
  },
  CONFIRM_SUPPLIER: {
    from: ORDER_STATES.RESERVED,
    to: ORDER_STATES.CONFIRMED,
    allowedRoles: ['seller', 'admin', 'system', 'webhook'],
    description: 'Supplier confirms availability and order readiness'
  },
  REJECT_SUPPLIER: {
    from: ORDER_STATES.RESERVED,
    to: ORDER_STATES.FAILED,
    allowedRoles: ['seller', 'admin', 'system', 'webhook'],
    description: 'Supplier rejects order fulfillment'
  },
  CANCEL_RESERVED: {
    from: ORDER_STATES.RESERVED,
    to: ORDER_STATES.CANCELLED,
    allowedRoles: ['customer', 'seller', 'admin'],
    description: 'Cancel order before confirmation'
  },
  SHIP_ORDER: {
    from: ORDER_STATES.CONFIRMED,
    to: ORDER_STATES.SHIPPED,
    allowedRoles: ['seller', 'admin', 'system', 'webhook'],
    description: 'Carrier dispatches order with tracking code'
  },
  CANCEL_CONFIRMED: {
    from: ORDER_STATES.CONFIRMED,
    to: ORDER_STATES.CANCELLED,
    allowedRoles: ['seller', 'admin'],
    description: 'Cancel order before shipment'
  },
  DELIVER_ORDER: {
    from: ORDER_STATES.SHIPPED,
    to: ORDER_STATES.DELIVERED,
    allowedRoles: ['carrier', 'admin', 'system', 'webhook'],
    description: 'Carrier confirms delivery to customer'
  }
};

import crypto from 'crypto';
import { runSerializedTransaction } from '../config/database.js';
import { Order, ORDER_STATES } from '../models/Order.js';
import { OrderItem } from '../models/OrderItem.js';
import { OrderStateHistory } from '../models/OrderStateHistory.js';
import { Product } from '../models/Product.js';
import { Cart } from '../models/Cart.js';
import { CartItem } from '../models/CartItem.js';
import { User } from '../models/User.js';
import { OrderStateMachine } from '../state-machine/OrderStateMachine.js';
import { IllegalStateTransitionError, ForbiddenTransitionError } from '../state-machine/transitions.js';
import { supplierCarrierClient } from '../external/SupplierCarrierClient.js';

const ORDER_DETAIL_INCLUDES = [
  {
    model: OrderItem,
    as: 'items',
    include: [
      { model: Product, as: 'product', attributes: ['id', 'title', 'imageUrl', 'price'] },
      { model: User, as: 'seller', attributes: ['id', 'fullName', 'email'] }
    ]
  },
  { model: User, as: 'customer', attributes: ['id', 'fullName', 'email'] },
  { model: OrderStateHistory, as: 'stateHistory' }
];

const ORDER_DETAIL_SORT = [[{ model: OrderStateHistory, as: 'stateHistory' }, 'createdAt', 'ASC']];

export async function createOrder(req, res, next) {
  try {
    const { shippingAddress } = req.body;

    if (typeof shippingAddress !== 'string' || !shippingAddress.trim()) {
      return res.status(400).json({
        error: 'shippingAddress is required.',
        code: 'VALIDATION_ERROR'
      });
    }

    const txOutcome = await runSerializedTransaction(async (transaction) => {
      // Retrieve customer cart
      const cart = await Cart.findOne({
        where: { customerId: req.user.id },
        include: [
          {
            model: CartItem,
            as: 'items',
            include: [{ model: Product, as: 'product' }]
          }
        ],
        transaction,
        lock: transaction.LOCK?.UPDATE
      });

      if (!cart || !cart.items || cart.items.length === 0) {
        return {
          status: 400,
          body: {
            error: 'Your cart is empty.',
            code: 'EMPTY_CART'
          }
        };
      }

      // Verify stock availability
      let totalAmount = 0;
      for (const item of cart.items) {
        if (!item.product || !item.product.isActive) {
          return {
            status: 400,
            body: {
              error: `Product '${item.product?.title || item.productId}' is no longer available.`,
              code: 'PRODUCT_UNAVAILABLE'
            }
          };
        }
        if (item.product.stock < item.quantity) {
          return {
            status: 409,
            body: {
              error: `Insufficient stock for '${item.product.title}'. Requested: ${item.quantity}, Available: ${item.product.stock}`,
              code: 'INSUFFICIENT_STOCK',
              productId: item.productId,
              availableStock: item.product.stock
            }
          };
        }
        totalAmount += parseFloat(item.product.price) * item.quantity;
      }

      const orderNumber = `ORD-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      // Create Order in CREATED status
      const order = await Order.create(
        {
          customerId: req.user.id,
          orderNumber,
          status: ORDER_STATES.CREATED,
          totalAmount: parseFloat(totalAmount.toFixed(2)),
          shippingAddress: shippingAddress.trim(),
          version: 1
        },
        { transaction }
      );

      // Create OrderItems with price snapshot
      const orderItems = [];
      for (const item of cart.items) {
        const unitPrice = parseFloat(item.product.price);
        const subtotal = parseFloat((unitPrice * item.quantity).toFixed(2));
        const createdItem = await OrderItem.create(
          {
            orderId: order.id,
            productId: item.productId,
            sellerId: item.product.sellerId,
            quantity: item.quantity,
            unitPrice,
            subtotal
          },
          { transaction }
        );
        orderItems.push(createdItem);
      }
      order.items = orderItems;

      // Log CREATED state in history
      await OrderStateHistory.create(
        {
          orderId: order.id,
          fromState: 'NONE',
          toState: ORDER_STATES.CREATED,
          triggeredByActorRole: req.user.role,
          triggeredByUserId: req.user.id,
          reason: 'Customer initiated checkout.'
        },
        { transaction }
      );

      // Trigger STA transition: CREATED -> RESERVED (atomically deducts stock)
      await OrderStateMachine.transition({
        order,
        targetState: ORDER_STATES.RESERVED,
        actor: { id: req.user.id, role: req.user.role },
        reason: 'Atomic stock reservation on checkout.',
        transaction
      });

      // Clear user cart
      await CartItem.destroy({ where: { cartId: cart.id }, transaction });

      return { order };
    });

    if (txOutcome.status) {
      return res.status(txOutcome.status).json(txOutcome.body);
    }

    const { order } = txOutcome;

    // EXT: Attempt external supplier fulfillment with resilient client
    let externalFulfillmentStatus = 'PENDING_RETRY';
    try {
      const supplierResult = await supplierCarrierClient.fulfillOrder(order);
      if (supplierResult && supplierResult.data && supplierResult.data.fulfillmentId) {
        externalFulfillmentStatus = 'CONFIRMED';
        // Transition to CONFIRMED on successful external supplier acknowledgement
        await OrderStateMachine.transition({
          order: order.id,
          targetState: ORDER_STATES.CONFIRMED,
          actor: { role: 'system' },
          reason: 'Supplier confirmed fulfillment.',
          metadata: {
            externalFulfillmentId: supplierResult.data.fulfillmentId,
            attempts: supplierResult.attempts
          }
        });
      }
    } catch (extError) {
      // Downstream failure logged. Order remains in RESERVED awaiting manual/webhook fulfillment or retry.
      console.warn(`[EXT Client] Supplier fulfillment postponed or failed for order ${order.id}:`, extError.message);
    }

    // Reload full order
    const updatedOrder = await Order.findByPk(order.id, {
      include: ORDER_DETAIL_INCLUDES,
      order: ORDER_DETAIL_SORT
    });

    return res.status(201).json({
      message: externalFulfillmentStatus === 'CONFIRMED'
        ? 'Order created and confirmed by supplier.'
        : 'Order created and stock reserved; awaiting supplier confirmation.',
      externalFulfillmentStatus,
      order: updatedOrder
    });
  } catch (err) {
    next(err);
  }
}

export async function getOrders(req, res, next) {
  try {
    const {
      page = 1,
      limit = 20,
      status,
      sortBy = 'newest'
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;

    const where = {};
    if (status) {
      where.status = status;
    }

    // Role-based filtering
    const itemInclude = {
      model: OrderItem,
      as: 'items',
      include: [{ model: Product, as: 'product', attributes: ['id', 'title', 'imageUrl', 'price'] }]
    };

    if (req.user.role === 'customer') {
      where.customerId = req.user.id;
    } else if (req.user.role === 'seller') {
      // Sellers only see orders where at least one item belongs to them
      itemInclude.where = { sellerId: req.user.id };
      itemInclude.required = true;
    }
    // Admin sees all without extra where

    let order = [['createdAt', 'DESC']];
    if (sortBy === 'oldest') order = [['createdAt', 'ASC']];
    else if (sortBy === 'total_asc') order = [['totalAmount', 'ASC']];
    else if (sortBy === 'total_desc') order = [['totalAmount', 'DESC']];

    const { count, rows } = await Order.findAndCountAll({
      where,
      include: [
        itemInclude,
        { model: User, as: 'customer', attributes: ['id', 'fullName', 'email'] },
        { model: OrderStateHistory, as: 'stateHistory', separate: true, order: [['createdAt', 'ASC']] }
      ],
      order,
      limit: limitNum,
      offset,
      distinct: true,
      col: 'id'
    });

    const totalPages = Math.ceil(count / limitNum);

    return res.status(200).json({
      orders: rows,
      pagination: {
        totalItems: count,
        totalPages,
        currentPage: pageNum,
        limit: limitNum,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function getOrderById(req, res, next) {
  try {
    const { id } = req.params;

    const order = await Order.findByPk(id, {
      include: [
        {
          model: OrderItem,
          as: 'items',
          include: [
            { model: Product, as: 'product', attributes: ['id', 'title', 'imageUrl', 'price'] },
            { model: User, as: 'seller', attributes: ['id', 'fullName', 'email'] }
          ]
        },
        { model: User, as: 'customer', attributes: ['id', 'fullName', 'email'] },
        { model: OrderStateHistory, as: 'stateHistory' }
      ],
      order: [[{ model: OrderStateHistory, as: 'stateHistory' }, 'createdAt', 'ASC']]
    });

    if (!order) {
      return res.status(404).json({
        error: 'Order not found',
        code: 'ORDER_NOT_FOUND'
      });
    }

    // Role / Object authorization check
    if (req.user.role === 'customer' && order.customerId !== req.user.id) {
      return res.status(403).json({
        error: 'You are not authorized to view this order.',
        code: 'FORBIDDEN'
      });
    }

    if (req.user.role === 'seller') {
      const hasSellerItems = order.items.some((item) => item.sellerId === req.user.id);
      if (!hasSellerItems) {
        return res.status(403).json({
          error: 'You are not authorized to view this order.',
          code: 'FORBIDDEN'
        });
      }
    }

    return res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

export async function transitionOrder(req, res, next) {
  try {
    const { id } = req.params;
    const { targetState, reason, metadata = {} } = req.body;

    if (!targetState) {
      return res.status(400).json({
        error: 'targetState is required.',
        code: 'VALIDATION_ERROR'
      });
    }

    const order = await Order.findByPk(id, {
      include: [{ model: OrderItem, as: 'items' }]
    });

    if (!order) {
      return res.status(404).json({
        error: 'Order not found',
        code: 'ORDER_NOT_FOUND'
      });
    }

    // Object authorization check
    if (req.user.role === 'customer' && order.customerId !== req.user.id) {
      return res.status(403).json({
        error: 'You are not authorized to modify this order.',
        code: 'FORBIDDEN'
      });
    }

    if (req.user.role === 'seller') {
      const hasSellerItems = order.items.some((item) => item.sellerId === req.user.id);
      if (!hasSellerItems) {
        return res.status(403).json({
          error: 'You are not authorized to modify this order.',
          code: 'FORBIDDEN'
        });
      }
    }

    // Pre-check transition legality & authorization BEFORE triggering external side effects
    const safeMetadata = metadata && typeof metadata === 'object' ? { ...metadata } : {};
    if (order.status !== targetState) {
      const transitionDef = OrderStateMachine.findTransition(order.status, targetState);
      if (!transitionDef) {
        throw new IllegalStateTransitionError(
          order.status,
          targetState,
          `No valid transition exists from ${order.status} to ${targetState}.`
        );
      }

      if (!transitionDef.allowedRoles.includes(req.user.role)) {
        throw new ForbiddenTransitionError(req.user.role, `${order.status}->${targetState}`);
      }

      // If transitioning RESERVED -> CONFIRMED manually, attempt supplier fulfillment with fallback
      if (targetState === ORDER_STATES.CONFIRMED && !safeMetadata.externalFulfillmentId) {
        try {
          const supplierResult = await supplierCarrierClient.fulfillOrder(order);
          if (supplierResult?.data?.fulfillmentId) {
            safeMetadata.externalFulfillmentId = supplierResult.data.fulfillmentId;
          }
        } catch {
          safeMetadata.externalFulfillmentId = `FULFILL-MANUAL-${Date.now()}`;
        }
      }

      // If transitioning CONFIRMED -> SHIPPED, trigger carrier dispatch with fallback
      if (targetState === ORDER_STATES.SHIPPED && !safeMetadata.trackingNumber) {
        try {
          const dispatchResult = await supplierCarrierClient.dispatchOrder(order);
          if (dispatchResult?.data?.trackingNumber) {
            safeMetadata.trackingNumber = dispatchResult.data.trackingNumber;
          }
        } catch {
          safeMetadata.trackingNumber = `TRK-MANUAL-${Date.now()}`;
        }
      }
    }

    const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 250) : '';
    const result = await OrderStateMachine.transition({
      order: order.id,
      targetState,
      actor: { id: req.user.id, role: req.user.role },
      reason: cleanReason,
      metadata: safeMetadata
    });

    const updatedOrder = await Order.findByPk(id, {
      include: ORDER_DETAIL_INCLUDES,
      order: ORDER_DETAIL_SORT
    });

    return res.status(200).json({
      message: result.message,
      idempotent: result.idempotent,
      order: updatedOrder
    });
  } catch (err) {
    next(err);
  }
}

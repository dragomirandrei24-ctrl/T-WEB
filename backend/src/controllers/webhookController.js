import { runSerializedTransaction } from '../config/database.js';
import { ProcessedWebhook } from '../models/ProcessedWebhook.js';
import { Order, ORDER_STATES } from '../models/Order.js';
import { OrderStateMachine } from '../state-machine/OrderStateMachine.js';
import { config } from '../config/config.js';

export async function handleWebhook(req, res, next) {
  const idempotencyKey = req.headers['x-idempotency-key'] || req.body?.idempotencyKey;
  const webhookSecret = req.headers['x-webhook-secret'];

  // Verify webhook secret strictly (reject missing or mismatched header)
  if (config.webhookSecret && webhookSecret !== config.webhookSecret) {
    return res.status(401).json({
      error: 'Invalid or missing webhook secret',
      code: 'INVALID_WEBHOOK_SECRET'
    });
  }

  if (!idempotencyKey || typeof idempotencyKey !== 'string') {
    return res.status(400).json({
      error: 'Missing x-idempotency-key header or idempotencyKey body field.',
      code: 'MISSING_IDEMPOTENCY_KEY'
    });
  }

  const { eventType, orderId } = req.body || {};
  const rawPayload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
  const payload = {
    ...rawPayload,
    ...(req.body?.fulfillmentId && !rawPayload.fulfillmentId ? { fulfillmentId: req.body.fulfillmentId } : {}),
    ...(req.body?.trackingNumber && !rawPayload.trackingNumber ? { trackingNumber: req.body.trackingNumber } : {}),
    ...(req.body?.reason && !rawPayload.reason ? { reason: req.body.reason } : {})
  };

  if (!eventType || !orderId) {
    return res.status(400).json({
      error: 'eventType and orderId are required in webhook payload.',
      code: 'VALIDATION_ERROR'
    });
  }

  try {
    const txOutcome = await runSerializedTransaction(async (transaction) => {
      // Check if already processed (Deduplication)
      const existing = await ProcessedWebhook.findByPk(idempotencyKey, {
        transaction,
        lock: transaction.LOCK?.UPDATE
      });

      if (existing) {
        return {
          status: 200,
          body: {
            success: true,
            duplicate: true,
            message: 'Webhook callback already processed. Skipping duplicate execution.',
            processedAt: existing.processedAt
          }
        };
      }

      const order = await Order.findByPk(orderId, { transaction });
      if (!order) {
        return {
          status: 404,
          body: {
            error: `Order ${orderId} not found.`,
            code: 'ORDER_NOT_FOUND'
          }
        };
      }

      // Record webhook in ProcessedWebhook inside transaction
      await ProcessedWebhook.create(
        {
          idempotencyKey,
          orderId,
          eventType,
          payload
        },
        { transaction }
      );

      // Apply state machine transition based on eventType
      let targetState = null;
      let transitionReason = `Webhook event: ${eventType}`;
      const metadata = { ...payload, idempotencyKey };

      switch (eventType) {
        case 'SUPPLIER_CONFIRMED':
          targetState = ORDER_STATES.CONFIRMED;
          if (payload.fulfillmentId) {
            metadata.externalFulfillmentId = payload.fulfillmentId;
          }
          break;

        case 'SUPPLIER_REJECTED':
          targetState = ORDER_STATES.FAILED;
          transitionReason = payload.reason || 'Supplier rejected fulfillment request.';
          break;

        case 'CARRIER_SHIPPED':
          targetState = ORDER_STATES.SHIPPED;
          if (payload.trackingNumber) {
            metadata.trackingNumber = payload.trackingNumber;
          }
          break;

        case 'CARRIER_DELIVERED':
          targetState = ORDER_STATES.DELIVERED;
          break;

        default:
          return {
            status: 200,
            body: {
              success: true,
              message: `Webhook event '${eventType}' acknowledged without state transition.`
            }
          };
      }

      // Execute state transition within the same transaction
      await OrderStateMachine.transition({
        order,
        targetState,
        actor: { role: 'webhook' },
        reason: transitionReason,
        metadata,
        transaction
      });

      return {
        status: 200,
        body: {
          success: true,
          duplicate: false,
          message: `Webhook processed successfully. Order transitioned to '${targetState}'.`,
          orderId,
          status: targetState
        }
      };
    });

    return res.status(txOutcome.status).json(txOutcome.body);
  } catch (err) {
    next(err);
  }
}

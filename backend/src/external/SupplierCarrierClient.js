import { config } from '../config/config.js';
import {
  RetryableError,
  NonRetryableError,
  isStatusRetryable,
  calculateBackoff,
  sleep
} from './retryPolicy.js';

export class SupplierCarrierClient {
  constructor(baseUrl = config.externalServiceUrl, defaultTimeoutMs = config.externalTimeoutMs, defaultMaxRetries = config.externalMaxRetries) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.defaultMaxRetries = defaultMaxRetries;
  }

  /**
   * Request fulfillment from external supplier service with timeout, retry & backoff.
   */
  async fulfillOrder(order, options = {}) {
    const idempotencyKey = options.idempotencyKey || `FULFILL-KEY-${order.id}-${order.version}`;
    const url = `${this.baseUrl}/supplier/fulfill`;

    const body = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      items: order.items ? order.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        unitPrice: i.unitPrice
      })) : [],
      idempotencyKey
    };

    const headers = {
      'Content-Type': 'application/json',
      'x-idempotency-key': idempotencyKey,
      ...(options.headers || {})
    };

    return this.requestWithRetry(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    }, {
      timeoutMs: options.timeoutMs || this.defaultTimeoutMs,
      maxRetries: options.maxRetries ?? this.defaultMaxRetries,
      initialDelayMs: options.initialDelayMs || 100
    });
  }

  /**
   * Request shipping dispatch from carrier service with timeout, retry & backoff.
   */
  async dispatchOrder(order, options = {}) {
    const idempotencyKey = options.idempotencyKey || `DISPATCH-KEY-${order.id}-${order.version}`;
    const url = `${this.baseUrl}/carrier/dispatch`;

    const body = {
      orderId: order.id,
      fulfillmentId: order.externalFulfillmentId,
      shippingAddress: order.shippingAddress,
      idempotencyKey
    };

    const headers = {
      'Content-Type': 'application/json',
      'x-idempotency-key': idempotencyKey,
      ...(options.headers || {})
    };

    return this.requestWithRetry(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    }, {
      timeoutMs: options.timeoutMs || this.defaultTimeoutMs,
      maxRetries: options.maxRetries ?? this.defaultMaxRetries,
      initialDelayMs: options.initialDelayMs || 100
    });
  }

  /**
   * Generic resilient HTTP request with timeout, exponential backoff, and jitter.
   */
  async requestWithRetry(url, fetchOptions = {}, retryConfig = {}) {
    const maxRetries = retryConfig.maxRetries ?? this.defaultMaxRetries;
    const timeoutMs = retryConfig.timeoutMs ?? this.defaultTimeoutMs;
    const initialDelayMs = retryConfig.initialDelayMs ?? 150;
    const maxDelayMs = retryConfig.maxDelayMs ?? 3000;

    let lastError = null;
    let attempts = 0;

    while (attempts <= maxRetries) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let retryAfterMs = null;

      try {
        attempts++;
        const response = await fetch(url, {
          ...fetchOptions,
          signal: controller.signal
        });
        clearTimeout(timer);

        if (!response.ok) {
          const status = response.status;
          const retryAfterHeader = response.headers?.get?.('retry-after');
          if (status === 429 && retryAfterHeader) {
            const parsedSec = parseFloat(retryAfterHeader);
            if (Number.isFinite(parsedSec) && parsedSec > 0) {
              retryAfterMs = Math.min(maxDelayMs, Math.floor(parsedSec * 1000));
            }
          }

          let errorPayload = null;
          try {
            errorPayload = await response.json();
          } catch {
            errorPayload = { raw: await response.text().catch(() => '') };
          }

          if (isStatusRetryable(status)) {
            throw new RetryableError(
              `Downstream service error: HTTP ${status}`,
              status,
              errorPayload
            );
          } else {
            throw new NonRetryableError(
              `Downstream client error: HTTP ${status}`,
              status,
              errorPayload
            );
          }
        }

        const data = await response.json();
        return {
          success: true,
          data,
          attempts,
          lastStatus: response.status
        };
      } catch (err) {
        clearTimeout(timer);

        const isTimeout = err.name === 'AbortError';
        const networkCode = err.code || err.cause?.code;
        const isNetworkRetryable = ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT'].includes(networkCode);
        const isRetryable = isTimeout || err instanceof RetryableError || isNetworkRetryable;

        lastError = isTimeout
          ? new RetryableError(`Request timeout after ${timeoutMs}ms`, 408, err)
          : err;

        if (!isRetryable || attempts > maxRetries) {
          break;
        }

        const delay = retryAfterMs !== null
          ? retryAfterMs
          : calculateBackoff(Math.max(0, attempts - 1), initialDelayMs, maxDelayMs);
        await sleep(delay);
      }
    }

    throw lastError;
  }
}

export const supplierCarrierClient = new SupplierCarrierClient();

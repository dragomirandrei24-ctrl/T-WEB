import express from 'express';
import cors from 'cors';

export function createExternalApp() {
  const app = express();
  app.disable('x-powered-by');
  const processedRequests = new Map();
  const MAX_CACHE_ENTRIES = 1000;

  function cacheResponse(key, value) {
    if (processedRequests.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = processedRequests.keys().next().value;
      processedRequests.delete(oldestKey);
    }
    processedRequests.set(key, value);
  }

  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  // Fault injection middleware
  app.use((req, res, next) => {
    const faultHeader = String(req.headers['x-simulate-fault'] || '').trim().toLowerCase();
    const delayHeader = req.headers['x-delay-ms'];
    const parsedDelay = delayHeader ? parseInt(delayHeader, 10) : NaN;
    const delayMs = Number.isFinite(parsedDelay) && parsedDelay > 0
      ? parsedDelay
      : (faultHeader === 'timeout' ? 3500 : 0);

    const applyFault = () => {
      if (faultHeader === '429') {
        res.setHeader('Retry-After', '1');
        return res.status(429).json({
          error: 'Too Many Requests',
          message: 'Rate limit exceeded in simulated external supplier/carrier.'
        });
      }

      if (faultHeader === '500') {
        return res.status(500).json({
          error: 'Internal Server Error',
          message: 'Simulated downstream service crash.'
        });
      }

      next();
    };

    if (delayMs > 0) {
      setTimeout(applyFault, delayMs);
    } else {
      applyFault();
    }
  });

  // Health check
  app.get('/health', (req, res) => {
    res.json({ status: 'UP', service: 'Simulated Supplier & Carrier Service' });
  });

  // Supplier Fulfillment Endpoint (idempotent by x-idempotency-key)
  app.post('/supplier/fulfill', (req, res) => {
    const { orderId, orderNumber, items } = req.body;
    const idempotencyKey = req.headers['x-idempotency-key'] || req.body.idempotencyKey;

    if (!orderId) {
      return res.status(400).json({ error: 'Missing orderId' });
    }

    if (idempotencyKey && processedRequests.has(`fulfill:${idempotencyKey}`)) {
      return res.status(200).json(processedRequests.get(`fulfill:${idempotencyKey}`));
    }

    const fulfillmentId = `FULFILL-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const responseBody = {
      success: true,
      fulfillmentId,
      orderId,
      orderNumber,
      status: 'CONFIRMED',
      idempotencyKey,
      itemsCount: items ? items.length : 0,
      estimatedDeliveryDays: 3
    };

    if (idempotencyKey) {
      cacheResponse(`fulfill:${idempotencyKey}`, responseBody);
    }

    return res.status(200).json(responseBody);
  });

  // Carrier Dispatch Endpoint (idempotent by x-idempotency-key)
  app.post('/carrier/dispatch', (req, res) => {
    const { orderId, fulfillmentId, shippingAddress } = req.body;
    const idempotencyKey = req.headers['x-idempotency-key'] || req.body.idempotencyKey;

    if (!orderId) {
      return res.status(400).json({ error: 'Missing orderId' });
    }

    if (idempotencyKey && processedRequests.has(`dispatch:${idempotencyKey}`)) {
      return res.status(200).json(processedRequests.get(`dispatch:${idempotencyKey}`));
    }

    const trackingNumber = `TRK-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const responseBody = {
      success: true,
      trackingNumber,
      orderId,
      fulfillmentId,
      shippingAddress,
      status: 'DISPATCHED',
      idempotencyKey,
      carrier: 'Simulated FastLogistics Inc.'
    };

    if (idempotencyKey) {
      cacheResponse(`dispatch:${idempotencyKey}`, responseBody);
    }

    return res.status(200).json(responseBody);
  });

  // Endpoint to simulate webhook firing to the backend (with optional duplicate simulation)
  app.post('/simulate/trigger-webhook', async (req, res) => {
    const { targetUrl, eventType, orderId, payload = {}, duplicate = false, idempotencyKey } = req.body;

    if (!targetUrl || !eventType || !orderId) {
      return res.status(400).json({ error: 'targetUrl, eventType, and orderId are required' });
    }

    const key = idempotencyKey || `WH-KEY-${Date.now()}-${Math.random().toString(36).substring(7)}`;

    const sendWebhook = async () => {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': key,
          'x-webhook-secret': process.env.WEBHOOK_SECRET || 'marketplace_internal_webhook_secret_key_2026'
        },
        body: JSON.stringify({
          idempotencyKey: key,
          eventType,
          orderId,
          timestamp: new Date().toISOString(),
          payload
        })
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    };

    try {
      const firstCall = await sendWebhook();
      let secondCall = null;

      if (duplicate) {
        // Send identical callback after 50ms to simulate duplicate network delivery
        await new Promise((resolve) => setTimeout(resolve, 50));
        secondCall = await sendWebhook();
      }

      return res.status(200).json({
        success: true,
        idempotencyKey: key,
        firstCall,
        secondCall
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err.message
      });
    }
  });

  return app;
}

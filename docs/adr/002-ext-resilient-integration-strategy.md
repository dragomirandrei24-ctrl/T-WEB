# ADR 002: Resilient External Integration (`EXT`) Strategy

## Status
Accepted

## Context
Marketplace systems depend on external third-party services (supplier warehouses, logistics carriers, tracking aggregators) across public networks. These downstream integrations are inherently untrusted and prone to deterministic and transient failures:
- **Rate Limiting (HTTP 429):** Downstream service throttles rapid traffic.
- **Transient Server Errors (HTTP 500, 502, 503, 504):** Temporary downstream crashes or restarts.
- **Hanging Sockets / Timeouts:** Slow network partitions holding backend worker threads indefinitely.
- **Duplicate Webhooks:** External carriers retransmitting delivery notifications multiple times due to network retries, risking duplicate inventory mutations or double shipments.

## Decision
We implemented a multi-layered resilient client and webhook deduplication strategy in `backend/src/external/` and `backend/src/controllers/webhookController.js`:

### 1. Explicit Request Timeouts
All outbound HTTP calls use Node.js native `fetch` coupled with an `AbortController`. A hard timeout (default 2000ms, configurable) aborts hanging sockets immediately, preventing socket pool exhaustion.

### 2. Bounded Retries with Full Jitter Exponential Backoff
Requests experiencing transient errors (HTTP 429, 5xx, or network timeouts) trigger bounded retries up to $N = 3$ attempts.
Backoff delay is calculated as:
$$\text{delay} = \min(\text{maxDelay}, \text{initialDelay} \times 2^{\text{attempt}}) \pm \text{jitter}$$
- Jitter factor ($\pm 20\%$) decorrelates retry bursts across concurrent requests, mitigating downstream "thundering herd" spikes.
- For HTTP `429` responses carrying a valid numeric `Retry-After` header, the client honors `min(maxDelayMs, Retry-After * 1000)` before retrying.
- Non-retryable client errors (HTTP 400, 401, 403, 404, 409) terminate immediately without wasting retry budget.

### 3. Outbound Idempotency Keys
Every outbound request sends a deterministic `x-idempotency-key` (e.g. `FULFILL-KEY-${order.id}-${order.version}`). Downstream systems can safely deduplicate retried fulfillment requests.

### 4. Inbound Webhook Deduplication Engine
All incoming callbacks from suppliers or carriers must provide an `x-idempotency-key`. 
Before triggering any state machine transition or database mutation:
1. The backend begins an atomic database transaction.
2. It queries the `ProcessedWebhook` table by primary key `idempotencyKey`.
3. If an entry already exists, the transaction rolls back and responds with HTTP 200 (`{ duplicate: true, message: 'Already processed' }`).
4. If new, it records the key and delegates state transition to `OrderStateMachine`.

This guarantees that **repeated external callbacks NEVER duplicate confirmation, stock reservation, or shipment**.

## Alternatives Considered
- **Unbounded Immediate Retries:**
  - *Cons:* Amplifies downstream outages by bombarding struggling services with immediate retry storms.
- **Circuit Breaker Only without Retry:**
  - *Cons:* Fast-fails transient network glitches that would have succeeded on a secondary attempt after a 100ms pause.
- **In-Memory Cache (Redis/Map) for Idempotency:**
  - *Cons:* In-memory caches lose state upon server restart, allowing duplicate processing if a delayed webhook arrives after a deployment. Storing idempotency keys directly in the relational database ensures strict ACID guarantees.

## Verification & Testing
- `tests/ext/resilientIntegration.test.js`:
  - Verified bounded retries and exponential backoff against simulated HTTP 429.
  - Verified bounded retries against simulated HTTP 500.
  - Verified `AbortController` timeout aborts hanging connections.
  - Verified webhook deduplication: identical second webhook returns `duplicate: true` and does not mutate order state twice.
- `tests/e2e/fullWorkflow.test.js`:
  - Verified webhook processing and deduplication in the full end-to-end purchasing lifecycle.

## Limitations
- Relational database deduplication table (`ProcessedWebhook`) will grow indefinitely unless an automated TTL cleanup job is scheduled (e.g. archiving events older than 90 days).
- In cases where downstream services take longer than total retry budget (e.g., 10+ seconds), requests fail gracefully and rely on asynchronous webhook callbacks or manual seller intervention.

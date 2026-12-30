# Package Verification: `EXT` — Resilient External Integration

## 1. Package Requirement Overview
The `EXT` package mandates a **local simulated external supplier/delivery service** capable of deterministic fault injection (HTTP 429, HTTP 500, request timeout, duplicate callbacks/webhooks) and a resilient client-side integration implementing explicit timeouts, bounded retries with backoff, coherent state tracking, and idempotency deduplication so that **repeated external callbacks NEVER duplicate confirmation, stock reservation, or shipment**.

---

## 2. Fault Injection Verification Matrix

| Injected Downstream Fault | Trigger Method | Simulator Behavior | Resilient Client / Webhook Engine Reaction | Verification Test Reference | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Rate Limit (429)** | Header `x-simulate-fault: 429` | Responds immediately with HTTP 429 and `Retry-After: 1` | Catches 429, honors capped `Retry-After` (or exponential backoff with jitter), and retries request up to `maxRetries` (verified via request hit counter). | `tests/ext/resilientIntegration.test.js`<br>*(test: Fault Injection 429)* | **VERIFIED PASS** |
| **Server Crash (500)** | Header `x-simulate-fault: 500` | Responds with HTTP 500 Internal Server Error | Retries up to bounded $N=3$ limit (verified via request hit counter), logs downstream failure, and terminates gracefully without corrupting database state. | `tests/ext/resilientIntegration.test.js`<br>*(test: Fault Injection 500)* | **VERIFIED PASS** |
| **Request Timeout** | Header `x-simulate-fault: timeout` or `x-delay-ms: 3500` | Holds HTTP socket open for 3500ms | Client `AbortController` triggers timeout abort at 2000ms (or test threshold) and retries bounded number of times (verified via request hit counter). | `tests/ext/resilientIntegration.test.js`<br>*(test: Request timeout)* | **VERIFIED PASS** |
| **Duplicate Outbound Request & Webhook Delivery** | Repeated `x-idempotency-key` on `/supplier/fulfill` or `/carrier/dispatch`; `POST /simulate/trigger-webhook` with JSON body `duplicate: true` | Simulator caches outbound responses (bounded Map) and fires identical authenticated webhook payloads twice with `x-idempotency-key` and `x-webhook-secret` | Webhook controller validates `x-webhook-secret` and checks `ProcessedWebhook` table in transaction. First call executes state change; second is detected as duplicate, logged, and acknowledged (HTTP 200 `{ duplicate: true }`) **without double-processing**. | `tests/ext/resilientIntegration.test.js`<br>*(tests: Webhook Security, Webhook Idempotency, External Simulator)*<br>`tests/e2e/fullWorkflow.test.js`<br>*(Step 9 duplicate callback)* | **VERIFIED PASS** |

---

## 3. Code Evidence References
- **Fault Simulator:** `external-service/src/app.js`
- **Retry Policy & Jitter:** `backend/src/external/retryPolicy.js`
- **Resilient Client:** `backend/src/external/SupplierCarrierClient.js`
- **Webhook Deduplication & Secret Verification:** `backend/src/controllers/webhookController.js`

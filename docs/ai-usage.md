# AI Usage & Individual Accountability Documentation

**Course:** Tehnologii Web / Web Technologies (2026–2027)  
**Team:** Dragomir Andrei-Silviu & Dragomir Bogdan — **Group 1078**  
**Mandatory Packages:** `EXT` + `STA`

---

## 1. AI Tool Usage Summary
- **AI Coding Agent:** Antigravity (Google DeepMind agentic coding assistant).
- **Scope of Assistance:** Architecture drafting, boilerplate scaffolding for Express/React modules, state machine transition matrix formalization, fault-injection simulator implementation, automated test suite drafting (`node:test` + `supertest`), load test scripts, and Markdown documentation.
- **Human Responsibility & Review:** Both team members reviewed generated diffs, verified behavior locally against SQLite and the simulated external service, inspected test and `c8` coverage outputs, and remain responsible for all delivered code and results. No paid services or TypeScript were introduced.

---

## 2. Significant Engineering Cases (One per Student)

### Case 1 — Dragomir Andrei-Silviu (Group 1078): Concurrent Checkout Serialization & SQLite Transaction Safety (`STA` + Core Invariant)
- **Requirement:** Enforce the core inventory invariant (`stock >= 0`, zero overselling) when multiple customers concurrently check out the same scarce product, using SQLite with Sequelize (`00-general-specifications.md` §3, §6).
- **Agent Contribution:** Proposed an initial checkout flow in `backend/src/controllers/orderController.js` and `backend/src/state-machine/OrderStateMachine.js` using `pool: { max: 1 }` and unmanaged Sequelize transactions (`sequelize.transaction()`).
- **Inspection:** Added and ran the concurrency regression test `11b` in `backend/tests/security/securityRegression.test.js`, firing 10 simultaneous `POST /api/orders` requests (`Promise.all`) against a product with `stock = 3`.
- **Issue / Limitation Found:** Under parallel writes on SQLite, unmanaged transactions outside `try/catch` triggered `SQLITE_BUSY` / `cannot rollback - no transaction is active` errors and dropped the connection instead of cleanly rejecting excess requests with HTTP `409`.
- **Remediation:** Configured `PRAGMA busy_timeout = 5000;` and introduced an in-process async mutex `runSerializedTransaction(callback)` in `backend/src/config/database.js` wrapping managed Sequelize transactions inside `orderController.js`, `webhookController.js`, and `OrderStateMachine.js`, backed by the DB-level `CHECK (stock >= 0)` constraint in `Product.js`.
- **Outcome:** Re-running `securityRegression.test.js` test `11b` yields deterministically **3 × `201`**, **7 × `409`**, **0 × `500`**, and final `stock = 0`. Direct SQL `UPDATE products SET stock = -1` is rejected by SQLite `CHECK`. (Single-process limitation documented in `docs/testing.md` §4 and `docs/capacity.md` §5: multi-process production deployments require PostgreSQL.)

### Case 2 — Dragomir Bogdan (Group 1078): Fault-Resilient External Integration & Webhook Deduplication (`EXT`)
- **Requirement:** Integrate a local simulated supplier/carrier service with deterministic `429`, `500`, timeout, and duplicate callback injection, ensuring bounded retries and guaranteeing that repeated webhooks never duplicate confirmation, reservation, or shipment (`01-architectural-challenges.md` — `EXT`, topic sheet §3–§5).
- **Agent Contribution:** Generated the simulated service (`external-service/src/app.js`), retry policy (`backend/src/external/retryPolicy.js`), HTTP client (`backend/src/external/SupplierCarrierClient.js`), webhook controller (`backend/src/controllers/webhookController.js`), and test suite (`backend/tests/ext/resilientIntegration.test.js`).
- **Inspection:** Reviewed retry bounds, `Retry-After` handling, timeout abort logic, simulator response caching, and webhook authentication/deduplication inside SQLite transactions.
- **Issue / Limitation Found:** Verified three risk areas: (1) unauthenticated webhooks could trigger state transitions without a shared secret; (2) an unbounded `Retry-After` header or unbounded in-memory cache in the simulator could stall requests or leak memory; (3) checking idempotency outside the transition transaction risks duplicate execution under concurrent retries.
- **Remediation:** Enforced strict `x-webhook-secret` checking (`401` on missing/mismatch), capped `Retry-After` parsing with `Math.min(maxDelayMs, ...)` alongside exponential backoff with ±20% jitter, bounded the simulator cache (`MAX_CACHE_ENTRIES = 1000`), and checked/inserted `ProcessedWebhook` (primary key `idempotencyKey`) inside the same `runSerializedTransaction` as `OrderStateMachine.transition`.
- **Outcome:** All 7 tests in `backend/tests/ext/resilientIntegration.test.js` pass (`429` = 3 attempts, `500` = 3 attempts, timeout = 2 attempts via `AbortController`, missing/bad secret = `401`, duplicate webhook and `/simulate/trigger-webhook` with `duplicate: true` return HTTP `200` with `duplicate: true` and zero extra `OrderStateHistory` entries). Trade-offs and table-growth limitation are recorded in `docs/adr/002-ext-resilient-integration-strategy.md`.

---

## 3. Defense Accountability Map
- **Dragomir Andrei-Silviu:** `backend/src/config/database.js`, `backend/src/state-machine/`, `backend/src/models/`, `backend/src/controllers/orderController.js`, `tests/unit/stateMachine.test.js`, `tests/security/securityRegression.test.js`, `docs/adr/001-sta-explicit-state-machine.md`.
- **Dragomir Bogdan:** `external-service/src/app.js`, `backend/src/external/`, `backend/src/controllers/webhookController.js`, `frontend/src/components/StateTimeline.jsx`, `tests/ext/resilientIntegration.test.js`, `tests/e2e/fullWorkflow.test.js`, `docs/adr/002-ext-resilient-integration-strategy.md`.

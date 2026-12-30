# Automated Testing Strategy, Coverage Summary & Risk Analysis

## 1. Test Strategy & Architectural Verification

The testing suite guarantees end-to-end reliability across business logic, relational invariants, state machine transitions, and external fault tolerance:

```text
       ┌────────────────────────┐
       │     E2E Workflow       │  tests/e2e/fullWorkflow.test.js
       │  Multi-Actor Lifecycle │  (Customer, Seller, Supplier, Carrier)
       └───────────┬────────────┘
                   │
       ┌───────────┴────────────┐
       │   Integration Tests    │  tests/integration/
       │ Auth, Catalog, Orders  │  (Auth, RBAC, Paginated Catalog, Orders)
       └───────────┬────────────┘
                   │
       ┌───────────┴────────────┐
       │   Package Verification │  tests/ext/, tests/unit/, tests/security/
       │  EXT Faults & STA FSM  │  (429, 500, Timeout, Idempotency, FSM, RBAC)
       └────────────────────────┘
```

---

## 2. Test Suites Summary

| Suite Category | File Path | Focus Area & Verified Scenarios |
| :--- | :--- | :--- |
| **`STA` State Machine Unit** | `tests/unit/stateMachine.test.js` | • Valid state progression (`CREATED` $\rightarrow$ `RESERVED` $\rightarrow$ `CONFIRMED` $\rightarrow$ `SHIPPED` $\rightarrow$ `DELIVERED`).<br>• Precondition check: Insufficient stock aborts transition and preserves inventory.<br>• Database boundary invariant: SQLite `CHECK (stock >= 0)` rejects negative stock at the DB level.<br>• Inventory restocking: Order cancellation or rejection restores exact stock quantities.<br>• Idempotent execution: Duplicate transition calls to current state return without side effects.<br>• Illegal state jumps (e.g. `CREATED` $\rightarrow$ `SHIPPED`) throw HTTP 409.<br>• Forbidden actor roles throw HTTP 403. |
| **`EXT` Fault Injection & Deduplication** | `tests/ext/resilientIntegration.test.js` | • Fault injection against HTTP 429 & HTTP 500: Verifies exact bounded retry hit counts (`maxRetries + 1`), capped `Retry-After` handling, and exponential backoff.<br>• Request timeout: Verifies `AbortController` interrupts slow connections and retries bounded times.<br>• Webhook Security: Missing or invalid `x-webhook-secret` returns HTTP 401.<br>• Webhook Deduplication & Simulator: Verifies repeated webhook (direct and via `/simulate/trigger-webhook` with `duplicate: true`) returns `{ duplicate: true }` and `/supplier/fulfill` caches repeated `x-idempotency-key` responses. |
| **Authentication & RBAC Integration** | `tests/integration/auth.test.js` | • Customer & Seller registration, automatic cart creation, and rejection of `admin` self-registration (403).<br>• Rejection of duplicate emails (409) and missing fields (400).<br>• Password verification via bcrypt (valid vs invalid 401) and case-insensitive email login.<br>• Security headers (`nosniff`, `DENY`, no `x-powered-by`), auth rate limiting (429 `TOO_MANY_REQUESTS`), malformed JSON handling (400 `INVALID_JSON`).<br>• Protected route authorization with/without bearer JWT tokens. |
| **Catalog & Collection Features** | `tests/integration/catalog.test.js` | • Server-side pagination (`page`, `limit`, `totalPages`, `hasNextPage`).<br>• Server-side filtering by category, search text, and price range.<br>• Server-side sorting (`price_asc`, `price_desc`, `newest`).<br>• Negative validation checks (invalid numbers, `minPrice > maxPrice`, `javascript:` imageUrl, invalid `categoryId` returning 400).<br>• Seller product creation and owner authorization guards (cross-seller modification returns 403).<br>• Soft-deactivation of products. |
| **Order & Cart Integration** | `tests/integration/orderWorkflow.test.js` | • Multi-item cart management (add, update quantity, remove, clear) and invalid quantity/shippingAddress rejection (400).<br>• Deactivated cart product flags `hasIssues: true` and blocks quantity increase (400).<br>• End-to-end checkout from cart with atomic inventory reservation, cancellation restock, and post-cancel illegal jump rejection (409).<br>• Object-level security: Cross-customer order access blocked with HTTP 403. |
| **Admin & Seller Management** | `tests/integration/adminSellerOrders.test.js` | • Seller view of orders filtered to their items.<br>• Admin view of all orders with sorting.<br>• Rejection of unauthorized customer transition (`CONFIRMED` $\rightarrow$ `SHIPPED`, 403) and illegal transition (`CONFIRMED` $\rightarrow$ `DELIVERED`, 409).<br>• Seller dispatching order to `SHIPPED`.<br>• 404 on non-existent order transition. |
| **End-to-End Workflow** | `tests/e2e/fullWorkflow.test.js` | • Complete user workflow: Seller registers & lists item $\rightarrow$ Customer registers, searches catalog, adds to cart $\rightarrow$ Customer checks out with stock deduction $\rightarrow$ Authenticated supplier webhook confirms fulfillment $\rightarrow$ Seller ships package $\rightarrow$ Carrier delivers package with duplicate webhook test. |
| **Security & Concurrency Regression** | `tests/security/securityRegression.test.js` | • 13 local in-process checks: admin self-reg blocked (403), BOLA/IDOR (403), BFLA (403), JWT tampering/expiry (401), webhook secret & replay (`401`/`duplicate: true`), illegal FSM skips (409), SQLi/XSS URL/malformed/oversized inputs (`400`/`413`), auth rate limiting (`429`), security headers & CORS, DB `CHECK (stock >= 0)`, 10 concurrent checkouts for 3 units (`3 × 201`, `7 × 409`, stock `0`, zero crashes), and no `passwordHash` leakage. |

---

## 3. Code Coverage Report

Test coverage was measured using `c8` across all **64 tests (8 suites, 64 passed, 0 failed)** targeting backend application code:

```text
---------------------------|---------|----------|---------|---------|-------------------------------
File                       | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s             
---------------------------|---------|----------|---------|---------|-------------------------------
All files                  |   87.73 |    72.59 |   94.54 |   87.73 |                               
 src                       |    75.2 |     82.6 |   66.66 |    75.2 |                               
  app.js                   |   92.15 |    86.36 |     100 |   92.15 | 24-27,92-95                   
  server.js                |       0 |        0 |       0 |       0 | 1-23                          
 src/config                |   94.28 |    56.25 |     100 |   94.28 |                               
  config.js                |   89.74 |    28.57 |     100 |   89.74 | 19-22                         
  database.js              |   96.96 |    77.77 |     100 |   96.96 | 23-24                         
 src/controllers           |   81.96 |    66.53 |   95.65 |   81.96 |                               
  authController.js        |   82.48 |    66.66 |     100 |   82.48 | ...,75-76,84-88,93-97,124-125 
  cartController.js        |   78.73 |    57.89 |   83.33 |   78.73 | ...88,201-205,209-210,214-221 
  orderController.js       |   88.75 |    73.33 |     100 |   88.75 | ...20,357-361,382-390,397-398 
  productController.js     |   75.33 |    62.06 |     100 |   75.33 | ...25,334-338,356-357,367-368 
  webhookController.js     |   83.22 |    71.42 |     100 |   83.22 | ...-71,98-100,114-120,147-148 
 src/external              |   89.85 |    81.57 |   88.88 |   89.85 |                               
  SupplierCarrierClient.js |    90.8 |    77.41 |     100 |    90.8 | 122-123,132-137,139-146       
  retryPolicy.js           |   84.84 |      100 |      80 |   84.84 | 12-16                         
 src/middlewares           |   75.31 |    73.58 |     100 |   75.31 |                               
  auth.js                  |   83.72 |    84.61 |     100 |   83.72 | 32-36,41-42                   
  errorHandler.js          |   64.47 |       56 |     100 |   64.47 | 6-7,25-33,37-45,49-53,69-70   
  rbac.js                  |   73.68 |    83.33 |     100 |   73.68 | 4-8                           
  validate.js              |     100 |      100 |     100 |     100 |                               
 src/models                |     100 |      100 |     100 |     100 |                               
 src/routes                |     100 |      100 |     100 |     100 |                               
 src/state-machine         |   97.86 |    83.92 |     100 |   97.86 |                               
  OrderStateMachine.js     |   96.72 |       84 |     100 |   96.72 | 48-49,60-61,153-154           
  transitions.js           |     100 |    83.33 |     100 |     100 | 15                            
 src/utils                 |     100 |      100 |     100 |     100 |                               
  security.js              |     100 |      100 |     100 |     100 |                               
---------------------------|---------|----------|---------|---------|-------------------------------
```

- **Target Thresholds:** Statement coverage $\ge 70\%$, Branch coverage $\ge 60\%$.
- **Actual Results:** Statement coverage **87.73%** (+17.73%), Branch coverage **72.59%** (+12.59%), Function coverage **94.54%**.
- **Justified Exclusions:** `src/scripts/**` (`seed.js`, standalone database population CLI utility). `src/server.js` (CLI entry point listening on network port) is measured in `--all` and exercised via manual/load-test runtime checks rather than unit tests.

---

## 4. Gap Analysis & Untested Risk Assessment

While all core business invariants and package scenarios are automated, the following untested behaviors and operational risks remain:

1. **No Automated Browser UI Tests:** End-to-end verification (`tests/e2e/fullWorkflow.test.js`) exercises the full HTTP API and webhook lifecycle, not React DOM interactions in a real browser. *Risk:* CSS regressions, modal state glitches, or proxy misconfigurations are caught only during manual walkthroughs.
2. **Low-Coverage Backend Branches:**
   - `src/server.js` (`0%` unit coverage): startup/listen error handling is exercised manually and during load tests.
   - `src/config/config.js` (`28.57%` branch coverage): production fail-fast guards (`NODE_ENV=production`) are verified via direct CLI check rather than inside the `NODE_ENV=test` suite.
   - `src/middlewares/errorHandler.js` (`56.00%` branch coverage): several Sequelize validation/unique/FK error translation paths are untested directly.
   - `src/controllers/cartController.js` (`57.89%` branch coverage): `clearCart` and some `removeItem` edge cases have lighter automated coverage.
3. **Multi-Seller Order Authorization Edge Case:** A seller owning one item in a multi-seller order can transition the whole order (e.g., `SHIPPED`/`CANCELLED`). *Risk:* In real multi-vendor marketplaces, fulfillment should be split per seller sub-order.
4. **Storage Concurrency with File-Based SQLite:** Under heavy concurrent write transactions ($>50$ writers) or multi-process deployments, SQLite's file-level locking creates a contention ceiling. Within a single process, this is mitigated via `pool: { max: 1 }`, `PRAGMA busy_timeout = 5000`, and `runSerializedTransaction`. Production deployments should migrate to PostgreSQL.
5. **Clock Drift & Webhook Secret Rotation:** Multi-node deployments require NTP sync for JWT expiry/audit timestamps, and automated secret rotation (or HMAC-SHA256 signatures with timestamps) for zero-trust webhook security.

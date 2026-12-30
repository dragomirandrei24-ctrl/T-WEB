# System Architecture & Technical Specifications

## 1. Architectural Overview

The Marketplace Platform is built as a modular monorepo using pure **ECMAScript Modules (ESM)** in JavaScript. It adheres strictly to modern software engineering patterns: separation of concerns, explicit domain state machines, resilient downstream communications, and database referential integrity.

```text
┌────────────────────────────────────────────────────────┐
│                      Client Tier                       │
│     React 18 + Vite SPA (Client-side Routing & State)   │
└───────────────────────────┬────────────────────────────┘
                            │ HTTP / JSON (REST API)
                            ▼
┌────────────────────────────────────────────────────────┐
│                      Backend Tier                      │
│            Node.js (LTS) + Express.js API              │
│  ┌──────────────────┐               ┌───────────────┐  │
│  │  Auth & RBAC     │               │  STA State    │  │
│  │  Middleware      │               │  Machine      │  │
│  └────────┬─────────┘               └───────┬───────┘  │
│           │                                 │          │
│  ┌────────▼─────────────────────────────────▼───────┐  │
│  │           Sequelize ORM Data Boundary            │  │
│  └────────────────────────┬─────────────────────────┘  │
└───────────────────────────┼────────────────────────────┘
                            │ SQLite (Foreign Keys ON)
                            ▼
┌────────────────────────────────────────────────────────┐
│                     Database Tier                      │
│           Relational SQLite Database Storage           │
└────────────────────────────────────────────────────────┘
                            ▲
                            │ HTTP + Idempotency Keys
┌───────────────────────────┴────────────────────────────┐
│                    Integration Tier                    │
│      EXT Simulated Supplier & Delivery Carrier         │
│     (Fault Injection: 429, 500, Timeout, Duplicate)    │
└────────────────────────────────────────────────────────┘
```

---

## 2. Layer Responsibilities

### 2.1 Backend Application (`backend/src/`)
- **Config Layer (`config/`):** Manages environment variables, default timeouts, retry bounds, and SQLite connection pooling with strict foreign keys (`PRAGMA foreign_keys = ON;`).
- **Domain Models (`models/`):** Sequelize schema definitions with explicit associations (`hasMany`, `belongsTo`), indexes on query-heavy columns (`sellerId`, `categoryId`, `price`, `status`, `createdAt`), and atomic constraints.
- **State Machine (`state-machine/`):** Implements the `STA` package. Manages state definitions, permitted transition matrix, precondition validations, actor authorization, and atomic side-effects (stock reservation and restock).
- **External Client (`external/`):** Implements the `EXT` package. Provides HTTP communication with downstream services featuring `AbortController` timeouts, bounded exponential backoff with randomized jitter, and idempotency key transmission.
- **Middleware Layer (`middlewares/`):** JWT bearer token parsing, role verification (`authorizeRoles`), payload validation (`validateBody`), and standardized JSON error formatting.
- **Controllers & Routes (`controllers/`, `routes/`):** Decouples HTTP request/response serialization from domain logic.

### 2.2 Simulated External Service (`external-service/src/`)
- Independent HTTP server running on port `5001`.
- Simulates external partner fulfillment (`/supplier/fulfill`) and carrier tracking (`/carrier/dispatch`), caching responses by `x-idempotency-key`.
- Features configurable middleware inspecting incoming headers (`x-simulate-fault` for `429`, `500`, `timeout`, and `x-delay-ms`) to deterministically inject rate limits (HTTP 429), server crashes (HTTP 500), and timeouts (`3500`ms), plus `POST /simulate/trigger-webhook` (with `duplicate: true` in the JSON body) to fire single or duplicated authenticated webhooks.

### 2.3 Frontend SPA (`frontend/src/`)
- React 18 + Vite single-page application.
- Responsive layout supporting desktop, tablet, and mobile displays.
- State management via React Context (`AuthContext`, `CartContext`).
- Real-time catalog filtering, sorting, and pagination.
- Interactive order lifecycle visualizer (`StateTimeline.jsx`) displaying the current position in the STA state machine.

---

## 3. Database Schema & Relational Integrity

All foreign key constraints are enforced on SQLite via `PRAGMA foreign_keys = ON;`:

```text
users (id PK, email UK, passwordHash, fullName, role, createdAt, updatedAt)
  │
  ├──< products (id PK, sellerId FK, categoryId FK, title, price, stock, imageUrl, isActive)
  │      │
  │      ├──< cart_items (id PK, cartId FK, productId FK UK(cartId, productId), quantity)
  │      └──< order_items (id PK, orderId FK, productId FK, sellerId FK, quantity, unitPrice, subtotal)
  │
  ├──< carts (id PK, customerId FK UK, createdAt, updatedAt)
  │
  └──< orders (id PK, customerId FK, orderNumber UK, status, totalAmount, shippingAddress, version, externalFulfillmentId, trackingNumber)
         │
         ├──< order_items (described above)
         ├──< order_state_histories (id PK, orderId FK, fromState, toState, triggeredByActorRole, triggeredByUserId, reason, metadata, createdAt)
         └──< processed_webhooks (idempotencyKey PK, orderId FK, eventType, payload, processedAt)
```

---

## 4. API Contract & Standards

All REST API endpoints communicate over JSON using standard HTTP status codes:

- **200 OK:** Request completed successfully.
- **201 Created:** New resource successfully created.
- **400 Bad Request:** Validation failure or missing required fields (`code: 'VALIDATION_ERROR'`).
- **401 Unauthorized:** Missing or expired JWT token (`code: 'UNAUTHENTICATED'`).
- **403 Forbidden:** Authenticated user lacks permission for the requested resource or state transition (`code: 'FORBIDDEN'`).
- **404 Not Found:** Target entity does not exist (`code: 'NOT_FOUND'`).
- **409 Conflict:** State transition invariant violation (`code: 'ILLEGAL_STATE_TRANSITION'`) or insufficient product stock (`code: 'INSUFFICIENT_STOCK'`).
- **429 Too Many Requests:** Downstream simulated rate limit.
- **500 Internal Server Error:** Downstream failure or unexpected error.

### Error Response Schema
```json
{
  "error": "Human-readable error description",
  "code": "MACHINE_READABLE_ERROR_CODE",
  "details": {}
}
```

---

## 5. Security, CORS, Tokens & Error-Handling Policy
- **Password Protection:** Uses `bcryptjs` with salt round cost factor 10. Passwords are never logged or stored in plaintext. Emails are normalized to lowercase on registration and login, and public registration rejects privileged roles (`admin`).
- **Auth Rate Limiting:** In-memory fixed-window rate limiter on `/api/auth/*` (default `30` requests per `60s` per IP, configurable via `AUTH_RATE_LIMIT_MAX` and `AUTH_RATE_LIMIT_WINDOW_MS`) returns HTTP `429` (`TOO_MANY_REQUESTS`) with `Retry-After` to mitigate brute-force attacks.
- **HTTP Security Headers & Body Limits:** `x-powered-by` is disabled; responses set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Resource-Policy: same-site`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, and explicit `100kb` JSON/urlencoded body limits.
- **Session Tokens:** Stateless signed JSON Web Tokens (`jsonwebtoken`, default expiry `7d`) containing user ID, email, and role, transmitted by the SPA via the `Authorization: Bearer <token>` header (no cookies are issued by the API).
- **CORS Policy:** Configured via `cors({ origin: config.corsOrigin, credentials: true })` (defaulting to `http://localhost:5173` for the Vite dev server; Vite proxies `/api` requests in local dev).
- **Webhook Authentication:** Incoming callbacks to `/api/webhooks/*` require a matching `x-webhook-secret` header (`config.webhookSecret`) and reject missing or invalid secrets with HTTP `401`.
- **Environment Loading:** Both `backend` and `external-service` load their local `.env` first and fall back to the project-root `.env` without overriding existing environment variables.
- **Error-Handling Policy:** Centralized Express middleware (`middlewares/errorHandler.js`) maps domain `StateMachineError` instances (`403`/`409`), Sequelize validation/FK errors (`400`), duplicate constraints (`409`), and malformed JSON payloads (`400`) to consistent `{ error, code, details? }` JSON responses without exposing stack traces or internal server messages in production.
- **Object-Level Authorization:**
  - Customers can only query orders where `order.customerId === req.user.id`.
  - Sellers can only query or update products where `product.sellerId === req.user.id`.
  - Sellers can only view orders containing items from their inventory (`orderItem.sellerId === req.user.id`).

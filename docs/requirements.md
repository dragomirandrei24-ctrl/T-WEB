# Project Requirements & Functional Specifications

**Course:** Tehnologii Web / Web Technologies (2026–2027)  
**Team:** Dragomir Andrei-Silviu & Dragomir Bogdan — Group 1078  
**Mandatory Packages:** `EXT` + `STA`

## 1. Executive Summary
This document specifies the functional requirements, role permissions, workflows, acceptance criteria, and critical system invariants for the **Marketplace and Order Management Platform**. The application fulfills requirements for a university Web Technologies project, implementing the **`STA` (Workflow State Integrity)** and **`EXT` (Resilient External Integration)** architectural packages.

---

## 2. Actors & Role-Based Permissions

The system enforces server-side role and object-level authorization across three distinct user roles:

| Role | Access & Capabilities | Invariant Safeguards |
| :--- | :--- | :--- |
| **Customer** | • Browse catalog, filter by category/price/keyword, paginate results.<br>• Manage shopping cart (add, update quantity, remove, clear).<br>• Place orders with shipping address.<br>• View own orders and lifecycle audit trail.<br>• Cancel own order while in `RESERVED` state. | • Cannot view or modify other customers' carts or orders (HTTP 403 Forbidden).<br>• Cannot publish, update, or delete products.<br>• Cannot trigger privileged transitions (e.g., mark as `SHIPPED` or `DELIVERED`). |
| **Seller** | • List new products under their own merchant profile.<br>• Update pricing, stock levels, and active status for owned products.<br>• View orders containing products they sold.<br>• Dispatch orders from `CONFIRMED` $\rightarrow$ `SHIPPED`. | • Cannot edit or deactivate products owned by other sellers.<br>• Cannot view orders that do not contain items from their inventory.<br>• Cannot cancel orders after carrier pickup. |
| **Admin** | • Full system oversight.<br>• View all products, customers, sellers, and platform orders.<br>• Execute any valid state transition.<br>• Inspect system health and audit logs. | • Subject to explicit state machine transition legality (cannot transition through illegal states). |

---

## 3. Core Domain Entities & Relational Invariants

1. **Users:** Secure credentials using `bcryptjs` (salt rounds $\ge 10$). Never plaintext. Role assigned on registration (`customer` or `seller`; `admin` created via seed/migration).
2. **Products:**
   - Must belong to a valid Category and Seller.
   - Non-negative stock constraint: `stock >= 0` enforced at database boundary (`CHECK (stock >= 0)`).
   - Price must be greater than 0.
   - Soft-deactivation (`isActive = false`) to preserve referential integrity with historical orders.
3. **Cart & CartItems:**
   - One cart per customer.
   - Enforces unique constraint on `(cartId, productId)`.
   - Quantity cannot exceed available product stock.
4. **Orders & OrderItems:**
   - Unique order identifier (`orderNumber`).
   - Snapshotting: `OrderItem` stores immutable `unitPrice` and `subtotal` at time of purchase, isolating past accounting from future seller price changes.
   - Optimistic concurrency control: integer `version` field incremented on each transition.
5. **Order State History:**
   - Immutable audit trail recording every state change: `(orderId, fromState, toState, triggeredByActorRole, triggeredByUserId, reason, timestamp)`.

---

## 4. Workflows & Acceptance Criteria

### Workflow 1: Customer Purchase & Atomic Reservation (`STA`)
1. Customer adds items to cart. Cart validates requested quantity $\le$ available stock.
2. Customer initiates checkout with a shipping address.
3. System creates Order in `CREATED` state.
4. System executes atomic transaction:
   - Verifies each item stock $\ge$ quantity.
   - Decrements stock in database.
   - Transitions order status to `RESERVED`.
   - Clears customer shopping cart.
5. **Acceptance Criteria:**
   - If any product has insufficient stock, transaction is rolled back, order is marked `FAILED` or rejected with HTTP 409, and inventory remains untouched.
   - If checkout succeeds, inventory is decremented and cart is empty.

### Workflow 2: External Supplier Fulfillment & Resilient Callback (`EXT`)
1. Backend calls external simulated supplier service (`/supplier/fulfill`) with `x-idempotency-key`.
2. Resilient client handles downstream faults:
   - On HTTP 429: Retries with exponential backoff and randomized jitter.
   - On HTTP 500: Retries up to 3 bounded attempts.
   - On timeout ($>2000$ms): Aborts request via `AbortController` and retries.
3. When supplier confirms or sends webhook (`SUPPLIER_CONFIRMED`), backend transitions order to `CONFIRMED`.
4. **Acceptance Criteria:**
   - Repeated external webhook callbacks with the same `x-idempotency-key` are detected by the deduplication engine and return HTTP 200 without duplicate execution.

### Workflow 3: Seller Dispatch & Carrier Delivery
1. Seller views confirmed orders and triggers dispatch (`CONFIRMED` $\rightarrow$ `SHIPPED`).
2. Resilient client requests dispatch from simulated carrier (`/carrier/dispatch`), acquiring a tracking code.
3. Delivery carrier drops package at destination and fires webhook (`CARRIER_DELIVERED`).
4. Order transitions to terminal `DELIVERED` status.
5. **Acceptance Criteria:**
   - An order in `DELIVERED` status can never be cancelled, refunded, or transitioned to any other state.

### Workflow 4: Order Cancellation & Inventory Restock
1. Customer (or seller) cancels order while in `RESERVED` or `CONFIRMED` state.
2. System transitions order to `CANCELLED`.
3. In the same atomic transaction, all order item quantities are added back to the respective products' inventory stock (`stock += quantity`).
4. **Acceptance Criteria:**
   - Restocked units are immediately available in the public catalog for other buyers.

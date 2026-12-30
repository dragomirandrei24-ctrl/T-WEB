# ADR 001: Explicit State Machine (`STA`) vs. Scattered Conditionals

## Status
Accepted

## Context
In e-commerce marketplace and order fulfillment systems, orders transition through multiple asynchronous operational phases (`CREATED`, `RESERVED`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `FAILED`). 

Typical legacy implementations manage order statuses using ad-hoc procedural conditionals (`if (status === 'x') ...`) scattered across multiple controllers, routes, and background jobs. This approach presents severe architectural risks:
1. **Invalid State Leaks:** Endpoints or webhooks may mutate an order directly to `DELIVERED` or `SHIPPED` without verifying preceding inventory reservations or external confirmations.
2. **Double Side-Effects:** Retried requests or duplicate callbacks can trigger multiple stock deductions or duplicate supplier orders.
3. **Audit Inconsistency:** State transitions are not systematically logged with triggering actors and causal reasons.

## Decision
We decided to encapsulate the entire Order lifecycle inside an **Explicit State Machine** (`backend/src/state-machine/OrderStateMachine.js`), backed by an explicit Transition Matrix (`transitions.js`) and database-level invariants.

### Key Architectural Characteristics:
1. **Strict Transition Matrix:** Only explicit tuples of `(fromState, toState)` are valid. Any undefined jump triggers an `IllegalStateTransitionError` (HTTP 409 Conflict) and halts execution before any database mutation.
2. **Role Authorization Guard:** Each transition specifies `allowedRoles` (e.g. `customer`, `seller`, `carrier`, `webhook`, `admin`). Unauthorized attempts throw `ForbiddenTransitionError` (HTTP 403 Forbidden).
3. **Atomic Side-Effects within ACID Transactions:**
   - Preconditions (stock checks) and inventory mutations (decrementing stock on `CREATED` $\rightarrow$ `RESERVED`, or restocking on cancellation/failure) execute within a shared Sequelize database transaction.
4. **Idempotency Guarantee:** If an order is already in the requested target state, `OrderStateMachine.transition` returns immediately with `{ idempotent: true }` without re-running stock deductions or side-effects.
5. **Auditing:** Every transition writes an immutable record to `OrderStateHistory` containing `(fromState, toState, actorRole, userId, reason, timestamp)`.

## Alternatives Considered
- **Scattered `if/else` Checks in Controllers:**
  - *Pros:* Faster initial prototyping.
  - *Cons:* Extremely error-prone, violates DRY, difficult to test exhaustively, impossible to formally prove workflow invariants.
- **Third-Party State Machine Library (e.g., XState, Javascript-State-Machine):**
  - *Pros:* Pre-built visualization and event models.
  - *Cons:* Heavy external dependency, introduces abstraction impedance with Sequelize database transactions and row-locking primitives.

## Verification & Testing
The state machine was verified via automated unit and integration tests:
- `tests/unit/stateMachine.test.js`: Verified happy path lifecycle, stock deduction, restock on cancellation, idempotency on repeated calls, illegal jumps (409), and forbidden roles (403).
- `tests/integration/orderWorkflow.test.js`: Verified end-to-end checkout with atomic stock deductions and object authorization.
- `tests/e2e/fullWorkflow.test.js`: Verified state continuity across multi-actor workflows.

## Limitations
- State definitions are statically configured in application code; dynamically altering transitions at runtime without code deployment is not supported.
- In distributed multi-replica architectures, optimistic locking (`order.version`) or distributed locking (e.g., Redis Redlock) is required to prevent concurrent race conditions across server nodes.

# Package Verification: `STA` — Workflow State Integrity

## 1. Package Requirement Overview
The `STA` package mandates an **explicit state machine** for the Order lifecycle with **at least 4 states** (this system implements 7: `CREATED`, `RESERVED`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `FAILED`), explicit permitted transitions, preconditions (stock availability), authorized actors, database-level invariant enforcement, and idempotency guarantees.

---

## 2. Invariant Verification Matrix

| Invariant Rule | Implementation Mechanism | Automated Test Reference | Verification Status |
| :--- | :--- | :--- | :--- |
| **No Illegal State Jumps** | Transition matrix lookup in `OrderStateMachine.findTransition()`; throws `IllegalStateTransitionError` (409) if undefined. | `tests/unit/stateMachine.test.js`<br>*(test: Illegal transition)* | **VERIFIED PASS** |
| **Role Authorization Guard** | Compares `actor.role` against `transitionDef.allowedRoles`; throws `ForbiddenTransitionError` (403) on violation. | `tests/unit/stateMachine.test.js`<br>*(test: Forbidden transition)* | **VERIFIED PASS** |
| **Atomic Stock Reservation** | `_reserveStock()` verifies `product.stock >= quantity` inside ACID transaction and decrements stock. | `tests/unit/stateMachine.test.js`<br>*(test: Valid happy path & Precondition)* | **VERIFIED PASS** |
| **Atomic Restock on Cancel/Fail** | `_releaseStock()` executes on transitions to `CANCELLED` or `FAILED`, adding quantities back to inventory. | `tests/unit/stateMachine.test.js`<br>*(test: Inventory restock)* | **VERIFIED PASS** |
| **Transition Idempotency** | If `currentState === targetState`, returns `{ idempotent: true }` immediately without duplicate side-effects. | `tests/unit/stateMachine.test.js`<br>*(test: Idempotency)* | **VERIFIED PASS** |
| **Complete Audit Trail** | Appends every transition to `OrderStateHistory` with from/to states, actor role, user ID, reason, and timestamp. | `tests/e2e/fullWorkflow.test.js`<br>*(Step 10 audit verification)* | **VERIFIED PASS** |

---

## 3. UI State Visualizer Verification
The frontend features an interactive, real-time lifecycle tracker component (`frontend/src/components/StateTimeline.jsx`) embedded in the Order Details modal. It visually indicates current state, completed stages, and termination flags (Cancelled/Failed) along with exact historical audit timestamps.

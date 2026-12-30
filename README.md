# Marketplace and Order Management Platform
> **Tehnologii Web (2026–2027)** • **Echipă:** Dragomir Andrei-Silviu & Dragomir Bogdan (**Grupa 1078**) • **Pachete:** **`EXT`** + **`STA`**

---

## 1. Project Overview

A full-stack, production-grade e-commerce marketplace and order fulfillment platform where sellers list products and customers place orders via a simulated external supplier and delivery service.

- **Frontend:** React 18 + Vite SPA (Vanilla JavaScript, ES Modules, Responsive UI).
- **Backend:** Node.js (LTS) + Express REST API (Pure ES Modules, zero TypeScript).
- **Database:** Sequelize ORM with SQLite enforcing relational integrity (`PRAGMA foreign_keys = ON;`), parameterized queries, and ACID transactions.
- **Architectural Packages:**
  - **`STA` (Workflow State Integrity):** Explicit state machine enforcing a 7-state order lifecycle (`CREATED`, `RESERVED`, `CONFIRMED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `FAILED`) with atomic stock reservations/restocking, actor role guards, and transition idempotency.
  - **`EXT` (Resilient External Integration):** Local fault-injection microservice (HTTP 429 rate limit, 500 server crash, request timeouts, duplicate webhooks) paired with a resilient client (timeouts via `AbortController`, bounded retries with exponential backoff & jitter, and database deduplication).

---

## 2. Directory Structure

```text
T-WEB/
├── .gitignore                # Excludes node_modules, .env, *.sqlite, coverage, dist
├── .env.example              # Secret-free environment variable template (dev placeholders)
├── scripts/                  # Single-terminal launchers (start-all/stop-all, .bat wrappers)
├── backend/                  # Node.js + Express REST API (Port 5000)
│   ├── data/                 # Seeded SQLite database (marketplace.sqlite)
│   ├── src/
│   │   ├── config/           # Environment loading & SQLite transaction serializer
│   │   ├── models/           # Sequelize models, associations & SQL CHECK constraints
│   │   ├── state-machine/    # STA: Explicit Order State Machine & transitions
│   │   ├── external/         # EXT: Resilient client with timeout, retry & backoff
│   │   ├── middlewares/      # JWT Auth, RBAC, Validation, Error Handling
│   │   ├── controllers/      # HTTP route controllers
│   │   ├── routes/           # Express API endpoints
│   │   ├── scripts/seed.js   # 520 products, 110 orders synthetic seed script
│   │   └── utils/            # Password hashing & JWT helpers
│   └── tests/                # 64 automated tests (unit, integration, ext, security, e2e)
├── external-service/         # Simulated downstream supplier & carrier (Port 5001)
│   └── src/                  # Fault injection (429, 500, timeout, duplicate webhooks)
├── frontend/                 # React 18 + Vite SPA (Port 5173)
│   └── src/
│       ├── api/              # HTTP fetch client with Bearer JWT
│       ├── context/          # AuthContext & CartContext
│       ├── pages/            # Route pages (Catalog, Cart, Orders, SellerDashboard)
│       └── components/       # Navbar, StateBadge, StateTimeline & modals/
│           └── modals/       # AuthModal & OrderDetailModal
├── load-testing/             # 3-level load benchmark scripts (Node.js & k6)
└── docs/                     # Documentation suite (see docs/README.md index)
    ├── adr/                  # ADR 001 (STA FSM) & ADR 002 (EXT Resilience)
    └── packages/             # STA and EXT verification reports
```

### Where to Find Everything

| Topic | Location |
| :--- | :--- |
| **Start / Stop all services** | `npm start` / `npm stop` (`scripts/start-all.js`, `scripts/stop-all.js`, `scripts/*.bat`) |
| **`STA` State Machine** | `backend/src/state-machine/` + `docs/adr/001-sta-explicit-state-machine.md` |
| **`EXT` Resilient Integration** | `backend/src/external/`, `backend/src/controllers/webhookController.js`, `external-service/` |
| **Security & Concurrency Tests** | `backend/tests/security/securityRegression.test.js` + `docs/security-report.md` |
| **Route Pages vs. Modals** | `frontend/src/pages/` (routes) and `frontend/src/components/modals/` (modals) |
| **Load Testing & Capacity** | `load-testing/` + `docs/capacity.md` |
| **Full Documentation Index** | `docs/README.md` |

---

## 3. Quick Start & Setup Instructions

### Prerequisites
- **Node.js:** v18+ LTS (tested on Node.js v26 LTS)
- **npm:** v9+

### 3.1 Install Dependencies
From the project root:
```bash
npm run install:all
```
*(Or manually run `npm install` inside `backend/`, `external-service/`, and `frontend/`.)*

### 3.2 Seed the Database (520 Products, 110 Orders)
```bash
cd backend
npm run seed
cd ..
```
*Creates 1 Admin, 5 Sellers, 20 Customers, 6 Categories, 520 Products, and 110 Orders with complete state histories.*

---

## 4. Running the Platform

### Option A: Single-Terminal Launcher (Recommended)
From the project root (`T-WEB/`), run **one** command to start all three services together (`external-service`, `backend`, and `frontend`):
```bash
npm start
```
*(On Windows, you can also double-click `scripts/start.bat`. Press `Ctrl+C` in the terminal — or run `npm stop` / double-click `scripts/stop.bat` — to stop all services together.)*

### Option B: Separate Terminals
To run each service manually in its own terminal window:

### Terminal 1: External Simulated Supplier/Carrier Service (Port 5001)
```bash
cd external-service
npm start
```
*Outputs: `[EXT] Simulated Supplier & Delivery Service running on port 5001`*

### Terminal 2: Backend REST API (Port 5000)
```bash
cd backend
npm start
```
*(Optional: copy `.env.example` from the root to `backend/.env` to customize environment variables; defaults are configured for local development.)*
*Outputs: `[HTTP] Marketplace Backend Server running on port 5000`*

### Terminal 3: Frontend Vite SPA (Port 5173)
```bash
cd frontend
npm run dev
```
*Open your browser at **http://localhost:5173***

---

## 5. Demo Accounts (1-Click Login Available in UI)

The frontend features a quick 1-click login button for pre-seeded accounts:

| Role | Email | Password | Permissions |
| :--- | :--- | :--- | :--- |
| **Customer** | `customer1@marketplace.local` | `Password123!` | Browse catalog, manage cart, place orders, cancel reserved orders |
| **Seller** | `seller1@marketplace.local` | `Password123!` | List products, update price/stock, dispatch orders to carrier |
| **Admin** | `admin@marketplace.local` | `Password123!` | View all platform orders, inspect any order, force state transitions |

*(Any user can also register a new Customer or Seller account dynamically from the UI).*

---

## 6. Running Automated Tests & Code Coverage

### Run All 64 Automated Tests
```bash
cd backend
npm test
```
*Executes all Unit, Integration, EXT Fault Injection, STA State Machine, Security Regression, and E2E Workflow tests sequentially against `backend/data/test.sqlite` (leaving the seeded `marketplace.sqlite` database untouched).*

### Run Code Coverage Report
```bash
cd backend
npm run test:coverage
```
*Target Thresholds:* $\ge 70\%$ statements, $\ge 60\%$ branches.
*Achieved Results:*
- **Statements: 87.73%**
- **Branches: 72.59%**
- **Functions: 94.54%**
- **Lines: 87.73%**
- HTML report generated at `backend/coverage/index.html`.

---

## 7. Running Load Tests (3 Load Levels)

With the backend server running (`cd backend && npm start`):
```bash
# Run the self-contained 3-level benchmark suite
node load-testing/load-test.js
```
*Benchmarks (measured on Windows 11 x64, Node.js v26.13.1, Intel i5-12500H, 15.63 GB RAM):*
- **Level 1 (Baseline):** 10 VUs $\rightarrow$ ~424 req/s, p50: 22.07ms, p95: 32.69ms, 0% errors.
- **Level 2 (Stress):** 40 VUs $\rightarrow$ ~460 req/s, p50: 84.63ms, p95: 109.81ms, 0% errors.
- **Level 3 (Spike):** 100 VUs $\rightarrow$ ~459 req/s, p50: 218.39ms, p95: 261.60ms, 0% errors.

*(If you have `k6` installed, you can also run: `k6 run load-testing/k6-script.js`).*

---

## 8. Building & Running in Production Mode

```bash
# 1. Build frontend production bundle (outputs to frontend/dist/)
npm run build:frontend

# 2. Preview built frontend on http://localhost:4173 (proxies /api -> localhost:5000)
npm --prefix frontend run preview
```
For the backend in production mode (`NODE_ENV=production`), `backend/src/config/config.js` requires explicit `JWT_SECRET` and `WEBHOOK_SECRET` environment variables (fail-fast if omitted) and matching `CORS_ORIGIN` (e.g. `http://localhost:4173`). Start `external-service` and `backend` with those variables configured in `.env` (copied from `.env.example` with strong random secrets).

---

## 9. Demonstration Walkthrough

1. **Start platform:** Run `npm start` from the repo root (auto-seeds `520` products and `110` orders if `marketplace.sqlite` is absent) and open `http://localhost:5173`.
2. **Customer flow (`STA` reservation):** Click **Sign In / Register** → **Customer 1**, filter/sort/paginate the catalog, add items to the cart, and place an order. Verify stock decrements and the `StateTimeline` shows `CREATED → RESERVED → CONFIRMED`.
3. **Seller flow (RBAC & dispatch):** Switch to **Seller 1**, open **Seller Dashboard** (manage own products), then **Orders** → inspect an order and dispatch (`CONFIRMED → SHIPPED`). Verify a customer cannot trigger `SHIPPED` (HTTP `403`).
4. **Admin & terminal state guard:** Switch to **Admin**, view all platform orders, mark a `SHIPPED` order `DELIVERED`, and confirm no further transitions are allowed (HTTP `409`).
5. **Automated package verification (`EXT` + `STA` + security):** Run `npm test` and `npm run test:coverage` to reproduce all 64 checks (including `429`/`500`/timeout bounded retries, duplicate webhook `{ duplicate: true }`, SQLite `CHECK (stock >= 0)`, and 10 concurrent checkouts for 3 units).

---

## 10. University Documentation Guide

All mandatory deliverables are indexed in [`docs/README.md`](docs/README.md):
- [Documentation Index (`docs/README.md`)](docs/README.md)
- [Requirements & Specifications](docs/requirements.md)
- [System Architecture & DB Schema](docs/architecture.md)
- [ADR 001: Explicit State Machine (STA)](docs/adr/001-sta-explicit-state-machine.md)
- [ADR 002: Resilient External Integration (EXT)](docs/adr/002-ext-resilient-integration-strategy.md)
- [Testing Strategy & Coverage Report](docs/testing.md)
- [Security Verification Report](docs/security-report.md)
- [Capacity & Performance Analysis](docs/capacity.md)
- [STA Package Verification Evidence](docs/packages/STA-verification.md)
- [EXT Package Verification Evidence](docs/packages/EXT-verification.md)
- [AI Usage & Individual Accountability](docs/ai-usage.md)

---

## 11. Git & Team Contributions
- **Team:** Dragomir Andrei-Silviu & Dragomir Bogdan — **Group 1078**
- **Repository:** Local Git repository initialized with `.gitignore` (excluding `node_modules/`, `.env`, `*.sqlite`, `coverage/`, and `dist/`). Push to a shared remote (e.g., GitHub/GitLab) and continue with incremental per-member commits.

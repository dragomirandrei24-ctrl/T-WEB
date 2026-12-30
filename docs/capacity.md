# Workload Model, Capacity Estimation & Performance Analysis

## 1. Workload Model

The marketplace traffic model is characterized by read-heavy browsing interspersed with bursty write operations during checkout promotions:
- **Catalog Browsing (Read):** ~85% of traffic (paginated product catalog, category filters, text search).
- **Cart & State Inspection (Read):** ~10% of traffic (viewing carts, checking order lifecycle).
- **Checkout & Order Transitions (Write):** ~5% of traffic (atomic stock reservations, status transitions, webhook callbacks).

---

## 2. Test Environment & Observable Resources

- **OS:** Windows 11 x64 (`win32 10.0.26300`)
- **Runtime:** Node.js `v26.13.1`
- **CPU / Memory:** 12th Gen Intel(R) Core(TM) i5-12500H (16 logical cores), 15.63 GB total RAM (5.76 GB free during test)
- **Database:** SQLite (`marketplace.sqlite`, 520 seeded products, 110 seeded orders) configured with `pool: { max: 1 }` and `transactionType: 'IMMEDIATE'`
- **Observed Backend Process Footprint:** ~141.99 MB working-set RAM, 20.61s cumulative CPU across the 3-level suite (load-generator RSS ~71.1 MB)

---

## 3. Three-Level Load Test Benchmarks

Testing was performed using `load-testing/load-test.js` against the Node.js/Express backend querying the 520-product SQLite database:

| Load Level | Virtual Users (VUs) | Duration | Target Endpoint | Total Requests | Throughput | p50 Latency | p95 Latency | p99 Latency | Error Rate |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Level 1: Baseline** | 10 VUs | 5s | `/api/products?page=1&limit=12` | 2,120 | 424.00 req/s | 22.07 ms | 32.69 ms | 40.75 ms | 0.00% |
| **Level 2: Sustained Stress** | 40 VUs | 8s | `/api/products?page=1&limit=12` | 3,680 | 460.00 req/s | 84.63 ms | 109.81 ms | 124.58 ms | 0.00% |
| **Level 3: Peak Spike Load** | 100 VUs | 5s | `/api/products?page=1&limit=12` | 2,297 | 459.40 req/s | 218.39 ms | 261.60 ms | 288.80 ms | 0.00% |

*(Note: `load-testing/load-test.js` benchmarks catalog read endpoints; authenticated cart/checkout write throughput under the 85/10/5 workload mix is additionally bounded by `bcrypt` login cost and SQLite `IMMEDIATE` write serialization.)*

### Comparative Verification Run (Secondary Hardware — Dragomir Bogdan)

To avoid comparing raw RPS across different machines without hardware context, a second verification run of `node load-testing/load-test.js` was recorded separately:
- **OS:** Windows 10 x64 (`win32 10.0.19045`)
- **Runtime:** Node.js `v26.15.1`
- **CPU / Memory:** Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz (6 cores), 15.94 GB total RAM (5.95 GB free during test, load-generator RSS 65.5 MB)

| Load Level | Virtual Users (VUs) | Duration | Target Endpoint | Total Requests | Throughput | p50 Latency | p95 Latency | p99 Latency | Error Rate |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Level 1: Baseline** | 10 VUs | 5s | `/api/products?page=1&limit=12` | 2,790 | 558.00 req/s | 17.36 ms | 23.09 ms | 27.90 ms | 0.00% |
| **Level 2: Sustained Stress** | 40 VUs | 8s | `/api/products?page=1&limit=12` | 5,118 | 639.75 req/s | 62.23 ms | 79.87 ms | 84.61 ms | 0.00% |
| **Level 3: Peak Spike Load** | 100 VUs | 5s | `/api/products?page=1&limit=12` | 3,397 | 679.40 req/s | 149.19 ms | 159.09 ms | 196.42 ms | 0.00% |

On this hardware as well, error rate stays at `0.00%` across all 3 levels, `p95 <= 100ms` holds through 40 VUs (`79.87 ms`), and latency climbs above the 100 ms read SLO at 100 VUs (`159.09 ms`) due to single-connection SQLite serialization.

---

## 4. Sustainable Capacity Estimate

Based on measured latency curves and saturation thresholds:
- **Sustainable Read Capacity:** ~420–450 requests/second (around 35–40 concurrent VUs) while staying near/under the `p95 <= 100ms` SLO with `0.00%` errors on a single Node.js process with SQLite (`pool: { max: 1 }`). Throughput saturates at ~460 req/s because concurrent reads serialize through the single Sequelize SQLite connection.
- **Sustainable Write Capacity (Order Checkout):** Constrained below read capacity by SQLite file-level write locking during atomic ACID stock updates.
- **Target SLO (Service Level Objective):**
  - Read queries: p95 $\le 100$ms.
  - State machine transitions & Checkout: p95 $\le 250$ms.
  - Error rate: $\le 0.1\%$.

---

## 5. Bottleneck Diagnosis & Architectural Mitigation

### Primary Bottleneck: Single-Connection SQLite Serialization & Write Lock
- **Symptom:** Throughput plateaus at ~460 req/s between 40 and 100 VUs while p95 latency rises from 109.81ms to 261.60ms.
- **Diagnosis:** `database.js` uses `pool: { max: 1 }` to prevent `SQLITE_BUSY` errors under concurrent SQLite writes, which forces all queries (including catalog reads) through one serialized connection and adds Sequelize ORM object-hydration overhead (`include` joins on `Category` and `User`).
- **Mitigation for Scale:**
  1. Migrate from SQLite to **PostgreSQL** or **MySQL**, enabling connection pooling (`pool: { max: 20+ }`) and row-level locking (`SELECT ... FOR UPDATE`) rather than file-level locking.
  2. Implement an **In-Memory Cache (Redis)** for category lists and top catalog pages with TTL of 60 seconds to offload 80% of read traffic from the relational store.

### Secondary Bottleneck: Synchronous Password Hashing (`bcrypt`)
- **Symptom:** Spikes in simultaneous login/registration requests consume high CPU in worker threads.
- **Diagnosis:** Password hashing is intentionally computationally expensive (cost factor 10).
- **Mitigation:**
  1. Offload authentication workers using Node.js clustering (`cluster` module) or horizontal pod autoscaling.
  2. Rate limit authentication endpoints (`express-rate-limit`) to prevent brute force attacks and CPU starvation.

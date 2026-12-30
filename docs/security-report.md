# Raport de Verificare a Securității — Marketplace & Order Management

> **Mediu de testare:** Exclusiv local, izolat, in-process (`node:test` + `supertest` pe `createApp()` cu `backend/data/test.sqlite`, fără a atinge `marketplace.sqlite` și fără ținte externe).  
> **Data verificării:** 21 decembrie 2026  
> **Suită executabilă:** `backend/tests/security/securityRegression.test.js`  
> **Scop:** Evaluare defensivă QA conform `00-general-specifications.md` §4 și §6.

---

## 1. Rezumat Executiv

| Categorie | Verificate | Rezultat |
| :--- | ---: | :--- |
| Controale API, Auth, RBAC, Validare, Webhook, Headere, Scarcity & Concurență (13 teste automate) | 13 | **13 / 13 PASS** |
| Scanare statică DOM XSS în `frontend/src/` | 15 fișiere | **PASS** (0 sink-uri periculoase; `localStorage` folosit pentru JWT) |
| Audit dependențe (`npm audit`) | 3 pachete | **external-service: 0**, **frontend: 4**, **backend: 16** (majoritar tranzitive/build) |

---

## 2. Rezultatele detaliate pe scenarii simulate

| # | Scenariu verificat | Metodă / Input testat | Răspuns observat | Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Escaladare privilegii la înregistrare** | `POST /api/auth/register` cu `role: "admin"` | HTTP `403` (`FORBIDDEN_ROLE`) | **PASS** |
| 2 | **BOLA / IDOR pe comenzi (Client → Client)** | Customer 2 încearcă `GET` și `POST /transitions` pe comanda Customer 1 | HTTP `403` (`FORBIDDEN`) la ambele | **PASS** |
| 3 | **BOLA / IDOR între vânzători** | Seller 2 încearcă `PUT`/`DELETE` pe produsul Seller 1 și `GET` pe comanda Seller 1 | HTTP `403` la toate 3 | **PASS** |
| 4 | **Autorizare defectuoasă pe funcții** | Customer → creare produs / `SHIPPED`; Seller → `DELIVERED` / `/api/cart` | HTTP `403` la toate 4 | **PASS** |
| 5 | **Integritate JWT** | Token lipsă, token nesemnat (`alg: none`), secret greșit, token expirat pe `GET /api/auth/me` | HTTP `401` la toate 4 | **PASS** |
| 6 | **Autentificare webhook & Replay** | Secret lipsă (`401`), secret greșit (`401`), cheie idempotență lipsă (`400`), callback legitim urmat de duplicat cu aceeași `x-idempotency-key` | Primul `200` (`duplicate: false`), al doilea `200` (`duplicate: true`), fără intrări noi în `OrderStateHistory` | **PASS** |
| 7 | **Bypass mașină de stări (`STA`)** | `DELIVERED → CANCELLED` (Admin), `CONFIRMED → CREATED` (Seller), `RESERVED → DELIVERED` (Admin) | HTTP `409` (`ILLEGAL_STATE_TRANSITION`) la toate 3 | **PASS** |
| 8 | **Validare input & SQL parametrizat** | `' OR '1'='1` în `search`, `imageUrl: "javascript:alert(1)"`, cantitate `-5` și `"abc"`, JSON malformat, JSON > `100kb` | `search` → `0` produse; URL/cantități/JSON → `400`; payload >100kb → `413` | **PASS** |
| 9 | **Rate limiting pe autentificare** | 6 încercări consecutive eșuate pe `POST /api/auth/login` (limită configurată 5/min) | Primele 5 → `401`, a 6-a → `429` (`TOO_MANY_REQUESTS` + `Retry-After`) | **PASS** |
| 10 | **Headere securitate HTTP & CORS** | `GET /api/health` cu `Origin: https://untrusted.example` | `nosniff`, `DENY`, `Referrer-Policy`, `CORP: same-site`, `CSP: default-src 'none'; frame-ancestors 'none'`, fără `X-Powered-By`, originea neîncrezută nu este reflectată | **PASS** |
| 11 | **Limită stoc & constrângere DB** | 4 cumpărători încearcă secvențial 1 bucată dintr-un produs cu stoc `3` + `UPDATE products SET stock = -1` direct în SQL | 3 × `201`, 1 × `409`, stoc final `0`, SQL direct respins de `CHECK (stock >= 0)` | **PASS** |
| 11b | **Concurență simultană (10 checkout-uri paralele)** | 10 `POST /api/orders` trimise simultan (`Promise.all`) pe stoc `3` | **REMEDIAT:** `runSerializedTransaction` (mutex asincron) + tranzacții managed în `try/catch` + `PRAGMA busy_timeout = 5000` → **3 × `201`**, **7 × `409`**, **0 × `500`**, stoc final **`0`**, fără timeout-uri sau `SQLITE_BUSY` | **PASS (remediat)** |
| 12 | **Expunere date sensibile** | Verificat `passwordHash` absent din `/api/auth/me`, `/api/products`, `/api/orders/:id` | `undefined` peste tot | **PASS** |

---

## 3. Vulnerabilități și riscuri descoperite

### CRITIC / HIGH

#### F1. DoS & Unhandled Rejection la checkout / webhook-uri concurente pe SQLite (`REMEDIAT`)
* **Unde:** [`backend/src/config/database.js`](../backend/src/config/database.js), [`backend/src/controllers/orderController.js`](../backend/src/controllers/orderController.js), [`backend/src/controllers/webhookController.js`](../backend/src/controllers/webhookController.js), [`backend/src/state-machine/OrderStateMachine.js`](../backend/src/state-machine/OrderStateMachine.js).
* **Problemă inițială:** La 10 checkout-uri simultane pe `pool: { max: 1 }` și tranzacții unmanaged în afara `try/catch`, Sequelize arunca `SQLITE_BUSY` / `cannot rollback - no transaction is active` și bloca conexiunea.
* **Remediere aplicată:** Adăugat `PRAGMA busy_timeout = 5000;` și coada asincronă `runSerializedTransaction(callback)` (cu tranzacții managed `sequelize.transaction(async (t) => ...)` în interiorul `try/catch`). Re-testat live în testul `11b`: `3 × 201`, `7 × 409`, `0 × 500`, stoc final `0`. Pentru scalare multi-proces în producție se recomandă în continuare migrarea la PostgreSQL.

#### F2. Dependențe cu vulnerabilități cunoscute (`npm audit`)
* **`external-service/`:** **0 vulnerabilități**.
* **`frontend/`:** **4 vulnerabilități** (2 moderate, 1 high, 1 critical):
  * `react-router` / `react-router-dom` (`6.28.0`) — **high** (advisories open redirect / ReDoS în `matchPath`/`matchRoutes`; majoritatea relevante pentru SSR/redirect sau inputuri de rute, dar recomandat update planificat la 7.x).
  * `esbuild` / `vite` (`5.4.11`) — **moderate** (`GHSA-67mh-4wv8-2f99`, serverul de dezvoltare `vite dev` expus pe rețea; local pe `localhost` riscul e redus, dar recomandat upgrade controlat).
* **`backend/`:** **16 vulnerabilități raportate** (2 low, 9 moderate, 3 high, 2 critical):
  * Majoritatea sunt **tranzitive** prin toolchain-ul nativ al `sqlite3` (`node-gyp` → `tar` critical, `make-fetch-happen`, `glob`, `@tootallnate/once`, `cacache`, `cross-spawn` critical — mai ales la `npm install`/build pe Windows, nu în logica HTTP a aplicației).
  * Directe semnalate: `sqlite3` (high, via `node-gyp`/`tar`), `sequelize` (moderate), `c8` (moderate, doar `devDependency`).
  * **Remediere recomandată:** Rulează `npm audit fix` (fără `--force` mai întâi) pentru pachetele compatibile și planifică testarea după upgrade major pentru `sqlite3@6` / `vite` / `react-router-dom@7`.

### MEDIUM

#### F3. Token JWT stocat în `localStorage`
* **Unde:** `frontend/src/api/client.js` (linia 4) și `frontend/src/context/AuthContext.jsx` (liniile 8, 39, 47, 54).
* **Risc:** În cazul unui XSS viitor, `localStorage` este accesibil din JavaScript.
* **Mitigare actuală:** Scanarea statică a confirmat **0** utilizări ale `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval(` sau `new Function` în `frontend/src/`, iar React escapează implicit textul randat.
* **Remediere recomandată (producție):** Cookie `HttpOnly` + `Secure` + `SameSite=Lax` + protecție CSRF.

#### F4. Secrete fallback în producție & politică simplă de parole (`PARȚIAL REMEDIAT`)
* **Unde:** `backend/src/config/config.js` (`JWT_SECRET`, `WEBHOOK_SECRET`), `backend/src/controllers/authController.js` (`password.length >= 6`).
* **Remediere aplicată:** `backend/src/config/config.js` oprește pornirea (fail-fast) dacă `NODE_ENV === 'production'` și lipsesc `JWT_SECRET` sau `WEBHOOK_SECRET`. Secretele fallback rămân disponibile doar pentru rularea locală în `development`/`test`.
* **Risc rezidual:** Minimul de 6 caractere pentru parolă poate fi ridicat la 8+ caractere într-o versiune viitoare.

#### F5. Comenzi multi-vânzător & rate limiting in-memory
* **Observație:** Un vânzător care deține un singur produs dintr-o comandă cu mai mulți vânzători poate tranziționa întreaga comandă (ex. `CANCELLED`, `SHIPPED`). Rate limiter-ul pe `/api/auth` și cache-ul `external-service` sunt in-memory (se resetează la restart și nu se partajează între mai multe instanțe Node.js).

---

## 4. Cum poți reproduce această verificare

1. **Rulează suita defensivă inclusă în proiect** (fără să atingi `marketplace.sqlite`):
   ```powershell
   cd backend
   node --test tests/security/securityRegression.test.js
   ```
2. **Verifică dependențele:**
   ```powershell
   npm --prefix backend audit
   npm --prefix external-service audit
   npm --prefix frontend audit
   ```
3. **Notă privind pachetul `SEC` (OWASP ZAP):** Acest proiect are repartizate pachetele obligatorii **`EXT` + `STA`**, nu `SEC`; scanarea OWASP ZAP nu este cerință obligatorie pentru tema curentă. Opțional, pe instanța locală proprie se poate rula manual OWASP ZAP Baseline Scan împotriva `http://localhost:5000` sau `http://localhost:5173`.

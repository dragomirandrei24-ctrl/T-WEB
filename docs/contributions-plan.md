# Plan de Contribuții Reale & Responsabilități — Grupa 1078

**Disciplină:** Tehnologii Web (2026–2027) • **Pachete:** `EXT` + `STA`  
**Echipă:** Dragomir Andrei-Silviu & Dragomir Bogdan

Acest document definește împărțirea responsabilităților de **review, testare, îmbunătățiri reale și susținere** între cei doi membri ai echipei. Repo-ul pornește cu un commit inițial comun pe `main`, iar contribuțiile individuale ulterioare se adaugă onest prin branch-uri separate și Pull Request-uri.

---

## 1. Dragomir Andrei-Silviu — Backend Core, Persistență & `STA`

### Module de responsabilitate și susținere
- `backend/src/config/` (`config.js`, `database.js` — `runSerializedTransaction`, `PRAGMA busy_timeout`)
- `backend/src/models/` (toate cele 9 modele Sequelize, constrângeri `CHECK`, FK-uri, indexuri)
- `backend/src/state-machine/` (`OrderStateMachine.js`, `transitions.js`)
- `backend/src/controllers/` (`authController.js`, `cartController.js`, `orderController.js`, `productController.js`)
- `backend/src/middlewares/` (`auth.js`, `rbac.js`, `validate.js`, `errorHandler.js`)
- `backend/tests/unit/stateMachine.test.js`, `backend/tests/security/securityRegression.test.js`, `backend/tests/integration/`
- `docs/adr/001-sta-explicit-state-machine.md`, `docs/packages/STA-verification.md`, `docs/security-report.md`

### Task-uri reale sugerate pe branch propriu (`feat/andrei-tests-and-hardening`)
1. Crește acoperirea pe branch-urile mai puțin testate semnalate în `docs/testing.md` §4:
   - teste negative pentru `backend/src/middlewares/errorHandler.js` (erori Sequelize de validare/FK/unicitate);
   - teste suplimentare pentru `clearCart` și cazuri limită din `backend/src/controllers/cartController.js`.
2. Adaugă test automat pentru verificarea fail-fast din `backend/src/config/config.js` când `NODE_ENV=production` și lipsesc secretele.
3. Actualizează raportul de acoperire (`docs/testing.md`) după rularea `npm run test:coverage`.

---

## 2. Dragomir Bogdan — `EXT`, Webhook-uri, Interfață React & E2E

### Module de responsabilitate și susținere
- `external-service/` (`src/app.js`, `src/server.js` — simulator `429`, `500`, timeout, cache mărginit, duplicate webhook)
- `backend/src/external/` (`SupplierCarrierClient.js`, `retryPolicy.js`)
- `backend/src/controllers/webhookController.js` & `backend/src/routes/webhookRoutes.js`
- `frontend/src/` (`pages/`, `components/`, `StateTimeline.jsx`, `modals/`, `context/`, `api/client.js`)
- `backend/tests/ext/resilientIntegration.test.js`, `backend/tests/e2e/fullWorkflow.test.js`
- `load-testing/` (`load-test.js`, `k6-script.js`)
- `docs/adr/002-ext-resilient-integration-strategy.md`, `docs/packages/EXT-verification.md`, `docs/capacity.md`

### Task-uri reale sugerate pe branch propriu (`feat/bogdan-ext-and-ui-review`)
1. Rulează `npm start` + testul E2E/catalog în browser (`http://localhost:5173`) pe mobil/tabletă/desktop și remediază eventuale detalii UI observate (ex. `min="0" step="0.01"` la filtrele de preț din `CatalogPage.jsx`).
2. Rulează `node load-testing/load-test.js` pe mașina proprie și verifică/completează datele comparative în `docs/capacity.md` (notând clar mediul hardware, conform cerinței de a nu compara direct RPS între calculatoare diferite).
3. Verifică `EXT` cu simulatorul extern pornit (`npm start`), testează scenariul `POST /simulate/trigger-webhook` cu `duplicate: true` și adaugă un test suplimentar în `backend/tests/ext/resilientIntegration.test.js` (ex. header `Retry-After` plafonat la `maxDelayMs` sau eroare ne-retryable `400`/`404` care nu consumă retry budget).

---

## 3. Flux de lucru Git recomandat
1. **Andrei** creează repo-ul pe GitHub, face push la `main` și îl adaugă pe **Bogdan** la *Settings → Collaborators*.
2. **Bogdan** face `git clone <repo-url>`, își setează numele/email-ul propriu (`git config user.name` / `user.email`), creează branch-ul lui:
   ```bash
   git checkout -b feat/bogdan-ext-and-ui-review
   ```
   implementează task-urile de mai sus, rulează `npm test` și `npm run build:frontend`, face commit + push și deschide **Pull Request** spre `main`.
3. **Andrei** face review pe PR-ul lui Bogdan (aprobă/merge), apoi face și el un PR din branch-ul `feat/andrei-tests-and-hardening` revizuit de Bogdan.

# Indexul Documentației — Marketplace & Order Management

**Disciplină:** Tehnologii Web (2026–2027) • **Pachete obligatorii:** `EXT` + `STA`  
**Echipă:** **Dragomir Andrei-Silviu** & **Dragomir Bogdan** — **Grupa 1078**

Această pagină oferă acces rapid la toate livrabilele tehnice și de evaluare ale proiectului (`STA` + `EXT`).

---

## Mapare pe Etape (`M1` / `M2` / `M3`)

| Document | Descriere | Etapă |
| :--- | :--- | :--- |
| [requirements.md](requirements.md) | Actori, permisiuni RBAC, entități/invariante, fluxuri și criterii de acceptare | `M1` |
| [architecture.md](architecture.md) | Arhitectură pe straturi, schemă DB, contract API, securitate, CORS, token-uri, erori | `M1` / `M2` |
| [adr/001-sta-explicit-state-machine.md](adr/001-sta-explicit-state-machine.md) | Decizie arhitecturală `STA`: mașină de stări explicită vs. condiții dispersate / biblioteci terțe | `M1` / `M3` |
| [adr/002-ext-resilient-integration-strategy.md](adr/002-ext-resilient-integration-strategy.md) | Decizie arhitecturală `EXT`: timeout, retry/backoff cu jitter, idempotență persistentă | `M1` / `M3` |
| [packages/STA-verification.md](packages/STA-verification.md) | Matrice de verificare și dovezi executabile pentru pachetul `STA` | `M2` / `M3` |
| [packages/EXT-verification.md](packages/EXT-verification.md) | Matrice de verificare și dovezi pentru injecția de eșecuri și deduplicare (`EXT`) | `M2` / `M3` |
| [testing.md](testing.md) | Strategia de testare, cele 8 suite (64 teste), raportul de coverage `c8` și analiza lacunelor | `M2` / `M3` |
| [security-report.md](security-report.md) | Raport defensiv de securitate (13/13 controale PASS, concurență `11b` remediată, audit dependențe) | `M3` |
| [capacity.md](capacity.md) | Model de trafic, mediu hardware/OS, benchmark real pe 3 niveluri și diagnoza blocajelor | `M3` |
| [ai-usage.md](ai-usage.md) | Metodologia de lucru cu AI și un caz tehnic semnificativ per student (Dragomir Andrei-Silviu & Dragomir Bogdan) | `M3` |

---

## Rapoarte & Artefacte Generate
* **Coverage HTML:** `../backend/coverage/index.html` (regenerabil cu `npm run test:coverage`)
* **Scripturi de load test:** `../load-testing/load-test.js` și `../load-testing/k6-script.js`
* **Scripturi de pornire/oprire:** `../scripts/start-all.js`, `../scripts/stop-all.js` (`npm start` / `npm stop`)

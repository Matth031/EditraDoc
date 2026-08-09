# Tickets contrats P1 (suivi léger)

## TKT-P1-LIMIT-HTTP-VS-S13-001 — Tension HTTP 64 Mo vs S13 80 Mo

| Champ | Valeur |
|-------|--------|
| **Statut** | Ouvert (2026-07-23) — suivi ; **pas de correctif dans le lot contrats export/apply** |
| **Priorité** | Basse (edge case image annotation très lourde) |
| **Contexte** | `pdf_service.MAX_POST_BODY_BYTES` = **64 Mo** (HTTP 413) ; S13 / `_decode_annotation_image_base64` = **80 Mo** |
| **Risque** | Un `src_base64` entre 64 et 80 Mo est refusé au HTTP **avant** S13 |
| **Hors scope immédiat** | JSON Schema P1 (S13 reste hors schéma) |
| **Action ultérieure** | Aligner plafonds (HTTP ≥ 80 Mo **ou** S13 ≤ 64 Mo) + tests ; arbitrage Matt |

Mirror local aussi dans `docs/06-Test-Matrix.md` (hors dépôt git).

---

## TKT-ERR — règle de suivi monitoring (E4)

| Champ | Valeur |
|-------|--------|
| **Déclencheur** | Même `scope` franchit le seuil soft (`monitor:threshold`, ≥5 / 15 min) sur **≥ 3 sessions process** distinctes (champ `thresholdSessions` dans `error-metrics.json`) |
| **Action** | Ouvrir un ticket `TKT-ERR-<scope-slug>-NNN` ici **et** miroir dans `docs/06-Test-Matrix.md` (comme FLK-E2E-001) |
| **Contenu ticket** | scope, niveaux observés, `messageHash` (pas de PII / pas de textHtml), fréquence sessions |
| **Hors scope** | Panneau UI Santé (E5) |

## TKT-FLK-E2E-004 — `app.evaluate` / CDP processus main détruit (pattern unique)

| Champ | Valeur |
|-------|--------|
| **Statut** | Ouvert (2026-08-09) — consolidation 002/003 + nouveau point `app:set-language` |
| **Symptôme** | `electronApplication.evaluate: Execution context was destroyed, most likely because of a navigation` sur des `app.evaluate` du **processus main**, **sans** navigation renderer produit |
| **Points d’appel déjà vus** | (1) lecture Menu Langue après `setLanguage` / `createMenu` ; (2) `webContents.send("pdf:open-from-menu")` juste après launch ; (3) `webContents.send("app:set-language")` juste après launch (`app.05-dev-regression` CI macOS `4064500`) |
| **Cause** | **Une seule** : flake Playwright + Electron ≥27 — invalidation du contexte CDP **main**. Pas de cause produit distincte par point d’appel. Exposé surtout sous CI macOS / cold-start rapide |
| **Correctif harness** | `helpers.evaluateInElectronMain` (retry **uniquement** sur « Execution context was destroyed ») ; `openPdfFromMenu` attend `maniPdfApi` avant send ; **tous** les `app.evaluate` des specs e2e passent par le wrapper |
| **Ne pas** | Retry générique sur toute erreur `evaluate` ; traiter chaque site comme un bug produit / « navigation » |
| **Historique** | **TKT-FLK-E2E-002** (menu Langue, clos 2026-07-30 sur Linux) et **TKT-FLK-E2E-003** (pdf:open-from-menu) **fusionnés ici** — même root-cause, sites d’appel différents |
| **Miroir** | `docs/06-Test-Matrix.md` (hors dépôt) si maintenu localement |

### TKT-FLK-E2E-002 / 003 — redirections

| Ancien | Statut |
|--------|--------|
| TKT-FLK-E2E-002 | **Fusionné** → TKT-FLK-E2E-004 (correctif menu Langue conservé ; ticket dédié obsolète) |
| TKT-FLK-E2E-003 | **Fusionné** → TKT-FLK-E2E-004 (`evaluateInElectronMain` + `openPdfFromMenu`) |

---


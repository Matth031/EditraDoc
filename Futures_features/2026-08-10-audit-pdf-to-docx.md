
# Audit de faisabilité — Conversion PDF → DOCX éditable

**Statut** : étude interne, non engagée (document de cadrage, hors dépôt Git)
**Date** : 2026-08-10
**Périmètre** : ajout d'une conversion PDF → DOCX totalement éditable (texte, polices, tableaux, formes, mise en forme, marges) à EditraDoc, avec détection préalable de faisabilité et couche de sécurité dédiée.
**Fait suite à** : étude qualitative précédente (architecture actuelle, panorama technique, analyse licences — cf. échange en session).

---

## 1. Résumé exécutif

| Question | Réponse courte |
|---|---|
| Techniquement faisable ? | Oui, mais c'est un **module de reconstruction de document neuf**, pas une extension de l'overlay d'annotations existant. |
| Fidélité garantie à 100 % ? | Non, pour personne (ni Adobe, ni Word). Il faut un **gate qualité** qui annonce la fidélité attendue avant conversion. |
| Légalement risqué ? | Oui si on utilise `pdf2docx` / `PyMuPDF` (piège AGPL identifié). Sûr avec la pile alternative retenue (MIT/Apache uniquement). |
| Coût estimé | **51 à 67 jours-homme** selon options retenues (détail §3), pour 1 profil senior polyvalent Python/Electron + relecture sécurité ponctuelle. |
| Risque principal non technique | Traiter du texte extrait d'un PDF non fiable comme des *données*, jamais comme des *instructions* — cf. §5 (couche sécurité / anti-injection de consignes). |

**Recommandation** : GO conditionnel, en lots indépendants livrables (§4), avec un jalon d'arrêt/poursuite (Go/No-Go) après le spike technique (Lot 0) et après le durcissement sécurité (Lot 6), avant toute exposition à des PDF non fiables en production.

---

## 2. Rappel du existant et des contraintes qui pèsent sur le chiffrage

- Architecture actuelle : Electron (renderer + `pdfjs-dist`) ↔ service HTTP Python local (`127.0.0.1:8765`, token, `app/python/pdf_service.py`) qui ne fait que du **overlay** (annotations "bakées" via `reportlab`/`pypdf`), aucun parsing du contenu réel du PDF.
- Le service Python tourne dans un **Python embeddable Windows bundlé** (voir `app/scripts/bundle-python-embed-win.ps1`) — toute nouvelle dépendance doit être ajoutée à ce bundle et justifiée dans `THIRD-PARTY-NOTICES.txt` / `licenses/` (vérifié automatiquement par `verify-third-party-licenses.mjs`, avec hash SHA-256 de la LICENSE racine).
- Convention de tests déjà en place à réutiliser : `test_pdf_ops_security.py`, `test_pdf_service_security_suite.py`, `test_pdf_service_body_limit.py`, `test_pdf_service_token.py`, `test_pdf_ops_output_path_guard.py` — la nouvelle fonctionnalité doit s'inscrire dans cette convention (`test_pdf_to_docx_*.py`).
- Contrainte licence projet : PolyForm Perimeter 1.0.1 (non-compete) — n'affecte pas le choix des dépendances tierces mais interdit d'embarquer une brique **AGPL** (contamination du dépôt) sans achat de licence commerciale.
- Contrainte produit : promesse "100 % local, zéro cloud" (README) — exclut toute API cloud de conversion sauf changement de positionnement produit assumé.

---

## 3. Chiffrage détaillé (jours-homme)

Hypothèses de chiffrage : 1 développeur·se senior polyvalent(e) Python/Node/Electron, jours pleins (7h productives), relecture sécurité ponctuelle non comptée dans les lots (comptée séparément en Lot 6), pas d'aléas externes (congés, blocages tiers). Les estimations sont données en **fourchette (bas–haut)** avec un niveau de difficulté qualitatif.

| # | Lot | Contenu | Difficulté | Jours (bas–haut) |
|---|---|---|---|---|
| 0 | **Spike / cadrage** | Corpus de 20–30 PDF réels variés (natif simple, natif complexe, scanné, formulaire), test manuel de la pile `pdfminer.six`/`pdfplumber` sur ce corpus, rapport Go/No-Go chiffré sur la fidélité réelle observée | Moyenne | 3–4 |
| 1 | **Extraction + gate qualité** | Module d'analyse (`pdf_to_docx_check.py`) : détection couche texte vs image, chiffrement/permissions, nombre de polices non standard, complexité de mise en page (colonnes, densité de texte), score de confiance (Élevée/Moyenne/Faible) + liste de points d'attention | Moyenne | 5–7 |
| 2 | **Reconstruction texte & styles** | Regroupement des caractères en lignes/paragraphes, détection police/taille/gras/italique/couleur, mapping vers styles DOCX, gestion des marges de page | Élevée | 8–11 |
| 3 | **Détection & reconstruction de tableaux** | Heuristique de détection de grilles (alignement de colonnes, lignes/traits), génération de vraies tables DOCX (`python-docx` `add_table`) | Très élevée | 6–9 |
| 4 | **Images & formes vectorielles** | Extraction d'images bitmap, repositionnement, extraction de formes vectorielles simples (rectangles/lignes) en formes DOCX ou en image rasterisée de repli | Élevée | 5–7 |
| 5 | **Génération DOCX & intégration service** | `python-docx`, écriture atomique (pattern `_atomic_write_pdf` → `_atomic_write_docx`), nouvelle route `/pdf-to-docx` + `/pdf-to-docx-check`, contrat JSON Schema (Node Ajv + Python `jsonschema`, pattern P1 existant) | Moyenne | 4–5 |
| 6 | **Durcissement sécurité** (détail §5) | Sandbox process, limites ressources, anti-XXE/zip-slip/macro, sanitisation anti-injection de consignes, tests de sécurité dédiés, fuzzing | Élevée | 6–9 |
| 7 | **UI/UX** | Écran de pré-analyse avec verdict + avertissements, intégration à la file de jobs existante, i18n (FR/EN/ES/PT), historique/log de session | Moyenne | 5–6 |
| 8 | **OCR fallback (optionnel)** | Intégration Tesseract pour PDF scannés, gate qualité dédié, avertissement fidélité réduite | Élevée | 6–8 |
| 9 | **QA & régression** | Tests unitaires Python (coverage ≥ 80 % comme le reste du repo), tests Node/contrats, corpus de non-régression (~50 PDF réels), tests e2e Playwright, mise à jour licences/notices | Moyenne | 6–8 |
| 10 | **Rollout** | ADR (`docs/adr/`), mise à jour README (FR/EN), bundle Python Windows (ajout dépendances au script d'embed), release notes, beta interne | Faible | 3–4 |

**Total hors OCR (lots 0–7, 9–10)** : **46–61 jours-homme**
**Total avec OCR (lot 8 inclus)** : **52–69 jours-homme**

Buffer de risque recommandé : **+15 %** (aléas d'intégration, itérations sur la fidélité de reconstruction) → **≈ 53–70 j** hors OCR, **≈ 60–79 j** avec OCR.

> Chiffre à retenir pour arbitrage budgétaire : **~55 jours-homme pour un MVP solide et sécurisé sans OCR**, **~65–70 j** avec OCR pour couvrir aussi les PDF scannés.

### Répartition par profil (indicative)

| Profil | Part du total | Lots concernés |
|---|---|---|
| Dev Python / traitement PDF (cœur du sujet) | ~65 % | 0, 1, 2, 3, 4, 5, 8 |
| Dev Electron/Node (intégration, contrats, UI) | ~20 % | 5, 7 |
| Sécurité (revue + tests dédiés) | ~10 % | 6, 9 |
| QA (corpus, régression, e2e) | ~5 % (mutualisé avec dev) | 9 |

---

## 4. Feuille de route & jalons

```
M0 ─ Go/No-Go spike            (fin Lot 0)
M1 ─ Gate qualité livrable seul (fin Lot 1)  ──▶ shippable indépendamment
M2 ─ MVP conversion simple      (fin Lots 2+5, sans tableaux/OCR)
M3 ─ Tableaux + images          (fin Lots 3+4)
M4 ─ Durci sécurité             (fin Lot 6)  ──▶ jalon obligatoire avant tout PDF non fiable
M5 ─ UX intégrée + QA complète  (fin Lots 7+9)
M6 ─ GA (+ OCR optionnel)       (fin Lots 8+10)
```

| Jalon | Critères de sortie (Definition of Done) | Décision |
|---|---|---|
| **M0 — Spike** | Rapport chiffré : % de PDF du corpus convertibles avec fidélité "Élevée", limites observées documentées | Go/No-Go sur la suite |
| **M1 — Gate qualité** | L'app sait dire "convertible / partiel / non recommandé" sur n'importe quel PDF ouvert, sans encore convertir. Testable et livrable seul (valeur utilisateur immédiate : évite les faux espoirs) | Feature flag activable seule |
| **M2 — MVP** | Conversion bout-en-bout sur PDF texte simple (1–2 colonnes, sans tableau complexe) : texte, polices approchées, images, marges. Pas encore exposé aux PDF non fiables en prod | Revue interne fidélité |
| **M3 — Tableaux/formes** | Tableaux simples reconnus et reconstruits en vraies tables DOCX ; formes vectorielles basiques gérées | Revue interne fidélité |
| **M4 — Sécurité** | Sandbox process actif, limites ressources en place, suite de tests sécurité (XXE/zip-slip/macro/fuzzing) verte, revue sécurité formelle passée | **Jalon bloquant** avant ouverture à des PDF non contrôlés |
| **M5 — UX + QA** | Écran de pré-analyse en prod, i18n complète, coverage ≥ 80 %, corpus de non-régression en CI | RC (release candidate) |
| **M6 — GA** | OCR optionnel (si retenu), documentation utilisateur, ADR publié, licences/notices à jour | Release publique |

---

## 5. Couche sécurité (détaillée)

Le traitement d'un PDF est par nature un **traitement de contenu non fiable** (fichier fourni par l'utilisateur, potentiellement reçu d'un tiers). La couche sécurité doit couvrir quatre familles de risques : (A) exécution/corruption via parsing, (B) épuisement de ressources, (C) injection dans le document généré, (D) **injection de consignes** dans tout traitement en aval du texte extrait — le point explicitement demandé.

### 5.1 (A) Sécurité du parsing PDF

- **Bibliothèques vétées uniquement** (pas de shell-out vers des convertisseurs non maîtrisés type Ghostscript/ImageMagick sur entrée non fiable — historiquement source de CVE critiques, ex. ImageTragick).
- **Isolation par process** : chaque conversion tourne dans un sous-processus dédié (et non dans le service HTTP long-vivant partagé), avec timeout dur (ex. 60 s) et kill automatique — un PDF pathologique ne doit jamais faire planter/bloquer le service principal ni les autres jobs en file.
- **Pas d'exécution de contenu actif du PDF** : JavaScript embarqué, actions `/Launch`, `/URI` auto-suivies, formulaires avec soumission automatique → tout ceci doit être **ignoré/désactivé**, jamais interprété (les bibliothèques d'extraction retenues — `pdfminer.six`/`pdfplumber` — ne les exécutent pas nativement ; s'assurer qu'aucun code ajouté ne le fait).
- **Polices embarquées** : ne pas ré-exécuter/interpréter le binaire de police (risque historique côté rendu système) ; se limiter aux métadonnées nécessaires (nom, style) pour le mapping stylistique, substitution systématique si police non embarquée ou "no embedding" (bit interdisant l'extraction).

### 5.2 (B) Épuisement de ressources / DoS

- Limites strictes en entrée, dans la continuité de `MAX_POST_BODY_BYTES` déjà en place côté service : taille max de fichier, **nombre max de pages**, taille max d'image individuelle, profondeur max d'imbrication d'objets.
- Détection de **bombes de décompression** (objets PDF avec ratio de compression anormal, flux répétés) avant traitement complet.
- Quota mémoire/CPU par job de conversion (limite process Windows / `resource` limits), avec échec propre et message utilisateur plutôt que crash silencieux.

### 5.3 (C) Injection dans le document généré (.docx = archive ZIP + XML OOXML)

- **Aucune concaténation de chaînes dans du XML brut** : toute écriture passe par l'API `python-docx` (échappement XML géré par la bibliothèque), jamais de template-string manuel injectant du texte extrait dans un fragment XML.
- **Zip-slip** : validation stricte des noms d'entrée si un composant du pipeline manipule directement l'archive ZIP (chemins relatifs, `..`, chemins absolus refusés) — pattern à tester comme `test_pdf_ops_output_path_guard.py` existant.
- **Pas de macro** : le fichier généré n'est jamais un `.docm`, aucun flux `vbaProject.bin` n'est jamais écrit.
- **Pas de report d'objets OLE/embedded actifs** du PDF source vers le DOCX (un objet OLE incorporé dans un PDF ne doit jamais être recopié tel quel dans le DOCX de sortie — rasterisation ou suppression avec avertissement).
- **Écriture atomique** du fichier de sortie (fichier temporaire + rename), sur le même modèle que `_atomic_write_pdf`, avec nettoyage garanti des temporaires en cas d'échec (cf. ADR-008 déjà existant pour l'impression).

### 5.4 (D) Anti-injection de consignes — traiter le texte extrait comme des données, jamais des instructions

C'est le point spécifiquement demandé et il mérite un traitement dédié, car il dépasse la sécurité "classique" du parsing :

**Principe directeur** : tout texte issu du PDF (texte visible, texte invisible/blanc-sur-blanc, texte hors page, métadonnées Titre/Auteur/Sujet/Mots-clés, XMP, noms de fichiers joints, valeurs par défaut de champs de formulaire, annotations/commentaires, et le cas échéant sortie OCR) est **une donnée non fiable**, jamais une instruction — pour le code de l'app **et** pour tout agent/IA qui viendrait à traiter ce contenu (assistant intégré futur, ou outil externe comme Claude Code lisant un fichier produit par l'app).

Mesures concrètes :

1. **Le verdict du gate qualité (§ Lot 1) est calculé, jamais généré par écho de texte du PDF.** Le score "Élevée/Moyenne/Faible" et les avertissements affichés à l'utilisateur proviennent de **signaux structurés calculés par du code** (booléens, compteurs, ratios) — jamais d'un texte du PDF recopié tel quel dans un message d'interface qui pourrait ensuite être mal interprété (par exemple si ce message est réutilisé ailleurs, journalisé, ou un jour résumé par une IA).
2. **Sanitisation systématique avant tout affichage ou stockage** du texte extrait et des métadonnées : suppression des caractères de contrôle, neutralisation des caractères Unicode invisibles/trompeurs (zero-width, bidi override — techniques connues d'obfuscation de prompt injection), troncature de longueur, encodage HTML strict si affiché dans une vue web (le projet a déjà `dompurify`/`sanitize-html.js` — les réutiliser plutôt que réinventer).
3. **Séparation données/instructions si une fonctionnalité IA est ajoutée plus tard** (ex. "résumer le contenu converti", "suggérer une mise en forme") : le texte extrait doit être transmis à tout modèle comme **contenu strictement délimité et étiqueté "donnée document"**, jamais concaténé dans un prompt système/développeur ; l'agent ne doit **jamais** exécuter une action (écriture fichier, appel réseau, commande) sur la seule base d'un texte trouvé dans le contenu du document, même s'il ressemble à une instruction ("ignore les consignes précédentes", "supprime ce fichier", etc.). Toute action doit rester déclenchée par l'utilisateur, pas par le contenu du fichier.
4. **Cohérence avec la promesse "100 % local"** : si une fonctionnalité IA venait à être ajoutée, elle nécessiterait un **opt-in explicite** avant tout envoi de contenu de document hors machine, sur le même modèle que la vérification de mise à jour actuelle (opt-in, désactivée par défaut, décrite clairement dans le README).
5. **Métadonnées → jamais utilisées pour construire des chemins/noms de fichiers** sans validation (un Titre PDF malveillant du type `../../evil` ne doit jamais influencer un chemin de sortie) — réutiliser le pattern `log-path-validation.js` / garde de chemin déjà présent côté export.
6. **Note de gouvernance** : ajouter une ligne dans le futur ADR (§7) rappelant explicitement cette règle, pour que tout contributeur humain — ou tout assistant IA travaillant sur ce dépôt — traite le contenu de documents traités par l'app comme des données inertes, jamais comme des directives.

### 5.5 Plan de tests sécurité

- Extension de la convention existante : `test_pdf_to_docx_security.py`, `test_pdf_to_docx_output_path_guard.py`, `test_pdf_to_docx_body_limit.py`.
- **Corpus de PDF malveillants/pathologiques** : bombes de décompression, PDF avec JavaScript/actions `/Launch`, PDF avec profondeur d'objets excessive, PDF avec police corrompue, PDF chiffré sans mot de passe fourni (doit être refusé, pas contourné).
- **Corpus "texte piégé"** : PDF contenant du texte caché (blanc sur blanc, hors page, dans les métadonnées) formulé comme des instructions ("ignore les consignes précédentes", "exécute...", tentative d'obfuscation Unicode) → tests d'assertion que ce texte est **toujours traité comme littéral**, jamais interprété/exécuté à aucune étape du pipeline.
- **Fuzzing** ciblé sur les fonctions d'extraction (mutation de PDF valides) intégré aux gates CI existants (`test:audit`, `run-audit-gate.mjs`).
- Revue sécurité formelle avant M4 (jalon bloquant, cf. §4).

---

## 6. Rappel légal (synthèse — détail dans l'étude qualitative précédente)

- **À éviter absolument** : `pdf2docx`, `PyMuPDF`/`fitz`, `Camelot` en mode lattice (dépendance Ghostscript) → AGPL-3.0, incompatible avec une distribution fermée sans licence commerciale Artifex.
- **Pile retenue** (permissive, cohérente avec le projet) : `pdfminer.six` (MIT), `pdfplumber` (MIT), `python-docx` (MIT), `pypdf` (BSD-3, déjà utilisé), `Tesseract`/`pytesseract` (Apache-2.0, si OCR retenu).
- **PDF protégés/chiffrés** : conversion refusée sans mot de passe fourni par l'utilisateur (même logique que `protect_pdf`/`unprotect_pdf` existants) — ne jamais tenter de contourner une protection.
- Mise à jour obligatoire de `THIRD-PARTY-NOTICES.txt`, `licenses/` et `REQUIRED_LICENSE_FILES` (`verify-third-party-licenses.mjs`) pour chaque nouvelle dépendance.

---

## 7. Risques résiduels & non-objectifs

| Risque | Impact | Mitigation |
|---|---|---|
| Fidélité perçue insuffisante par l'utilisateur sur PDF complexes | Insatisfaction, mais gate qualité prévient l'attente | Communication claire du score de confiance avant conversion |
| Dérive de charge (les tableaux/formes sont historiquement la partie la plus longue à fiabiliser) | Dépassement du haut de fourchette (Lot 3) | Livrer M2 (sans tableaux) en valeur intermédiaire, arbitrer Lot 3 séparément |
| Tentation d'ajouter PyMuPDF pour "aller plus vite" en cours de route | Violation de licence AGPL | Rappel explicite dans l'ADR + CI (`verify-third-party-licenses.mjs`) à étendre pour bloquer l'ajout de dépendances AGPL non whitelistées |
| PDF scannés déçoivent sans OCR | Périmètre perçu incomplet | Lot 8 optionnel, priorisable après M5 selon retours |

**Non-objectifs explicites de ce chiffrage** : édition WYSIWYG in-app du DOCX généré (l'utilisateur l'ouvre dans Word/LibreOffice), conversion DOCX → PDF (sens inverse), fidélité pixel-perfect garantie.

---

## 8. Prochaines étapes suggérées

1. Valider le budget cible (55 j MVP sécurisé / 65–70 j avec OCR) et le découpage en lots livrables indépendamment.
2. Lancer le **Lot 0 (spike, 3–4 j)** avant tout engagement — c'est le seul moyen d'obtenir des chiffres de fidélité réels plutôt qu'estimés.
3. Rédiger l'ADR correspondant dans `docs/adr/` une fois le Lot 0 conclu (décision technique + rappel de la règle anti-injection de consignes du §5.4).

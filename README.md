# EditraDoc

**Local-first PDF editor and toolkit** — version **1.1.1**.  
Your files stay on your machine; no cloud upload is required for core PDF work.

**Éditeur et boîte à outils PDF 100 % locale** — version **1.1.1**.  
Vos fichiers restent sur votre machine ; aucun envoi vers le cloud n’est requis pour le cœur métier.

---

## Installation (Windows — 30 seconds)

Download the latest installer:  
https://github.com/Matth031/EditraDoc/releases/latest/download/EditraDoc-Setup.exe

Then double-click the file and follow the setup wizard.

- No technical prerequisites
- No need to install Node.js or Python

The installer is not yet code-signed: Windows may show a SmartScreen warning. That does not mean the app is malicious — it only means Windows does not yet recognize the publisher. Download **only** from this official GitHub repository; the source is public and auditable; PDFs are processed locally.

---

**Français —** Téléchargez l’installateur :  
https://github.com/Matth031/EditraDoc/releases/latest/download/EditraDoc-Setup.exe

Double-cliquez sur le fichier et suivez l’assistant d’installation.

- Aucun prérequis technique
- Pas besoin d’installer Node.js ou Python

L’outil n’est pas encore signé numériquement : Windows peut afficher un avertissement. Cela ne signifie pas que l’application est dangereuse. Téléchargez EditraDoc **uniquement** depuis ce dépôt GitHub officiel ; le code source est public ; vos PDF ne sont pas envoyés sur un service en ligne.

---

## Version check (optional)

EditraDoc **1.1.1** can compare your installed version with the official GitHub release:

- **Options** (toolbar, **F10**) → **Check for updates** — manual check anytime
- **Check on startup** — opt-in (off by default); at most **one** check per 24 h when enabled
- If a newer version exists: banner + download button opens  
  `https://github.com/Matth031/EditraDoc/releases/latest/download/EditraDoc-Setup.exe`
- Manifest: `https://github.com/Matth031/EditraDoc/releases/latest/download/latest.json` (semver + SHA256)
- **Privacy:** no PDF paths, no user files, no machine ID — HTTPS GET to `github.com` only (main process, not the renderer)
- Offline or invalid manifest: silent failure; app keeps working

**About** dialog shows the embedded version from `public/build-info.json` (generated at build).

---

**Français — Vérification de version (optionnelle)**

- Menu **Options** → **Vérifier les mises à jour** (manuel)
- **Vérifier au démarrage** : opt-in (désactivé par défaut), max 1 fois / 24 h
- Mise à jour disponible → bandeau + lien vers l’installateur officiel GitHub
- Aucune donnée utilisateur envoyée ; échec silencieux hors ligne
- **À propos** affiche la version embarquée réelle (`build-info.json`)

---

## What EditraDoc does

EditraDoc is a **100 % local PDF editor and toolkit** (Windows installer for end users; development also possible on Linux/macOS).

### Open and browse

- Open one or more PDFs (**tabs**), **recent files**
- **Page-by-page** navigation (buttons, thumbnails, scroll)
- **Zoom** (wheel, buttons, fit-to-width)
- Footer: page number and **orientation angle** (e.g. “Page 2 — 90°”)

### Annotate a PDF

- **Rich text**: font, color, background, margins, bold/italic/underline via context menu
- **Partial text color** on a selection (only the highlighted characters change; block color unchanged)
- **Sequential undo** for formatting: Ctrl+Z reverses one change at a time (color → italic → bold, etc.)
- **Virtual tail margin** while typing: extra space at the end of the line (proportional to font size) without persisting a character
- **Shapes** (rectangle, ellipse, arrow, star, and more — 14 types)
- **Images** (local files)
- Move, resize, **object rotation** (context menu — distinct from **page rotation**)
- **Undo / Redo** on annotations, page rotations, and text formatting
- Built-in **spell checker** (suggestions, personal dictionary)
- **Changes** sidebar and **Thumbnails** column to review edits

### Page rotation

- **↺ Rotate left** / **↻ Rotate right** buttons (±90° per click, **current page** only)
- Cumulative with source PDF rotation; WYSIWYG export (`/Rotate` in saved file)
- Blocked while **text editing** is active

### Save

- **Save as…** (`Ctrl+S`): exports a new PDF with **annotations and rotations** baked in (local Python service)
- You may choose the **same path** as the open file to overwrite a previous version

### Print

- **Print…** (toolbar File menu / **Ctrl+P**): bakes annotations into a temporary PDF, then opens the **native OS print dialog**
- Temp files stay under the OS temp directory (`editradoc-print/`), not next to the source PDF

### Convert (no cloud)

- **HTML → PDF**: File > Convert > HTML to PDF (or File toolbar via **F10**) — PDF created **in the same folder** as the HTML, opened automatically; silent overwrite if `{name}.pdf` already exists
- **Image(s) → PDF**: PNG / JPG / JPEG — **one page per image**, same folder, auto-open

### PDF tools (built-in job queue)

- **Merge** multiple open PDFs
- **Split** by range or **page groups** (dedicated overlay)
- **Job** tracking, **session log**, restore after close (session / autosave)

### UI and comfort

- **4 languages**: French, English, Spanish, Portuguese (Options menu)
- **F10** toolbar, tooltips, welcome screen
- Configurable **error log** (`logs.txt` by default)
- Processing on **your machine** — no upload of PDFs to online services for core operations

### Python API only (not in menus yet)

**Compression** and **password protection** routes exist in `pdf_service.py` for future UI; they are **not** exposed in application menus today.

---

**Français —** EditraDoc est un **éditeur et boîte à outils PDF 100 % locale** (installateur Windows ; développement possible sur Linux/macOS).

### Ouvrir et parcourir

- Ouvrir un ou plusieurs PDF (**onglets**), fichiers **récents**
- Navigation **page par page** (boutons, miniatures, scroll)
- **Zoom** (molette, boutons, ajustement à la largeur)
- Pied de page : numéro de page et **angle d’orientation**

### Annoter un PDF

- **Texte** enrichi (police, couleur, fond, marges, gras/italique/souligné via menu contextuel)
- **Couleur partielle** sur une sélection (seuls les caractères sélectionnés changent)
- **Annulation séquentielle** du formatage : Ctrl+Z annule une action à la fois (couleur → italique → gras, etc.)
- **Marge virtuelle** en fin de saisie : espace proportionnel à la police, sans caractère persisté
- **Formes** (14 types), **images** locales
- Déplacer, redimensionner, **rotation d’objet** (menu contextuel — distinct de la rotation de page)
- **Annuler / Rétablir** sur annotations, rotations de page et formatage texte
- **Correcteur orthographique**, liste **Ajouts**, colonne **Miniatures**

### Rotation de page

- Boutons **↺ Rotation gauche** / **↻ Rotation droite** (±90°, **page courante**)
- Cumul avec la rotation source ; export WYSIWYG
- Bloqué pendant la **saisie de texte** active

### Enregistrer

- **Enregistrer sous…** (`Ctrl+S`) : export avec annotations et rotations intégrées
- Même chemin que le fichier ouvert possible pour **écraser** une version précédente

### Imprimer

- **Imprimer…** (menu Fichier / **Ctrl+P**) : intègre les annotations dans un PDF temporaire, puis ouvre le **dialogue d’impression natif** du système
- Fichiers temporaires sous le répertoire temp OS (`editradoc-print/`), pas à côté du PDF source

### Convertir (sans cloud)

- **HTML → PDF** et **Image(s) → PDF** : sortie co-localisée, ouverture automatique

### Outils PDF

- **Fusion**, **division** par plage ou **groupes de pages**, file de **jobs**, journal et session

### Interface

- **4 langues** (FR/EN/ES/PT), barre **F10**, infobulles, traitement **local**

### Hors interface

- **Compression** et **protection par mot de passe** : API Python uniquement, pas encore dans les menus.

---

## Keyboard shortcuts

### Global

| Key | Action |
|-----|--------|
| **Ctrl+O** | Open PDF |
| **Ctrl+S** | Save as… |
| **Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z** | Undo / Redo |
| **F10** | Show / hide toolbar |

Without a selected annotation, **←** and **→** change PDF page.

### Annotation mode (text, shape, or image selected — blue outline, resize handles, no active typing)

| Key | Action |
|-----|--------|
| **Arrow** | Move element **1 px** (tap) or **10 px** per repeat while held |
| **Shift + Arrow** | Grow zone **1 px** (tap) or **5 px** per repeat while held |

### Page rotation

Toolbar **↺ / ↻** rotate the **entire displayed page**, not a selected object. To rotate a text box, shape, or image, use the **object context menu**.

### Text editing

| Key | Action |
|-----|--------|
| **Enter** | Commit text; stay on zone in layout mode (caret hidden) |
| **Shift + Enter** | Insert line break |
| **Escape** | Exit editing without keeping selection |

The text frame auto-grows while typing. Soft wrap occurs at the document right edge or after manual resize / **Shift + Arrow**. A **virtual right margin** gives comfortable space at the end of the line without adding a stored character.

Formatting undo (**Ctrl+Z**) is **sequential**: each keystroke reverses one formatting action (e.g. color, then italic, then bold).

---

**Français —**

| Touche | Action (global) |
|--------|------------------|
| **Ctrl+O** | Ouvrir un PDF |
| **Ctrl+S** | Enregistrer sous… |
| **Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z** | Annuler / Rétablir |
| **F10** | Afficher / masquer la barre d’outils |

Sans annotation sélectionnée, **←** et **→** changent de page.

**Mode paramétrage** (texte, forme ou image sélectionné, contour bleu) :

| Touche | Action |
|--------|--------|
| **Flèche** | Déplace de **1 px** ou **10 px** par répétition |
| **Maj + Flèche** | Agrandit de **1 px** ou **5 px** par répétition |

**Rotation de page** : boutons ↺ / ↻ sur la **page entière** ; rotation d’objet via **menu contextuel**.

**Saisie de texte** : **Entrée** valide ; **Maj+Entrée** saut de ligne ; **Échap** quitte l’édition. **Marge virtuelle** en fin de ligne ; **undo séquentiel** du formatage avec Ctrl+Z.

---

## Privacy (in practice)

- Files are processed on your computer.
- Core PDF operations do not require sending documents to an online service.

For technical details, security, tests, and architecture, see the developer section below.

---

**Français —** Les fichiers sont traités sur votre machine. Le cœur métier n’impose pas l’envoi des PDF vers un service en ligne. Détails techniques dans la section développeur ci-dessous.

---

## Developer documentation (advanced users)

---

## Overview

**EditraDoc** is a **privacy-oriented PDF manipulation** desktop app: files stay on disk; rendering and interaction run in Electron with local helper processes.

**Problem addressed:** many online PDF services require **uploading** documents to third-party servers — often incompatible with confidentiality or internal policy.

**Audience:** users and teams who need to work on PDFs **locally**, with **auditable** code and an integrated toolchain (viewing, annotations, batch operations via job queue).

**Published docs in this repository:** Architecture Decision Records under `docs/adr/` (sandbox, release tags / `latest.json`, print temp lifecycle, etc.). Tickets / work notes: `app/src/contracts/TICKETS.md`. (Broader product-spec markdown files are not part of the published tree.)

---

**Français —** **EditraDoc** est un outil PDF **orienté confidentialité** : fichiers sur le disque, rendu Electron, processus locaux. Beaucoup de services en ligne exigent l’**envoi** des PDF — incompatible avec certaines politiques. **Public :** utilisateurs et équipes en **local**, code **auditable**. **Docs publiées :** `docs/adr/` ; tickets : `app/src/contracts/TICKETS.md`.

---

## Positioning — local-first

- Files are processed on the user’s machine
- No cloud dependency for documented PDF operations
- Source code is auditable

This reduces data exposure and simplifies use in constrained environments.

---

**Français —** Approche **local-first** : traitement sur la machine, pas de cloud requis pour les opérations documentées, code auditable.

---

## Main features (current codebase)

- **Viewing:** multi-tab, thumbnails, page navigation, zoom (fit width / page)
- **Annotations:** rich text (in-document editing), shapes, images; **page rotation** (current page, ±90°); undo/redo including **text formatting**
- **Text:** partial color on selection, sequential formatting undo, virtual tail margin, auto-grow frame
- **Properties:** colors, fonts, margins (text); fill, stroke, opacity (shapes)
- **Context menus** for text, shapes, images, and blank page area
- **Advanced split:** **page groups** (dedicated overlay)
- **PDF tools** (Python / pypdf): **merge**, **split** (range or groups)
- **HTML → PDF** (local, Electron `printToPDF`): File > Convert; co-located output; silent overwrite; warnings for missing assets / blocked remote resources
- **Image(s) → PDF** (ReportLab, one page per image)
- **Save:** PDF export with annotations, embedded images, and **page rotations** (`/Rotate`); atomic overwrite
- **Print:** native OS print dialog after baking annotations to a temp PDF (`Ctrl+P` / File toolbar)
- **Job queue** with tracking, session log, session persistence
- **Spell checker** (nspell + dictionaries)
- **i18n:** French, English, Spanish, Portuguese

**Not yet in UI:** freehand drawing, text alignment (left/center/right), Word/Excel conversion, PDF→other formats, compression/password menus (API exists).

---

**Français —** Visualisation multi-onglets, annotations texte/formes/images, **rotation de page**, undo/redo dont **formatage texte** (couleur partielle, undo séquentiel, marge virtuelle), découpe par groupes, fusion/division, HTML→PDF, image→PDF, enregistrement WYSIWYG, **impression** (dialogue OS natif), file de jobs, correcteur, i18n FR/EN/ES/PT. **Non livré en UI :** dessin libre, alignement texte, conversion Office, compression/mot de passe (API seule).

---

## Highlights

| Aspect | Description |
|--------|-------------|
| **Local-first** | PDF ops via local process and loopback HTTP `127.0.0.1:8765`; no SaaS backend in app scope |
| **Source-available** | Proprietary EditraDoc code under PolyForm Perimeter 1.0.1; third-party components keep their own licenses — see License section |
| **Multilingual** | Four UI languages in `renderer-i18n-data.js` |
| **Spell check** | nspell + `dictionary-*`; analysis in Electron main process |
| **Automated tests** | Python unittest, Node (`node:test` + c8), ESLint/Prettier, Playwright E2E (annotations, export, HTML/image, page rotation, **print bake**, **text formatting regression**, …), spell smoke, packaged Windows export regression |
| **Electron + Python** | UI/IPC in Node/Electron; PDF ops in `pdf_service.py` (pypdf, reportlab); **HTML→PDF** in `html-to-pdf.js` (no Python) |

---

**Français —** Local-first (`127.0.0.1:8765`), code source public et auditable (PolyForm Perimeter 1.0.1 pour le code EditraDoc ; tiers sous leurs licences), 4 langues, orthographe nspell, tests Python/Node/Playwright (dont **régression formatage texte**), architecture Electron + Python + conversion HTML côté main.

---

## Tech stack

| Layer | Technologies |
|-------|----------------|
| **App shell** | Electron **41.x** (`app/package.json`; main entry `src/main/main.js`) — kept current on critical CVEs within the 41 line |
| **Secure bridge** | `preload.js` → `window.maniPdfApi` (context isolation; no Node in the renderer) |
| **Renderer** | Vanilla HTML/CSS/JS; **pdf.js** via `pdfjs-dist` **6.x** (`pdfjs-bridge.mjs`) |
| **PDF service** | Python 3, **pypdf**, **reportlab**; HTTP server **127.0.0.1:8765**; **Windows** package embeds **python-runtime** (`bundle-python/win`) |
| **HTML → PDF** | Electron **printToPDF** (`html-to-pdf.js`), IPC `convert:html-to-pdf` |
| **Page rotation** | pdf.js re-render + `pageRotationsByPage`; export `/Rotate` via `pdf_ops.apply_annotations` |
| **Image → PDF** | ReportLab (`pdf_ops.images_to_pdf`), IPC `convert:images-to-pdf` |
| **Print** | Bake annotations to temp PDF under `editradoc-print/`, then native OS print dialog (`renderer-pdf-print.js`) |
| **Text formatting** | `renderer-text-html.js`, `renderer-text-ctx.js`, `mani-color-picker.js` |
| **Spell check** | nspell + dictionary-fr / dictionary-en / dictionary-es / **dictionary-pt-pt** |
| **Quality** | ESLint 10, Prettier 3, c8, Playwright |
| **Packaging** | electron-builder: **Windows NSIS** is the supported end-user deliverable. macOS `dmg` / Linux `AppImage` targets exist in config and CI can build/test macOS **unsigned** (`--dir`); **no** embedded Python on macOS/Linux and **no** Apple code signing — not a complete consumer install story yet |

---

**Français —** Electron **41.x** (maintenu sur CVE critiques), preload isolé, renderer vanilla + pdf.js **6.x**, service Python local (runtime embarqué **Windows**), conversion HTML sans Python, rotation `/Rotate`, **impression** native, formatage texte, nspell (dicos FR/EN/ES/**pt-PT**), ESLint/Prettier/c8/Playwright. Packaging : **NSIS Windows** = livrable complet ; macOS/Linux = cibles builder / CI, pas encore un installateur utilisateur final (pas de Python embarqué ni signature Apple).

---

## Project layout

```text
EditraDoc/
├── .github/workflows/     # CI + Windows release (EditraDoc-Setup.exe)
├── docs/adr/                # Published ADRs (only docs/ path committed; see .gitignore)
├── public/                  # Static assets (e.g. logo)
├── tests/                   # Test fixtures (e.g. E2E PDFs)
├── package.json             # Root scripts delegate to app/
└── app/
    ├── public/              # Packaged assets
    ├── e2e/                 # Playwright (+ fixtures in e2e/fixtures/html/)
    ├── node-tests/          # Node tests (main/lib, path-guard, html-to-pdf, rotation math)
    ├── python/              # HTTP service, pdf_ops, unittest
    ├── scripts/             # verify-05-dev-assets, bundle-python-embed-win, audit gate, …
    ├── src/
    │   ├── main/            # Electron main (IPC, jobs, spellcheck, html-to-pdf, print)
    │   ├── lib/             # Shared libs (sanitize-html, page-rotate-math, …)
    │   ├── contracts/       # Typed contracts + TICKETS.md
    │   └── renderer/        # UI, viewer, i18n, annotations, conversion, print
    ├── package.json
    ├── playwright.config.js
    └── eslint.config.mjs
```

Start with `docs/adr/README.md` and `app/src/contracts/TICKETS.md`.

---

**Français —** Arborescence ci-dessus ; docs publiées = `docs/adr/` ; tickets = `app/src/contracts/TICKETS.md`.

---

## Internationalization

- **Languages:** `fr`, `en`, `es`, `pt`
- **Source:** `app/src/renderer/renderer-i18n-data.js` (`window.__EDITIFY_I18N`)
- **Persistence:** `localStorage` key `editify:lang`
- **Application:** `renderer-i18n-apply.js`; Options menu and app menu **Options > Language**

---

**Français —** Quatre langues, source `renderer-i18n-data.js`, persistance `editify:lang`, application via `renderer-i18n-apply.js` et menu Options.

---

## Quality and tests

Commands in `app/package.json`:

| Command | Role |
|---------|------|
| `npm run test:verify-assets` | `index.html` / i18n consistency |
| `npm run format` / `format:check` | Prettier |
| `npm run lint` | ESLint |
| `npm run test:node` | Node tests (`scripts/run-node-tests.mjs`, cross-plateforme) |
| `npm run test:coverage` | c8 with thresholds in `package.json` |
| `npm run test:audit` | Allowlist-aware audit gate (`scripts/run-audit-gate.mjs`): fails on **new** high/critical advisories; tracked entries may be listed in `audit-allowlist.json` with ticket + `reviewBy` |
| `npm run test:licenses` | Third-party / PolyForm notices check (warn by default; `--strict` / `EDITRADOC_LICENSE_CHECK=error`) |
| `npm run test:licenses:packaged` | Same checks against `dist/win-unpacked` (needs a Windows build) |
| `npm test` | Python unittest (`python/tests`) |
| `npm run test:spell` | Spell-check smoke |
| `npm run test:html-convert` | HTML→PDF headless (`run-html-to-pdf-convert.cjs`) |
| `npm run test:embedded-python` | Embedded Python smoke (Windows; skipped elsewhere) |
| `npm run test:export-regression` | Python + E2E export / viewer-text / page-rotate |
| `npm run test:rotate-regression` | Rotation math + page-rotate E2E |
| `npm run test:packaged-export` | E2E on `dist/win-unpacked/EditraDoc.exe` (needs build) |
| `npm run e2e` | Full Playwright suite (incl. `app.text-format-regression.spec.js`, html-convert, page-rotate, export, …) |
| `npm run test:all` | Full quality chain |

From repo root: `npm run test` and `npm run e2e` delegate to `app/` via `npm --prefix app`.

---

**Français —** Chaîne qualité : verify-assets, Prettier, ESLint, tests Node (c8), **gate audit** (allowlist), **vérif. licences** (`test:licenses` / packagé), unittest Python, smoke orthographe, E2E Playwright (dont **`app.text-format-regression.spec.js`**, impression, export, rotation…). `npm run test:all` = chaîne complète. Racine du dépôt : scripts relais vers `app/`.

---

## Security and privacy

- **Local processing:** native file dialogs; PDF ops on **127.0.0.1** only (`pdf_service.py`)
- **No mandatory network** for core PDF flow; external URLs (e.g. About links) use `shell.openExternal` with **http/https only**
- **Auditable code** — no absolute security guarantee
- **Main window isolation:** Electron `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`; preload exposes only `window.maniPdfApi`
- **Python service auth:** every POST route requires a process token (health check excepted)
- **PDF open validation:** fail-closed — opening is refused if the local Python validation service is unavailable
- **HTML sanitization:** `sanitize-html.js` uses **DOMPurify** with a strict whitelist for annotation HTML (paste interception before DOM insert)
- **CSP:** Content-Security-Policy in `index.html` (including a tightened `connect-src` that does not allow loopback in the renderer)
- **Path co-location:** export / convert outputs must stay in the same directory as the source file (`path-guard`)
- **Print temps:** baked print files are confined under OS temp `editradoc-print/`
- **Session save size cap:** oversized session JSON is rejected explicitly (no silent truncation)
- **HTML conversion:** isolated Electron window (`sandbox`), blocks non-`file://` requests, 15 s load timeout

---

**Français —** Traitement local sur `127.0.0.1`, pas de réseau imposé pour le cœur métier, code auditable. Fenêtre principale **sandboxée** + isolation de contexte ; service Python avec **token** sur les POST ; validation d’ouverture PDF **fail-closed** ; sanitization HTML annotations via **DOMPurify** + whitelist ; CSP resserrée ; sorties PDF co-localisées ; temps d’impression sous `editradoc-print/` ; plafond de taille session ; conversion HTML en fenêtre isolée.

---

## Use cases

- Fill or complete **PDF forms** without hosting files online
- Work on **sensitive** documents (HR, legal, medical) when policy forbids third-party upload
- Use **offline** for local read and operations (once app is installed)
- Turn a local **HTML report or page** into a shareable PDF without leaving the app

---

**Français —** Formulaires PDF locaux, documents sensibles sans cloud, usage hors ligne, conversion HTML interne en PDF.

---

## What this project demonstrates

- Full **desktop app** design (UI, IPC, auxiliary service, job queue, persistence)
- **Structure:** renderer / main / Python separation, multi-level tests, documented script order (`verify-05-dev-assets.mjs`)
- **i18n** and **spell check** as first-class product requirements
- **Security awareness:** CSP in `index.html`, job validation, **DOMPurify** annotation sanitization, sandboxed main window, Python POST token, fail-closed PDF open, path co-location, print-temp and session-size guards

---

**Français —** Application de bureau complète, architecture modulaire testée, i18n et orthographe intégrés, sensibilité sécurité (CSP, sandbox, token Python, DOMPurify, fail-closed, gardes chemins / impression / session).

---

## Windows install (end users)

No command line needed: single **`.exe`** installer (PDF engine included, no separate Python install).

| Location | When |
|----------|------|
| **`EditraDoc-Setup.exe` at repo root** | After `npm run dist:win` in `app/` (auto-copied by `copy-installer-to-root.mjs`) |
| **GitHub Releases / Actions artifacts** | Download `EditraDoc-Setup.exe` from **Releases** (tag e.g. `v1.1.1`) or artifact **`editify-windows-setup`** |

`EditraDoc-Setup.exe` at root is **gitignored** (large binary). If missing, build locally or download from Releases.

Releases are produced by workflow **Release Windows installer** (`.github/workflows/release-windows.yml`): regression tests include `test:embedded-python` and `test:packaged-export`.

**Release tag convention (mandatory):** Git tags **must** be `vX.Y.Z` (e.g. `v1.1.4`). The workflow only runs on `v*` tags and **requires** both `EditraDoc-Setup.exe` and `latest.json` on the GitHub Release (fail closed). See [ADR-007](docs/adr/007-release-tag-and-update-manifest.md). Do **not** publish a bare semver tag like `1.1.3` or upload the installer alone.

---

**Français —** Installateur **`.exe`** unique, sans Node/Python sur le PC cible. Fichier **`EditraDoc-Setup.exe`** à la racine après `npm run dist:win`, ou téléchargement via **Releases** GitHub (tag `v1.1.1`). Fichier gitignored si build locale. Workflow CI **Release Windows installer** avec tests de régression packagés.

**Convention de tag (obligatoire) :** uniquement `vX.Y.Z` (ex. `v1.1.4`). Le workflow n’accepte que les tags `v*` et exige **exe + `latest.json`** sur la Release (échec sinon). Voir [ADR-007](docs/adr/007-release-tag-and-update-manifest.md).

---

## Development setup

All npm app commands run from **`app/`** (root `package.json` relays some scripts).

### Prerequisites

| Tool | Detail |
|------|--------|
| **Node.js** | **20.x** recommended (CI version); npm included |
| **Python 3** | `python` (Windows) or `python3` (Linux/macOS) on PATH for dev |
| **pip** | `pypdf`, `reportlab` via `python -m pip install -r python/requirements.txt` |

### Clone, install, run dev

```bash
cd app
npm install
python -m pip install -r python/requirements.txt
npm run dev
```

From repo root (after `npm install` in `app/`): `npm run dev` ≡ `npm --prefix app run dev`. `npm start` in `app/` is equivalent to `npm run dev`.

### Build unpacked (no installer)

```bash
cd app
npm run build
```

Produces `app/dist/win-unpacked` on Windows for testing without NSIS.

### Windows installer (maintainers / CI)

On **Windows x64** with **PowerShell** and network (first-time embeddable Python download):

```bash
cd app
npm install
npm run dist:win
```

NSIS installer in `app/dist/`, copied to repo root as **`EditraDoc-Setup.exe`**. From root: `npm run dist:win`.

Other platforms (`npm run dist`) currently rely on **system Python**; only **Windows** bundles Python via `bundle-python-win`.

### Command reference

| Goal | Where | Command |
|------|-------|---------|
| Development | `app/` | `npm run dev` |
| Node deps | `app/` | `npm install` |
| Python deps (dev) | `app/` | `python -m pip install -r python/requirements.txt` |
| Unpacked artifact | `app/` | `npm run build` |
| Package (build OS) | `app/` | `npm run dist` |
| Windows installer + embedded Python | `app/` | `npm run dist:win` |
| Windows Python bundle only | `app/` | `npm run bundle:python-win` |

---

**Français —** Prérequis : Node 20.x, Python 3 + pip (`pypdf`, `reportlab`). Dev : `cd app && npm install && npm run dev`. Build : `npm run build` (décompressé), `npm run dist:win` (installateur NSIS + Python embarqué Windows). Commandes depuis `app/` ou relais racine.

---

## Contributing

- Run `npm run test:all` in `app/` before proposing a merge
- Do not commit secrets; follow ESLint/Prettier conventions
- Changes to `index.html` script order or i18n keys must stay aligned with `verify-05-dev-assets.mjs`
- Significant architecture or security choices: document via ADR under `docs/adr/` when appropriate

---

**Français —** Avant fusion : `npm run test:all` dans `app/`. Pas de secrets en commit. Aligner `index.html` / i18n avec `verify-05-dev-assets.mjs`. Décisions d’architecture / sécurité notables : ADR dans `docs/adr/` si pertinent.

---

## License / Licence

### English

EditraDoc is **source-available** software: the repository is public and auditable.

- **EditraDoc-owned code** (code for which EditraDoc / its author holds the rights) is distributed under the **PolyForm Perimeter License 1.0.1**. See `LICENSE` and the PolyForm `Required Notice` in `NOTICE`.
- PolyForm Perimeter permits use, modification, and redistribution under its terms. It includes a restriction on using the software to develop or provide a competing product (see the Noncompete / Competition sections of `LICENSE`).
- **PolyForm Perimeter is not presented here as an OSI “Open Source” license.**
- **Third-party components** (dictionaries, DOMPurify, PDF.js, Electron/Chromium, embedded Python and its libraries, etc.) remain under **their respective licenses**. PolyForm does **not** relicense those components.
- See `THIRD-PARTY-NOTICES.txt` and the `licenses/` directory for redistributed third-party notices and elected dual-license options.

### Français

EditraDoc est un logiciel au **code source public et auditable** (*source-available*).

- Le **code propre à EditraDoc** (celui dont EditraDoc / son auteur détient les droits) est distribué sous la **PolyForm Perimeter License 1.0.1**. Voir `LICENSE` et la `Required Notice` PolyForm dans `NOTICE`.
- PolyForm Perimeter autorise notamment l’usage, la modification et la redistribution selon ses conditions. Elle comporte notamment une restriction concernant l’utilisation visant à développer ou fournir un produit concurrent (sections Noncompete / Competition de `LICENSE`).
- **PolyForm Perimeter n’est pas présentée ici comme une licence « Open Source » OSI.**
- Les **composants tiers** (dictionnaires, DOMPurify, PDF.js, Electron/Chromium, Python embarqué et ses bibliothèques, etc.) restent sous **leurs licences respectives**. PolyForm **ne remplace pas** ces licences.
- Voir `THIRD-PARTY-NOTICES.txt` et le répertoire `licenses/` pour les notices des composants redistribués et les options de double licence retenues.

/**
 * Vérifie la présence et la cohérence des notices légales EditraDoc.
 *
 * Mode par défaut : signalement (warning) — exit 0 même en cas d'écart.
 * Mode strict : EDITRADOC_LICENSE_CHECK=error ou --strict → exit 1 si écart.
 *
 * Checks dépôt (légers, toujours) :
 *   - LICENSE présent + SHA-256 = texte officiel PolyForm Perimeter 1.0.1
 *   - NOTICE présent
 *   - THIRD-PARTY-NOTICES.txt présent
 *   - licences requises sous licenses/
 *   - dictionary-pt-br absent de package.json / package-lock.json
 *
 * Checks packagés (lourds, opt-in) : --packaged ou EDITRADOC_LICENSE_CHECK_PACKAGED=1
 *   - LICENSE / NOTICE / THIRD-PARTY-NOTICES / licenses/ dans win-unpacked
 *   - LICENSE.electron.txt, LICENSES.chromium.html
 *   - resources/python-runtime/LICENSE.txt
 *
 * Usage :
 *   node scripts/verify-third-party-licenses.mjs
 *   node scripts/verify-third-party-licenses.mjs --strict
 *   node scripts/verify-third-party-licenses.mjs --packaged
 *   node scripts/verify-third-party-licenses.mjs --packaged --strict
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(__dirname, "..");
const repoRoot = path.join(appRoot, "..");

/** SHA-256 du texte officiel PolyForm Perimeter 1.0.1 (.txt site + GitHub 1.0.0). */
const POLYFORM_PERIMETER_1_0_1_SHA256 =
  "5c7a5ccd847fcc285dda039e511ba013693fe979dfc5faee47f6fb59c7add337";

const REQUIRED_LICENSE_FILES = [
  "Apache-2.0.txt",
  "MPL-1.1.txt",
  "MPL-2.0.txt",
  "dictionary-en-NOTICE.txt",
  "dictionary-es-NOTICE.txt",
  "dictionary-fr-NOTICE.txt",
  "dictionary-pt-pt-NOTICE.txt"
];

const args = new Set(process.argv.slice(2));
const strict =
  args.has("--strict") ||
  String(process.env.EDITRADOC_LICENSE_CHECK || "").toLowerCase() === "error";
const checkPackaged =
  args.has("--packaged") ||
  String(process.env.EDITRADOC_LICENSE_CHECK_PACKAGED || "") === "1" ||
  String(process.env.EDITRADOC_LICENSE_CHECK_PACKAGED || "").toLowerCase() === "true";

const packagedRoot =
  process.env.EDITRADOC_PACKAGED_DIR || path.join(appRoot, "dist", "win-unpacked");

/** @type {string[]} */
const issues = [];

function note(msg) {
  issues.push(msg);
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function checkRepo() {
  const licensePath = path.join(repoRoot, "LICENSE");
  if (!fs.existsSync(licensePath)) {
    note("LICENSE manquant à la racine du dépôt");
  } else {
    const hash = sha256File(licensePath);
    if (hash !== POLYFORM_PERIMETER_1_0_1_SHA256) {
      note(
        `LICENSE SHA-256 divergente du texte officiel PolyForm Perimeter 1.0.1 (attendu ${POLYFORM_PERIMETER_1_0_1_SHA256}, obtenu ${hash})`
      );
    }
  }

  if (!fs.existsSync(path.join(repoRoot, "NOTICE"))) {
    note("NOTICE manquant à la racine du dépôt");
  }

  if (!fs.existsSync(path.join(repoRoot, "THIRD-PARTY-NOTICES.txt"))) {
    note("THIRD-PARTY-NOTICES.txt manquant à la racine du dépôt");
  }

  const licensesDir = path.join(repoRoot, "licenses");
  if (!fs.existsSync(licensesDir)) {
    note("dossier licenses/ manquant à la racine du dépôt");
  } else {
    for (const name of REQUIRED_LICENSE_FILES) {
      if (!fs.existsSync(path.join(licensesDir, name))) {
        note(`licence requise absente : licenses/${name}`);
      }
    }
  }

  const pkgJson = path.join(appRoot, "package.json");
  const lockJson = path.join(appRoot, "package-lock.json");
  for (const file of [pkgJson, lockJson]) {
    if (!fs.existsSync(file)) {
      note(
        `fichier introuvable pour anti-régression dictionary-pt-br : ${path.relative(repoRoot, file)}`
      );
      continue;
    }
    const text = fs.readFileSync(file, "utf8");
    if (text.includes("dictionary-pt-br")) {
      note(`dictionary-pt-br réapparait dans ${path.relative(repoRoot, file)}`);
    }
  }
}

function checkPackagedTree() {
  if (!fs.existsSync(packagedRoot)) {
    note(
      `build packagé introuvable (${path.relative(repoRoot, packagedRoot) || packagedRoot}) — lancer dist:win / build avant --packaged`
    );
    return;
  }

  const requiredAtRoot = [
    "LICENSE",
    "NOTICE",
    "THIRD-PARTY-NOTICES.txt",
    "LICENSE.electron.txt",
    "LICENSES.chromium.html"
  ];
  for (const name of requiredAtRoot) {
    const p = path.join(packagedRoot, name);
    if (!fs.existsSync(p)) {
      note(`packagé manquant : ${name} (sous ${path.relative(repoRoot, packagedRoot)})`);
    }
  }

  const packLicense = path.join(packagedRoot, "LICENSE");
  if (fs.existsSync(packLicense)) {
    const hash = sha256File(packLicense);
    if (hash !== POLYFORM_PERIMETER_1_0_1_SHA256) {
      note(`packagé LICENSE SHA-256 divergente (obtenu ${hash})`);
    }
  }

  const licensesDir = path.join(packagedRoot, "licenses");
  if (!fs.existsSync(licensesDir)) {
    note("packagé manquant : licenses/");
  } else {
    for (const name of REQUIRED_LICENSE_FILES) {
      if (!fs.existsSync(path.join(licensesDir, name))) {
        note(`packagé manquant : licenses/${name}`);
      }
    }
  }

  const pyLicense = path.join(packagedRoot, "resources", "python-runtime", "LICENSE.txt");
  if (!fs.existsSync(pyLicense)) {
    note("packagé manquant : resources/python-runtime/LICENSE.txt");
  }
}

checkRepo();
if (checkPackaged) {
  checkPackagedTree();
}

const mode = strict ? "strict" : "warn";
const prefix = "[verify-third-party-licenses]";

if (issues.length === 0) {
  console.log(`${prefix} OK (mode=${mode}${checkPackaged ? ", packaged" : ""})`);
  process.exit(0);
}

for (const msg of issues) {
  if (strict) {
    console.error(`${prefix} ERROR: ${msg}`);
  } else {
    console.warn(`${prefix} WARNING: ${msg}`);
  }
}

console.warn(
  `${prefix} ${issues.length} écart(s) — mode=${mode}` +
    (strict ? "" : " (non bloquant ; passer --strict ou EDITRADOC_LICENSE_CHECK=error pour fail)")
);

process.exit(strict ? 1 : 0);

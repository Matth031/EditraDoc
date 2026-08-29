#!/usr/bin/env node
/**
 * Inspection post-build d'un package .appx (manifeste, Python, licences).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateAppxManifestXml } from "./validate-appx-manifest.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(__dirname, "..");
const identityPath = path.join(appRoot, "build-resources", "store-identity.json");

const LICENSE_CHECKS = [
  { label: "LICENSE", patterns: [/(^|\/)LICENSE$/i] },
  { label: "NOTICE", patterns: [/(^|\/)NOTICE$/i] },
  { label: "THIRD-PARTY-NOTICES.txt", patterns: [/(^|\/)THIRD-PARTY-NOTICES\.txt$/i] },
  { label: "licenses/", patterns: [/(^|\/)licenses[/\\]/i] },
  { label: "LICENSE.electron.txt", patterns: [/LICENSE\.electron\.txt$/i] },
  { label: "LICENSES.chromium.html", patterns: [/LICENSES\.chromium\.html$/i] },
  { label: "python-runtime/LICENSE.txt", patterns: [/python-runtime[/\\]LICENSE\.txt$/i] }
];

const REQUIRED_LICENSE_FILES = [
  "dictionary-en-NOTICE.txt",
  "dictionary-es-NOTICE.txt",
  "dictionary-fr-NOTICE.txt",
  "dictionary-pt-pt-NOTICE.txt"
];

/**
 * @param {string} appxPath
 */
export function extractAppxToDir(appxPath) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "editradoc-appx-inspect-"));
  const zipPath = path.join(tempRoot, "package.zip");
  const extractDir = path.join(tempRoot, "extracted");
  fs.copyFileSync(appxPath, zipPath);
  fs.mkdirSync(extractDir, { recursive: true });
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
    ],
    { stdio: "pipe" }
  );
  return { tempRoot, extractDir };
}

/**
 * @param {string} root
 * @returns {string[]}
 */
function listAllFiles(root) {
  /** @type {string[]} */
  const out = [];
  if (!fs.existsSync(root)) return out;
  const walk = (dir, prefix = "") => {
    for (const name of fs.readdirSync(dir)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full, rel);
      else out.push(rel.replace(/\\/g, "/"));
    }
  };
  walk(root);
  return out;
}

/**
 * @param {string} asarPath
 * @returns {string[]}
 */
function readAsarList(asarPath) {
  if (!fs.existsSync(asarPath)) return [];
  try {
    const text = execFileSync(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["--yes", "@electron/asar", "list", asarPath],
      {
        cwd: appRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32"
      }
    );
    return text.split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * @param {string} extractDir
 * @param {string} appxPath
 * @returns {string[]}
 */
function listAsarEntries(extractDir, appxPath) {
  const winUnpackedAsar = path.join(
    path.dirname(appxPath),
    "win-unpacked",
    "resources",
    "app.asar"
  );
  if (fs.existsSync(winUnpackedAsar)) {
    return readAsarList(winUnpackedAsar);
  }
  const candidates = listAllFiles(extractDir).filter((f) => f.toLowerCase().endsWith(".asar"));
  const asarRel = candidates.find((f) => /\/resources\/app\.asar$/i.test(f)) || candidates[0];
  if (!asarRel) return [];
  return readAsarList(path.join(extractDir, ...asarRel.split("/")));
}

/**
 * @param {string[]} files
 * @param {RegExp} re
 */
function findByPattern(files, re) {
  return files.filter((f) => re.test(f));
}

/**
 * @param {string} appxPath
 */
export function inspectAppxPackage(appxPath) {
  const expected = JSON.parse(fs.readFileSync(identityPath, "utf8"));
  const { tempRoot, extractDir } = extractAppxToDir(appxPath);
  const manifestPath = path.join(extractDir, "AppxManifest.xml");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AppxManifest.xml introuvable dans ${appxPath}`);
  }
  const manifestXml = fs.readFileSync(manifestPath, "utf8");
  const manifest = validateAppxManifestXml(manifestXml, expected);

  const files = listAllFiles(extractDir);
  const asarEntries = listAsarEntries(extractDir, appxPath);
  const unpackedDirs = findByPattern(files, /app\.asar\.unpacked[/\\]/i);
  const allPaths = [
    ...files,
    ...asarEntries.map((e) => `asar:${e.replace(/^\//, "")}`),
    ...unpackedDirs
  ];

  const licenses = {};
  for (const check of LICENSE_CHECKS) {
    licenses[check.label] = allPaths.some((f) => check.patterns.some((p) => p.test(f)));
  }

  const licenseFiles = {};
  for (const name of REQUIRED_LICENSE_FILES) {
    licenseFiles[name] = allPaths.some((f) => new RegExp(`licenses[/\\\\]${name}$`, "i").test(f));
  }

  const python = {
    pythonExe: findByPattern(files, /python-runtime[/\\]python\.exe$/i),
    pythonLicense: findByPattern(files, /python-runtime[/\\]LICENSE\.txt$/i),
    pdfService: findByPattern(allPaths, /python[/\\]pdf_service\.py$/i),
    pdfOps: findByPattern(allPaths, /python[/\\]pdf_ops\.py$/i)
  };

  const dompurify = findByPattern(allPaths, /dompurify/i);
  const pdfjs = findByPattern(allPaths, /pdfjs-dist/i);
  const dicts = {
    en: findByPattern(allPaths, /dictionary-en/i),
    fr: findByPattern(allPaths, /dictionary-fr/i),
    es: findByPattern(allPaths, /dictionary-es/i),
    pt: findByPattern(allPaths, /dictionary-pt/i)
  };

  try {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  } catch {
    /* intentional: best-effort temp cleanup after appx inspection */
  }

  return {
    appxPath,
    sizeBytes: fs.statSync(appxPath).size,
    manifest,
    licenses,
    licenseFiles,
    python,
    dompurify: dompurify.slice(0, 5),
    pdfjs: pdfjs.slice(0, 5),
    dicts,
    fileCount: files.length,
    asarEntryCount: asarEntries.length
  };
}

const isCli =
  process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isCli) {
  const appx = process.argv[2];
  if (!appx) {
    console.error("Usage: node scripts/inspect-appx-package.mjs <path/to/package.appx>");
    process.exit(1);
  }
  const report = inspectAppxPackage(path.resolve(appx));
  console.log(JSON.stringify(report, null, 2));
  const licenseMissing = Object.entries(report.licenses)
    .filter(([, ok]) => !ok)
    .map(([k]) => k);
  const ok =
    report.manifest.ok && licenseMissing.length === 0 && report.python.pythonExe.length > 0;
  process.exit(ok ? 0 : 1);
}

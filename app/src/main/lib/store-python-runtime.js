/**
 * Runtime Python embarqué — copie vers userData pour Microsoft Store (AppX).
 * WindowsApps bloque l'exécution de python.exe depuis le package ; les scripts
 * restent dans app.asar.unpacked (chemins relatifs vers src/contracts/schemas).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { app } = require("electron");
const { isMicrosoftStoreBuild } = require("../../lib/distribution-channel");

const MARKER_FILE = ".bundled-version";

/**
 * Empreinte SHA-256 du runtime packagé (python.exe + python311.dll si présent).
 * @param {string} bundledRuntimeDir
 * @returns {string}
 */
function computeRuntimeFingerprint(bundledRuntimeDir) {
  const pythonExe = path.join(bundledRuntimeDir, "python.exe");
  if (!fs.existsSync(pythonExe)) {
    throw new Error(`python.exe introuvable dans ${bundledRuntimeDir}`);
  }
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(pythonExe));
  const dll = path.join(bundledRuntimeDir, "python311.dll");
  if (fs.existsSync(dll)) {
    h.update(fs.readFileSync(dll));
  }
  return h.digest("hex");
}

/**
 * @param {string} appVersion
 * @param {string} fingerprint
 */
function formatRuntimeMarker(appVersion, fingerprint) {
  return `${appVersion}\n${fingerprint}`;
}

/**
 * @param {string} content
 * @returns {{ appVersion: string, fingerprint: string }}
 */
function parseRuntimeMarker(content) {
  const lines = String(content || "")
    .trim()
    .split(/\r?\n/);
  if (lines.length >= 2) {
    return { appVersion: lines[0], fingerprint: lines[1] };
  }
  return { appVersion: lines[0] || "", fingerprint: "" };
}

/**
 * @param {string} bundledRuntimeDir
 * @param {string} userRuntimeDir
 * @param {string} appVersion
 */
function runtimeMarkerMatches(bundledRuntimeDir, userRuntimeDir, appVersion) {
  const userPython = path.join(userRuntimeDir, "python.exe");
  const markerPath = path.join(userRuntimeDir, MARKER_FILE);
  if (!fs.existsSync(userPython) || !fs.existsSync(markerPath)) return false;
  try {
    const expected = formatRuntimeMarker(appVersion, computeRuntimeFingerprint(bundledRuntimeDir));
    return fs.readFileSync(markerPath, "utf8").trim() === expected.trim();
  } catch {
    return false;
  }
}

/**
 * Copie atomique : staging → rename. Jamais de téléchargement réseau.
 * @param {string} bundledRuntimeDir
 * @param {string} userRuntimeDir
 * @param {string} appVersion
 */
function materializeStorePythonRuntime(bundledRuntimeDir, userRuntimeDir, appVersion) {
  const userPython = path.join(userRuntimeDir, "python.exe");
  if (runtimeMarkerMatches(bundledRuntimeDir, userRuntimeDir, appVersion)) {
    return userPython;
  }

  const fingerprint = computeRuntimeFingerprint(bundledRuntimeDir);
  const markerValue = formatRuntimeMarker(appVersion, fingerprint);
  const parent = path.dirname(userRuntimeDir);
  const staging = path.join(parent, `.python-runtime-staging-${process.pid}-${Date.now()}`);

  fs.rmSync(staging, { recursive: true, force: true });
  fs.cpSync(bundledRuntimeDir, staging, { recursive: true });

  if (!fs.existsSync(path.join(staging, "python.exe"))) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw new Error("Runtime Python incomplet après copie (python.exe absent)");
  }

  fs.writeFileSync(path.join(staging, MARKER_FILE), markerValue, "utf8");

  const backup = `${userRuntimeDir}.old-${process.pid}`;
  if (fs.existsSync(userRuntimeDir)) {
    try {
      fs.renameSync(userRuntimeDir, backup);
    } catch {
      fs.rmSync(userRuntimeDir, { recursive: true, force: true });
    }
  }

  fs.renameSync(staging, userRuntimeDir);

  try {
    fs.rmSync(backup, { recursive: true, force: true });
  } catch {
    /* intentional: best-effort removal of superseded runtime backup */
  }

  return userPython;
}

/**
 * Résout python.exe embarqué (NSIS : resourcesPath ; Store : copie userData).
 * @returns {string | null}
 */
function resolveEmbeddedPythonExe() {
  if (!app.isPackaged || process.platform !== "win32") return null;
  const bundledRuntimeDir = path.join(process.resourcesPath, "python-runtime");
  const bundledPython = path.join(bundledRuntimeDir, "python.exe");
  if (!fs.existsSync(bundledPython)) return null;
  if (!isMicrosoftStoreBuild()) return bundledPython;
  const userRuntimeDir = path.join(app.getPath("userData"), "python-runtime");
  return materializeStorePythonRuntime(bundledRuntimeDir, userRuntimeDir, app.getVersion());
}

module.exports = {
  MARKER_FILE,
  computeRuntimeFingerprint,
  formatRuntimeMarker,
  parseRuntimeMarker,
  runtimeMarkerMatches,
  materializeStorePythonRuntime,
  resolveEmbeddedPythonExe
};

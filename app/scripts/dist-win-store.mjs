#!/usr/bin/env node
/**
 * Build Microsoft Store AppX (séparé de dist:win NSIS).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectAppxPackage } from "./inspect-appx-package.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(__dirname, "..");
const repoRoot = path.join(appRoot, "..");
const distStoreDir = path.join(appRoot, "dist-store");
const identityPath = path.join(appRoot, "build-resources", "store-identity.json");
const storeConfigPath = path.join(appRoot, "electron-builder.store.yml");

function fail(msg) {
  console.error(`[dist-win-store] ${msg}`);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd ?? appRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...opts.env }
  });
  if (r.status !== 0) {
    fail(`${cmd} ${args.join(" ")} (exit ${r.status ?? "signal"})`);
  }
}

function npmRun(script) {
  run("npm", ["run", script], { cwd: appRoot });
}

function findLatestAppx(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".appx"))
    .map((f) => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return files[0]?.f ? path.join(dir, files[0].f) : null;
}

if (process.platform !== "win32") {
  fail("dist:win-store requiert Windows (AppX + Python embarqué).");
}

if (!fs.existsSync(storeConfigPath)) {
  fail(`Config Store introuvable : ${storeConfigPath}`);
}

if (!fs.existsSync(identityPath)) {
  fail(`Identité Store introuvable : ${identityPath}`);
}

console.log("[dist-win-store] Préparation (build-info, icône, Python embarqué)…");
npmRun("prepare:win-icon");
run("node", ["scripts/write-build-info.mjs"], { cwd: appRoot });
npmRun("bundle:python-win");

console.log("[dist-win-store] electron-builder --win appx (sortie dist-store/)…");
run("npx", ["electron-builder", "--win", "appx", "--config", "electron-builder.store.yml"], {
  cwd: appRoot
});

const appxPath = findLatestAppx(distStoreDir);
if (!appxPath) {
  fail(`Aucun fichier .appx dans ${path.relative(repoRoot, distStoreDir)}`);
}

console.log(`[dist-win-store] Package : ${path.relative(repoRoot, appxPath)}`);
const report = inspectAppxPackage(appxPath);

console.log("[dist-win-store] AppxManifest.xml (package final)");
for (const [k, v] of Object.entries(report.manifest.fields)) {
  console.log(`  ${k}=${v ?? ""}`);
}

if (!report.manifest.ok) {
  fail(`Validation manifeste échouée:\n  - ${report.manifest.errors.join("\n  - ")}`);
}

const licenseMissing = Object.entries(report.licenses)
  .filter(([, ok]) => !ok)
  .map(([k]) => k);
if (licenseMissing.length) {
  fail(`Licences/notices manquantes dans le package: ${licenseMissing.join(", ")}`);
}

const licenseFileMissing = Object.entries(report.licenseFiles || {})
  .filter(([, ok]) => !ok)
  .map(([k]) => k);
if (licenseFileMissing.length) {
  fail(`Fichiers licenses/ manquants: ${licenseFileMissing.join(", ")}`);
}

if (!report.python.pythonExe.length) {
  fail("Runtime Python embarqué introuvable dans le package (python-runtime/python.exe)");
}

console.log(
  "[dist-win-store] Inspection OK — uploader via Partner Center (Store ID 9MZD3XNCR7N4)."
);
console.log(`[dist-win-store] Taille: ${(report.sizeBytes / (1024 * 1024)).toFixed(2)} MiB`);

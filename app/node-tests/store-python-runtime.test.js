/**
 * Tests logique runtime Python materialisé (Microsoft Store).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const {
  MARKER_FILE,
  computeRuntimeFingerprint,
  formatRuntimeMarker,
  parseRuntimeMarker,
  materializeStorePythonRuntime
} = require("../src/main/lib/store-python-runtime");

test("computeRuntimeFingerprint change quand python.exe change", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "editradoc-fp-"));
  const bundled = path.join(tmp, "bundled");
  fs.mkdirSync(bundled, { recursive: true });
  fs.writeFileSync(path.join(bundled, "python.exe"), "a", "utf8");
  const fp1 = computeRuntimeFingerprint(bundled);
  fs.writeFileSync(path.join(bundled, "python.exe"), "b", "utf8");
  const fp2 = computeRuntimeFingerprint(bundled);
  assert.notEqual(fp1, fp2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("parseRuntimeMarker lit version et empreinte", () => {
  const parsed = parseRuntimeMarker("1.1.5\nabc123");
  assert.equal(parsed.appVersion, "1.1.5");
  assert.equal(parsed.fingerprint, "abc123");
});

test("materializeStorePythonRuntime copie atomiquement et réutilise si inchangé", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "editradoc-store-py-"));
  const bundled = path.join(tmp, "bundled");
  const user = path.join(tmp, "user");
  fs.mkdirSync(bundled, { recursive: true });
  fs.writeFileSync(path.join(bundled, "python.exe"), "stub", "utf8");

  const first = materializeStorePythonRuntime(bundled, user, "1.1.5");
  assert.equal(first, path.join(user, "python.exe"));
  const marker = fs.readFileSync(path.join(user, MARKER_FILE), "utf8");
  const fp = computeRuntimeFingerprint(bundled);
  assert.equal(marker.trim(), formatRuntimeMarker("1.1.5", fp).trim());

  const mtimeBefore = fs.statSync(path.join(user, "python.exe")).mtimeMs;
  const second = materializeStorePythonRuntime(bundled, user, "1.1.5");
  assert.equal(second, path.join(user, "python.exe"));
  assert.equal(fs.readFileSync(path.join(user, "python.exe"), "utf8"), "stub");
  assert.equal(fs.statSync(path.join(user, "python.exe")).mtimeMs, mtimeBefore);

  fs.writeFileSync(path.join(bundled, "python.exe"), "stub2", "utf8");
  const third = materializeStorePythonRuntime(bundled, user, "1.1.5");
  assert.equal(third, path.join(user, "python.exe"));
  assert.equal(fs.readFileSync(path.join(user, "python.exe"), "utf8"), "stub2");

  fs.rmSync(tmp, { recursive: true, force: true });
});

test("materializeStorePythonRuntime recopie quand la version applicative change", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "editradoc-store-py-ver-"));
  const bundled = path.join(tmp, "bundled");
  const user = path.join(tmp, "user");
  fs.mkdirSync(bundled, { recursive: true });
  fs.writeFileSync(path.join(bundled, "python.exe"), "v1", "utf8");

  materializeStorePythonRuntime(bundled, user, "1.1.5");
  materializeStorePythonRuntime(bundled, user, "1.1.6");
  const marker = parseRuntimeMarker(fs.readFileSync(path.join(user, MARKER_FILE), "utf8"));
  assert.equal(marker.appVersion, "1.1.6");

  fs.rmSync(tmp, { recursive: true, force: true });
});

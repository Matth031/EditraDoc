/**
 * Instance unique : verrou ignoré en E2E / attach externe, refus si déjà détenu, focus fenêtre.
 */
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  shouldEnforceSingleInstance,
  acquireSingleInstanceLock,
  focusExistingWindow
} = require("../src/main/lib/single-instance");

describe("shouldEnforceSingleInstance", () => {
  test("actif par défaut", () => {
    assert.equal(shouldEnforceSingleInstance({}), true);
  });
  test("désactivé en E2E", () => {
    assert.equal(shouldEnforceSingleInstance({ MANI_PDF_E2E: "1" }), false);
  });
  test("désactivé en attach externe", () => {
    assert.equal(shouldEnforceSingleInstance({ MANI_PDF_PYTHON_EXTERNAL: "1" }), false);
  });
});

describe("acquireSingleInstanceLock", () => {
  test("retourne le résultat du verrou Electron", () => {
    assert.equal(acquireSingleInstanceLock({ requestSingleInstanceLock: () => true }, {}), true);
    assert.equal(acquireSingleInstanceLock({ requestSingleInstanceLock: () => false }, {}), false);
  });
  test("n'appelle pas le verrou en E2E", () => {
    let called = false;
    const app = {
      requestSingleInstanceLock: () => {
        called = true;
        return false;
      }
    };
    assert.equal(acquireSingleInstanceLock(app, { MANI_PDF_E2E: "1" }), true);
    assert.equal(called, false);
  });
});

describe("focusExistingWindow", () => {
  test("restaure puis focus si réduite", () => {
    const calls = [];
    focusExistingWindow({
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: () => calls.push("restore"),
      show: () => calls.push("show"),
      focus: () => calls.push("focus")
    });
    assert.deepEqual(calls, ["restore", "show", "focus"]);
  });
  test("sans effet si fenêtre nulle ou détruite", () => {
    assert.doesNotThrow(() => focusExistingWindow(null));
    assert.doesNotThrow(() => focusExistingWindow({ isDestroyed: () => true }));
  });
});

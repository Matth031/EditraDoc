/**
 * Fenêtres « Ouvrir » : retrouver le dernier dossier (Electron >= 43 ne le mémorise plus).
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createOpenDirectoryMemory } = require("../src/main/lib/open-directory");

const dirA = path.resolve("dossier-a");
const dirB = path.resolve("dossier-b");

test("sans historique : aucune option imposée", () => {
  const memory = createOpenDirectoryMemory({ getRecentPaths: () => [] });
  assert.deepEqual(memory.dialogOptions(), {});
});

test("après redémarrage : dossier du premier PDF récent encore existant", () => {
  const memory = createOpenDirectoryMemory({
    getRecentPaths: () => [path.join(dirA, "a.pdf"), path.join(dirB, "b.pdf")],
    directoryExists: (dir) => dir === dirB
  });
  assert.deepEqual(memory.dialogOptions(), { defaultPath: dirB });
});

test("le dernier fichier choisi est prioritaire", () => {
  const memory = createOpenDirectoryMemory({
    getRecentPaths: () => [path.join(dirA, "a.pdf")],
    directoryExists: () => true
  });
  memory.remember(path.join(dirB, "image.png"));
  assert.deepEqual(memory.dialogOptions(), { defaultPath: dirB });
});

test("dossier réel du disque reconnu, dossier absent ignoré", () => {
  const memory = createOpenDirectoryMemory({ getRecentPaths: () => [__filename] });
  memory.remember(path.join(dirA, "absent.pdf"));
  assert.deepEqual(memory.dialogOptions(), { defaultPath: __dirname });
});

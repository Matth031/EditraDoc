/**
 * Correcteur dans un worker : réponses correctes sans bloquer le fil appelant.
 */
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { createSpellcheckClient } = require("../src/main/spellcheck-client");

const client = createSpellcheckClient();
after(() => client.dispose());

test("analyze puis suggest en fr-FR", async () => {
  assert.deepEqual(await client.warm(["fr-FR"]), [true]);
  const res = await client.analyze({ lang: "fr-FR", text: "je suis trste", personalWords: [] });
  assert.equal(res.ok, true);
  assert.deepEqual(
    res.errors.map((e) => e.word),
    ["trste"]
  );
  const sug = await client.suggest({ lang: "fr-FR", word: "trste", personalWords: [] });
  assert.ok(sug.suggestions.includes("triste"));
});

test("le fil appelant reste libre pendant le chargement et les suggestions", async () => {
  await client.invalidate();
  let worst = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    worst = Math.max(worst, Date.now() - last);
    last = Date.now();
  }, 20);
  try {
    // Rechargement du dictionnaire puis nom propre : plusieurs secondes de calcul.
    await client.suggest({ lang: "fr-FR", word: "Salengro", personalWords: [] });
  } finally {
    clearInterval(timer);
  }
  assert.ok(worst < 500, `fil appelant bloqué ${worst} ms`);
});

test("dispose rejette les demandes en cours, puis un nouveau worker reprend", async () => {
  const pending = client.suggest({ lang: "fr-FR", word: "Molinier", personalWords: [] });
  const rejected = assert.rejects(pending, /arrêté/);
  await client.dispose();
  await rejected;
  assert.deepEqual(await client.warm(["en-US"]), [true]);
});

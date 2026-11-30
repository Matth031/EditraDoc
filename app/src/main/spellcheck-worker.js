/**
 * Fil d'exécution du correcteur : reçoit les demandes de `spellcheck-client.js`.
 */
const { parentPort } = require("node:worker_threads");
const service = require("./spellcheck-service");

service.setLogger((scope, message, data) =>
  parentPort.postMessage({ log: [scope, message, data] })
);

const handlers = {
  async warm({ langs }) {
    const results = await service.warmLanguages(langs);
    return results.map((spell) => spell != null);
  },

  async analyze({ lang, text, personalWords, diag: wantDiag }) {
    const diag = wantDiag
      ? { textLen: text.length, lang, spellWasLoadedBefore: service.isSpellLoaded(lang) }
      : null;
    const loadStart = performance.now();
    const spell = await service.getSpell(lang);
    if (diag) {
      diag.getSpellMs = performance.now() - loadStart;
      diag.spellLoadedAfter = service.isSpellLoaded(lang);
    }
    if (!spell) return { ok: false, errors: [], reason: "no-dict", ...(diag && { _diag: diag }) };
    service.mergePersonalWords(spell, personalWords);
    const analyzeStart = performance.now();
    const errors = service.findMisspellings(spell, text, diag);
    if (diag) {
      diag.findMisspellingsMs = performance.now() - analyzeStart;
      diag.errorCount = errors.length;
    }
    return { ok: true, errors, ...(diag && { _diag: diag }) };
  },

  async suggest({ lang, word, personalWords }) {
    const spell = await service.getSpell(lang);
    if (!spell) return { ok: false, suggestions: [], reason: "no-dict" };
    service.mergePersonalWords(spell, personalWords);
    return { ok: true, suggestions: service.suggestWord(spell, lang, word) };
  },

  async invalidate() {
    service.invalidateAll();
    return true;
  }
};

parentPort.on("message", async ({ id, op, payload }) => {
  try {
    parentPort.postMessage({ id, result: await handlers[op](payload || {}) });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error?.message || error) });
  }
});

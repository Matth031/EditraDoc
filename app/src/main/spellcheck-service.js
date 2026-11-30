/**
 * Correcteur orthographique (nspell + dictionnaires Hunspell npm).
 * Calculs synchrones et coûteux : exécuté dans `spellcheck-worker.js`, jamais dans le processus
 * principal. Aucune dépendance à Electron.
 * Les paquets dictionary-* v3+ sont en ESM (export default { aff, dic }) : plus de require() ni de callback.
 */
const nspell = require("nspell");
const { normalizePtPtForNspell } = require("../lib/spellcheck-pt-pt-normalize");

/** @type {Map<string, Promise<import('nspell')|null>>} */
const cache = new Map();

/** Suggestions déjà calculées, par langue puis par mot. */
const suggestionCache = new Map();
const MAX_CACHED_SUGGESTIONS = 2000;

/** @type {(scope: string, message: string, data?: unknown) => void} */
let log = () => {};

/** @param {(scope: string, message: string, data?: unknown) => void} next */
function setLogger(next) {
  log = next;
}

/** Langues dont le dictionnaire nspell est déjà résolu (instrumentation diag). */
const loadedLangKeys = new Set();

function invalidateAll() {
  cache.clear();
  loadedLangKeys.clear();
  suggestionCache.clear();
}

function isSpellLoaded(langKey) {
  return loadedLangKeys.has(langKey);
}

/**
 * @param {string} langKey ex. fr-FR
 * @returns {Promise<{ aff: Uint8Array, dic: Uint8Array }|null>}
 */
async function importDictionary(langKey) {
  try {
    if (langKey === "fr-FR") {
      const m = await import("dictionary-fr");
      return m.default;
    }
    if (langKey === "en-US") {
      const m = await import("dictionary-en");
      return m.default;
    }
    if (langKey === "es-ES") {
      const m = await import("dictionary-es");
      return m.default;
    }
    if (langKey === "pt-PT") {
      const m = await import("dictionary-pt-pt");
      // Format Natura/Minho : morphologie incompatible avec nspell tel quel.
      return normalizePtPtForNspell(m.default);
    }
  } catch (e) {
    const msg = e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
    console.error("[spellcheck] échec import dictionnaire", { langKey, err: msg });
    try {
      log("spellcheck", "import failed", { langKey, err: msg });
    } catch {
      /* intentional: secondary spell log must never throw */
    }
  }
  return null;
}

/**
 * @param {string} langKey ex. fr-FR
 * @returns {Promise<import('nspell')|null>}
 */
function getSpell(langKey) {
  if (!langKey || !cache.has(langKey)) {
    cache.set(
      langKey,
      (async () => {
        const dict = await importDictionary(langKey);
        if (!dict || !dict.aff || !dict.dic) {
          console.error("[spellcheck] dictionnaire absent ou invalide après import", { langKey });
          try {
            log("spellcheck", "no dictionary payload", { langKey });
          } catch {
            /* intentional: secondary spell log must never throw */
          }
          return null;
        }
        try {
          const instance = nspell(dict);
          loadedLangKeys.add(langKey);
          return instance;
        } catch (e) {
          const msg = e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
          console.error("[spellcheck] échec nspell()", { langKey, err: msg });
          try {
            log("spellcheck", "nspell init failed", { langKey, err: msg });
          } catch {
            /* intentional: secondary spell log must never throw */
          }
          return null;
        }
      })()
    );
  }
  return cache.get(langKey);
}

/**
 * Précharge les dictionnaires (non bloquant si appelé sans await).
 * @param {string[]} langKeys
 * @returns {Promise<unknown[]>}
 */
async function warmLanguages(langKeys) {
  const keys = [...new Set((langKeys || []).filter(Boolean))];
  if (!keys.length) return [];
  return Promise.all(keys.map((k) => getSpell(k)));
}

/**
 * @param {import('nspell')} spell
 * @param {string[]} words
 */
function mergePersonalWords(spell, words) {
  if (!spell || !Array.isArray(words)) return;
  for (const w of words) {
    const s = String(w || "").trim();
    if (s.length) {
      try {
        spell.add(s);
      } catch {
        /* intentional: personal dictionary add best-effort */
      }
    }
  }
}

/**
 * Repère les mots inconnus, sans calculer de suggestions : `suggest()` peut durer plusieurs
 * secondes par mot (noms propres), il n'est appelé qu'à la demande.
 * @param {import('nspell')} spell
 * @param {string} text
 * @returns {Array<{ word: string, start: number, end: number }>}
 */
function findMisspellings(spell, text, diagOut) {
  if (!spell || text == null) return [];
  const plain = String(text);
  const out = [];
  const re = /[\p{L}\p{M}]+/gu;
  let m;
  let correctMs = 0;
  let tokenCount = 0;
  while ((m = re.exec(plain))) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    if (raw.length < 2) continue;
    tokenCount += 1;
    try {
      const t0 = diagOut ? performance.now() : 0;
      const ok = spell.correct(raw);
      if (diagOut) correctMs += performance.now() - t0;
      if (ok) continue;
      out.push({ word: raw, start, end });
    } catch {
      /* intentional: skip token on spell analyze error */
    }
  }
  if (diagOut) {
    diagOut.tokenCount = tokenCount;
    diagOut.missCount = out.length;
    diagOut.correctMs = correctMs;
    diagOut.textLen = plain.length;
  }
  return out;
}

/**
 * Suggestions pour un mot, mémorisées jusqu'au prochain `invalidateAll()`.
 * @param {import('nspell')} spell
 * @param {string} langKey
 * @param {string} word
 * @returns {string[]}
 */
function suggestWord(spell, langKey, word) {
  const w = String(word || "");
  if (!spell || !w) return [];
  const key = `${langKey}\u0000${w}`;
  const known = suggestionCache.get(key);
  if (known) return known;
  let suggestions = [];
  try {
    suggestions = spell.suggest(w).slice(0, 10);
  } catch {
    /* intentional: suggestions best-effort */
  }
  if (suggestionCache.size >= MAX_CACHED_SUGGESTIONS) suggestionCache.clear();
  suggestionCache.set(key, suggestions);
  return suggestions;
}

module.exports = {
  setLogger,
  getSpell,
  warmLanguages,
  mergePersonalWords,
  findMisspellings,
  suggestWord,
  invalidateAll,
  isSpellLoaded
};

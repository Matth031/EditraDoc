/**
 * Fumée hors Electron : charge réellement les dictionnaires via le chemin
 * production (spellcheck-service) pour FR / EN / ES / PT (Portugal) et
 * détecte une faute avec nspell.correct (pas suggest — trop lent hors UI).
 * Usage : node scripts/spellcheck-smoke.mjs
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { getSpell, invalidateAll } = require("../src/main/spellcheck-service.js");

/** @type {Array<{ label: string, langKey: string, bad: string, good: string }>} */
const cases = [
  { label: "FR", langKey: "fr-FR", bad: "trste", good: "teste" },
  { label: "EN", langKey: "en-US", bad: "speling", good: "spelling" },
  { label: "ES", langKey: "es-ES", bad: "holaa", good: "hola" },
  { label: "PT", langKey: "pt-PT", bad: "ortografiaa", good: "ortografia" }
];

let failed = 0;

for (const c of cases) {
  try {
    invalidateAll();
    const spell = await getSpell(c.langKey);
    if (!spell || typeof spell.correct !== "function") {
      console.error(
        "[spellcheck-smoke] %s: ECHEC — dictionnaire non chargeable (%s)",
        c.label,
        c.langKey
      );
      failed += 1;
      continue;
    }
    const badOk = spell.correct(c.bad);
    const goodOk = spell.correct(c.good);
    console.log(
      "[spellcheck-smoke] %s (%s): correct(%s)=%s (attendu false) correct(%s)=%s (attendu true)",
      c.label,
      c.langKey,
      JSON.stringify(c.bad),
      badOk,
      JSON.stringify(c.good),
      goodOk
    );
    if (badOk) {
      console.error("[spellcheck-smoke] %s: ECHEC — la faute aurait dû être détectée.", c.label);
      failed += 1;
    }
    if (!goodOk) {
      console.error("[spellcheck-smoke] %s: ECHEC — le mot correct aurait dû passer.", c.label);
      failed += 1;
    }
  } catch (e) {
    const msg = e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
    console.error("[spellcheck-smoke] %s: ECHEC — %s", c.label, msg);
    failed += 1;
  }
}

if (failed) {
  process.exit(1);
}
process.exit(0);

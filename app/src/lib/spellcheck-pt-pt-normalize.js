/**
 * Normalise dictionary-pt-pt (format Natura/Minho) pour nspell.
 *
 * Le .dic Minho ajoute des champs morphologiques après une tabulation
 * (ex. `casa/p\t[CAT=nc,...]`). Sans les retirer, nspell traite chaque
 * caractère de `[CAT=...]` comme un code d'affixe → explosion combinatoire
 * (init qui ne termine pas). Les règles PFX/SFX portent aussi des tags
 * `PFSEM=...` à retirer. `FLAG long` est requis car les codes Minho sont
 * souvent multi-caractères (ex. `XYPLDn`).
 *
 * @param {{ aff: Buffer|Uint8Array, dic: Buffer|Uint8Array }} dict
 * @returns {{ aff: Buffer, dic: Buffer }}
 */
function normalizePtPtForNspell(dict) {
  const affRaw = Buffer.from(dict.aff).toString("utf8");
  const dicRaw = Buffer.from(dict.dic).toString("utf8");

  const affLines = affRaw.split(/\r?\n/).map((line) => {
    if (/^(PFX|SFX)\s/.test(line)) {
      const parts = line.split(/\s+/);
      if (parts.length >= 4 && /^[YN]$/.test(parts[2]) && /^\d+$/.test(parts[3])) {
        return parts.slice(0, 4).join(" ");
      }
      return parts.slice(0, 5).join(" ");
    }
    return line;
  });
  if (!affLines.some((l) => /^FLAG\b/.test(l))) {
    const setIdx = affLines.findIndex((l) => /^SET\b/.test(l));
    affLines.splice(setIdx >= 0 ? setIdx + 1 : 0, 0, "FLAG long");
  }

  const dicLines = dicRaw.split(/\r?\n/);
  const out = [];
  for (let i = 1; i < dicLines.length; i++) {
    let line = dicLines[i];
    if (!line) continue;
    const tab = line.indexOf("\t");
    if (tab >= 0) line = line.slice(0, tab);
    const bracket = line.indexOf("[");
    if (bracket >= 0) line = line.slice(0, bracket).trimEnd();
    if (!line) continue;
    out.push(line);
  }
  out.unshift(String(out.length));

  return {
    aff: Buffer.from(affLines.join("\n"), "utf8"),
    dic: Buffer.from(out.join("\n"), "utf8")
  };
}

module.exports = { normalizePtPtForNspell };

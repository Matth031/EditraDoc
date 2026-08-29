# ADR-009 — Microsoft Store (AppX) séparé du canal NSIS / GitHub

**Statut :** Accepté  
**Date :** 2026-08-28

## Contexte

EditraDoc est distribué aux utilisateurs finaux via **NSIS** (`EditraDoc-Setup.exe`) et **GitHub Releases** (`dist:win`).  
Une fiche **Microsoft Store** existe dans Partner Center avec une identité de package fixe.

## Décision

1. **Deux pipelines Windows distincts** — aucun changement au chemin existant `npm run dist:win` (NSIS → `app/dist/` → racine).
2. **Nouveau chemin Store** — `npm run dist:win-store` :
   - config dédiée `app/electron-builder.store.yml` ;
   - sortie `app/dist-store/*.appx` (jamais `app/dist/`) ;
   - validation post-build de `AppxManifest.xml` via `app/scripts/dist-win-store.mjs`.
3. **Identité Partner Center** — source unique `app/build-resources/store-identity.json` ; **casse exacte**, sans normalisation :

| Champ Partner Center | Valeur |
|----------------------|--------|
| Package/Identity/Name | `MindRampart.Editradoc` |
| Package/Identity/Publisher | `CN=481524FD-B717-430C-9585-AC3667FB6BCD` |
| Package/Properties/PublisherDisplayName | `MindRampart` |
| Package/Properties/DisplayName (public) | `EditraDoc` |
| Store ID (référence) | `9MZD3XNCR7N4` |

4. **Pas de CI / release automatique Store** dans ce ADR — soumission manuelle Partner Center uniquement.
5. **Python embarqué** — même bundle `bundle-python/win` que NSIS (prérequis métier identique).

## Conséquences

- Le bloc `appx` a été **retiré** de `package.json` `build` pour éviter toute confusion ou double cible.
- `dist:win-store` requiert **Windows x64** ; non exécuté dans la CI Linux/macOS actuelle.
- Signature Store : upload Partner Center (pas de `signtool` local requis pour la soumission Store standard).

## Amendements

- Aucun.

/**
 * Dossier de départ des fenêtres « Ouvrir ». Depuis Electron 43, le système ne mémorise plus le
 * dernier dossier : sans `defaultPath`, la fenêtre revient toujours sur Téléchargements.
 */
const fs = require("node:fs");
const path = require("node:path");

function isDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * @param {{ getRecentPaths: () => string[], directoryExists?: (dirPath: string) => boolean }} deps
 */
function createOpenDirectoryMemory({ getRecentPaths, directoryExists = isDirectory }) {
  let lastDirectory = "";

  return {
    /** @param {string} filePath fichier choisi dans une fenêtre « Ouvrir » */
    remember(filePath) {
      if (filePath) lastDirectory = path.dirname(filePath);
    },

    /**
     * Dernier dossier utilisé, sinon celui du PDF récent le plus récent (après redémarrage).
     * @returns {{ defaultPath?: string }} options à fusionner dans `showOpenDialog`
     */
    dialogOptions() {
      const candidates = [lastDirectory, ...getRecentPaths().map((p) => path.dirname(p))];
      const found = candidates.find((dir) => dir && directoryExists(dir));
      return found ? { defaultPath: found } : {};
    }
  };
}

module.exports = { createOpenDirectoryMemory };

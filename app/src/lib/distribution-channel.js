/**
 * Canal de distribution (NSIS/GitHub vs Microsoft Store).
 * `process.windowsStore` est défini par Electron pour les builds AppX/MSIX Store.
 */

/**
 * @returns {boolean}
 */
function isMicrosoftStoreBuild() {
  return Boolean(process.windowsStore);
}

module.exports = {
  isMicrosoftStoreBuild
};

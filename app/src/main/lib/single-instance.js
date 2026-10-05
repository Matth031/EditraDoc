/**
 * Instance unique : le service Python écoute sur un port fixe (8765) avec un jeton propre à
 * chaque process Electron. Deux instances se tuent mutuellement le service (freeLocalPort)
 * et l'ouverture de PDF échoue en 401 / VALIDATION_SERVICE_UNAVAILABLE.
 */

/**
 * E2E (Playwright lance plusieurs Electron) et attach externe (CI macOS) : pas de verrou.
 * @param {NodeJS.ProcessEnv} env
 * @returns {boolean}
 */
function shouldEnforceSingleInstance(env) {
  return env.MANI_PDF_E2E !== "1" && env.MANI_PDF_PYTHON_EXTERNAL !== "1";
}

/**
 * Tente d'obtenir le verrou. Si une autre instance le détient, l'appelant doit quitter.
 * @param {{ requestSingleInstanceLock: () => boolean }} app
 * @param {NodeJS.ProcessEnv} env
 * @returns {boolean} true si cette instance peut démarrer
 */
function acquireSingleInstanceLock(app, env) {
  if (!shouldEnforceSingleInstance(env)) return true;
  return app.requestSingleInstanceLock();
}

/**
 * Ramène la fenêtre existante au premier plan (restaure si réduite).
 * @param {{ isDestroyed?: () => boolean, isMinimized?: () => boolean, restore?: () => void, show?: () => void, focus?: () => void } | null} win
 */
function focusExistingWindow(win) {
  if (!win || win.isDestroyed?.()) return;
  if (win.isMinimized?.()) win.restore?.();
  win.show?.();
  win.focus?.();
}

module.exports = { shouldEnforceSingleInstance, acquireSingleInstanceLock, focusExistingWindow };

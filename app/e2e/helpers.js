const { attachE2eDiagnostics, dumpUiStateToNodeLog } = require("./diagnostic-runtime");
const { waitForPythonReady, shouldWaitForPythonBeforePdfOpen } = require("./wait-python");

/**
 * Attend que le rendu PDF soit réellement prêt pour les tests :
 * - `tab.pageCount` aligné (via `__maniE2E.getUiState`)
 * - autant de `.pdf-page` **avec** `canvas.pdf-canvas` (même critère que `renderThumbnails`)
 * - autant de `.thumb-item` dans `#thumbsList`
 *
 * Alignement **strict** : `pageCount === pages === canvas === thumbs`.
 * Soft-path DOM-sans-pageCount retiré après correctif produit TKT-BUG-PDF-RENDER-RACE-001
 * (`stillCurrent`, commit `2a906ea`) — ne plus masquer une régression `pages > pageCount`.
 *
 * Un seul poll avec backoff léger (pas deux timeouts 90 s séquentiels) — TKT-FLK-E2E-001.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{ timeoutMs?: number }} [options]
 */
async function waitForPdfPagesRendered(page, options = {}) {
  attachE2eDiagnostics(page);
  const timeoutMs = options.timeoutMs ?? 90000;
  const started = Date.now();
  let delayMs = 25;
  const maxDelayMs = 200;

  /**
   * @returns {Promise<{
   *   pageCount: number | null,
   *   pdfPages: number,
   *   withCanvas: number,
   *   thumbs: number,
   *   uiError: boolean
   * }>}
   */
  async function snapshot() {
    return page.evaluate(() => {
      const u = window.__maniE2E?.getUiState?.();
      const pageNodes = document.querySelectorAll("#pagesContainer .pdf-page");
      let withCanvas = 0;
      pageNodes.forEach((node) => {
        if (node.querySelector("canvas.pdf-canvas")) withCanvas += 1;
      });
      const pageCountRaw = u?.pageCount;
      const pageCount = pageCountRaw == null || u?.error ? null : Number(pageCountRaw);
      return {
        pageCount: Number.isFinite(pageCount) ? pageCount : null,
        pdfPages: pageNodes.length,
        withCanvas,
        thumbs: document.querySelectorAll("#thumbsList .thumb-item").length,
        uiError: Boolean(u?.error)
      };
    });
  }

  /**
   * @param {{ pageCount: number | null, pdfPages: number, withCanvas: number, thumbs: number, uiError: boolean }} s
   */
  function isFullyAligned(s) {
    if (s.uiError || s.pageCount == null || s.pageCount < 1) return false;
    return s.withCanvas === s.pageCount && s.thumbs === s.pageCount && s.pdfPages === s.pageCount;
  }

  // Premier check immédiat — zéro attente si déjà prêt.
  {
    const s0 = await snapshot();
    if (isFullyAligned(s0)) return;
  }

  while (Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const s = await snapshot();
    if (isFullyAligned(s)) return;
    delayMs = Math.min(maxDelayMs, Math.round(delayMs * 1.5));
  }

  const finalSnap = await snapshot().catch(() => null);
  await dumpUiStateToNodeLog(
    page,
    `waitForPdfPagesRendered-timeout-${timeoutMs}ms` +
      (finalSnap
        ? ` pageCount=${finalSnap.pageCount} pages=${finalSnap.pdfPages} canvas=${finalSnap.withCanvas} thumbs=${finalSnap.thumbs}`
        : "")
  );
  throw new Error(
    `waitForPdfPagesRendered: timeout ${timeoutMs}ms` +
      (finalSnap
        ? ` (pageCount=${finalSnap.pageCount}, pages=${finalSnap.pdfPages}, canvas=${finalSnap.withCanvas}, thumbs=${finalSnap.thumbs})`
        : "")
  );
}

/**
 * Vérifie qu'une conversion HTML → PDF s'est terminée sans erreur et que le fichier est valide.
 * @param {import("@playwright/test").Expect} expect
 * @param {unknown} result - Retour IPC `convertHtmlToPdf`
 * @param {string} outputPath - Chemin PDF attendu
 * @param {{ minSizeBytes?: number }} [options]
 */
function assertHtmlToPdfCreatedWithoutError(expect, result, outputPath, options = {}) {
  const minSizeBytes = options.minSizeBytes ?? 1;
  const fs = require("node:fs");

  expect(result, "résultat IPC absent").toBeTruthy();
  expect(result?.ok, `conversion en échec : ${JSON.stringify(result)}`).toBe(true);
  expect(result?.error, "aucune erreur attendue si ok=true").toBeFalsy();
  expect(fs.existsSync(outputPath), `PDF absent : ${outputPath}`).toBe(true);

  const stat = fs.statSync(outputPath);
  expect(stat.size, "taille PDF").toBeGreaterThan(minSizeBytes);

  const buf = fs.readFileSync(outputPath);
  expect(buf.length, "fichier PDF vide").toBeGreaterThan(4);
  expect(buf.subarray(0, 4).toString("ascii"), "en-tête PDF (%PDF)").toBe("%PDF");
}

/**
 * Supprime le PDF généré si demandé (debug : conserver sur disque).
 * @param {string} outputPath
 * @param {boolean} deleteAfterTest - true = supprimer, false = garder
 * @param {string[]} [alsoRemove] - Fichiers annexes (ex. rapport JSON)
 */
function cleanupGeneratedPdf(outputPath, deleteAfterTest, alsoRemove = []) {
  if (!deleteAfterTest) return;
  const fs = require("node:fs");
  for (const p of [outputPath, ...alsoRemove]) {
    try {
      if (p && fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      /* intentional: unlink temp fixture best-effort */
      /* ignore */
    }
  }
}

/**
 * Ouvre le menu contextuel d'une annotation texte via dispatchEvent.
 * Sous xvfb/Linux, les clics Playwright sur la bbox initiale (~20 px) sont souvent
 * interceptés par #annotationLayer ; ce helper contourne le hit-test.
 * @param {import("@playwright/test").Page} page
 * @param {{ annotationId?: string }} [options]
 */
async function dispatchTextAnnotationContextMenu(page, options = {}) {
  const ok = await page.evaluate((annotationId) => {
    const el = annotationId
      ? document.querySelector(`#annotationLayer .annotation.text[data-id="${annotationId}"]`)
      : document.querySelector("#annotationLayer .annotation.text");
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: rect.left + Math.max(1, rect.width / 2),
      clientY: rect.top + Math.max(1, rect.height / 2),
      button: 2,
      buttons: 2
    });
    el.dispatchEvent(event);
    return true;
  }, options.annotationId ?? null);
  if (!ok) {
    throw new Error("dispatchTextAnnotationContextMenu: annotation texte introuvable");
  }
}

/**
 * `app.evaluate` (processus main Electron). Playwright + Electron ≥27 peut invalider
 * le contexte CDP main avec « Execution context was destroyed » *sans* navigation
 * renderer (TKT-FLK-E2E-004 — menu Langue, pdf:open-from-menu, app:set-language, …).
 * On ne retente que cette erreur — pas un retry aveugle. Préférer ce wrapper à tout
 * `app.evaluate` brut dans les specs.
 *
 * @template T
 * @param {import("@playwright/test").ElectronApplication} app
 * @param {(electron: typeof import("electron"), arg: unknown) => T | Promise<T>} fn
 * @param {unknown} [arg]
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<T>}
 */
async function evaluateInElectronMain(app, fn, arg, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const deadline = Date.now() + timeoutMs;
  /** @type {unknown} */
  let lastError = null;
  const hasArg = arguments.length >= 3;

  while (Date.now() < deadline) {
    try {
      return hasArg ? await app.evaluate(fn, arg) : await app.evaluate(fn);
    } catch (error) {
      const msg = String(error?.message || error);
      if (!/Execution context was destroyed/i.test(msg)) throw error;
      lastError = error;
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  throw lastError || new Error("evaluateInElectronMain: timeout");
}

/**
 * Ouvre un PDF via le canal menu (`pdf:open-from-menu`) après attente Python (macOS CI).
 * Point d’entrée commun pour les specs — préférer celui-ci aux send() locaux.
 *
 * @param {import("@playwright/test").ElectronApplication} app
 * @param {import("@playwright/test").Page} page
 * @param {string} pdfPath
 * @param {{ waitTabs?: boolean, tabTimeoutMs?: number }} [options]
 */
async function openPdfFromMenu(app, page, pdfPath, options = {}) {
  attachE2eDiagnostics(page);
  await waitForPythonReady(page);
  // Renderer prêt (maniPdfApi) avant send menu — réduit la fenêtre où le CDP main
  // est encore instable juste après firstWindow (exposé par la suite macOS accélérée).
  await page.waitForFunction(() => typeof window.maniPdfApi?.pythonHealth === "function", null, {
    timeout: 90000
  });
  await evaluateInElectronMain(
    app,
    ({ BrowserWindow }, p) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.webContents?.send?.("pdf:open-from-menu", p);
    },
    pdfPath
  );
  if (options.waitTabs !== false) {
    const { expect } = require("@playwright/test");
    await expect(page.locator("#tabs .tab")).toHaveCount(1, {
      timeout: options.tabTimeoutMs ?? 30000
    });
  }
}

module.exports = {
  waitForPdfPagesRendered,
  assertHtmlToPdfCreatedWithoutError,
  cleanupGeneratedPdf,
  dispatchTextAnnotationContextMenu,
  waitForPythonReady,
  shouldWaitForPythonBeforePdfOpen,
  evaluateInElectronMain,
  openPdfFromMenu
};

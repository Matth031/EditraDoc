/**
 * Mesures de lenteur, toujours actives : n'écrit dans le journal (scope `perf`) que si une
 * action ou un blocage atteint le seuil. Uniquement des durées et compteurs, jamais de contenu.
 * Distinct de renderer-perf-instrument.js (banc de mesure opt-in).
 */
(function () {
  "use strict";

  const SLOW_MS = 200;
  const MAX_LINES_PER_MINUTE = 30;

  /** @type {null | (() => Record<string, unknown>)} */
  let getContext = null;
  /** @type {{ steps: Record<string, number> } | null} */
  let currentAction = null;
  /** @type {number[]} */
  let recentLines = [];
  let droppedLines = 0;

  /**
   * @param {string} message
   * @param {Record<string, unknown>} data
   */
  function report(message, data) {
    try {
      const now = Date.now();
      recentLines = recentLines.filter((t) => now - t < 60000);
      if (recentLines.length >= MAX_LINES_PER_MINUTE) {
        droppedLines += 1;
        return;
      }
      recentLines.push(now);
      const dropped = droppedLines;
      droppedLines = 0;
      window.maniPdfApi?.logEvent?.({
        level: "info",
        scope: "perf",
        message,
        data: { ...data, ...(getContext ? getContext() : {}), ...(dropped ? { dropped } : {}) }
      });
    } catch {
      /* intentional: measuring must never break an action */
    }
  }

  /**
   * @param {string} name
   * @param {number} ms
   */
  function recordStep(name, ms) {
    if (currentAction) {
      currentAction.steps[name] = Math.round((currentAction.steps[name] || 0) + ms);
    } else if (ms >= SLOW_MS) {
      report("etape-lente", { name, ms: Math.round(ms) });
    }
  }

  /**
   * Étape synchrone : cumulée dans l'action en cours, sinon journalisée si lente.
   * @template T
   * @param {string} name
   * @param {() => T} fn
   * @returns {T}
   */
  function step(name, fn) {
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      recordStep(name, performance.now() - t0);
    }
  }

  /**
   * Action utilisateur synchrone : une ligne avec le détail des étapes si elle est lente.
   * @template T
   * @param {string} name
   * @param {() => T} fn
   * @returns {T}
   */
  function action(name, fn) {
    if (currentAction) return step(name, fn);
    const own = { steps: /** @type {Record<string, number>} */ ({}) };
    currentAction = own;
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      currentAction = null;
      const ms = performance.now() - t0;
      if (ms >= SLOW_MS) report("action-lente", { name, ms: Math.round(ms), steps: own.steps });
    }
  }

  /** Blocages du fil d'interface, y compris hors des actions mesurées. */
  function observeLongTasks() {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration >= SLOW_MS) {
            report("interface-bloquee", { ms: Math.round(entry.duration) });
          }
        }
      }).observe({ entryTypes: ["longtask"] });
    } catch {
      /* intentional: longtask API unavailable */
    }
  }

  /**
   * @param {() => Record<string, unknown>} contextProvider
   */
  function install(contextProvider) {
    getContext = contextProvider;
    observeLongTasks();
  }

  /**
   * Contexte chiffré de l'application au moment d'une lenteur.
   * @param {{ tabs?: any[], activeTabId?: unknown, zoomScale?: number }} state
   * @returns {Record<string, unknown>}
   */
  function describeState(state) {
    const tabs = state?.tabs || [];
    const tab = tabs.find((t) => t.id === state.activeTabId);
    const lists = Object.values(tab?.annotationsByPage || {});
    const chars = (stack) => (stack || []).reduce((n, s) => n + String(s).length, 0);
    const heap = /** @type {any} */ (performance).memory?.usedJSHeapSize;
    return {
      zoomPct: Math.round((state?.zoomScale || 1) * 100),
      tabs: tabs.length,
      annotations: lists.reduce((n, list) => n + (list?.length || 0), 0),
      undoEntries: tab?.undoStack?.length || 0,
      undoKo: Math.round(
        tabs.reduce((n, t) => n + chars(t.undoStack) + chars(t.redoStack), 0) / 1024
      ),
      domNodes: globalThis.document?.getElementsByTagName("*").length || 0,
      jsHeapMo: heap ? Math.round(heap / 1048576) : null
    };
  }

  window.__editifyPerfMonitor = { SLOW_MS, install, step, action, report, describeState };
})();

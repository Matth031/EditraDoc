/**
 * Accès au correcteur depuis le processus principal : les calculs tournent dans un worker,
 * pour que l'application reste réactive.
 */
const path = require("node:path");
const { Worker } = require("node:worker_threads");

const WORKER_PATH = path.join(__dirname, "spellcheck-worker.js");

/**
 * @param {{ log?: (scope: string, message: string, data?: unknown) => void, workerPath?: string }} [options]
 */
function createSpellcheckClient({ log = () => {}, workerPath = WORKER_PATH } = {}) {
  let worker = null;
  let nextId = 0;
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void }>} */
  const pending = new Map();

  function failPending(source, error) {
    // Un ancien worker peut s'éteindre après son remplacement : ne pas rejeter les demandes du nouveau.
    if (source !== worker) return;
    worker = null;
    pending.forEach(({ reject }) => reject(error));
    pending.clear();
  }

  function ensureWorker() {
    if (worker) return worker;
    const created = new Worker(workerPath);
    created.on("message", (message) => {
      if (message.log) {
        log(...message.log);
        return;
      }
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (!pending.size) created.unref();
      if (message.error) request.reject(new Error(message.error));
      else request.resolve(message.result);
    });
    created.on("error", (error) => {
      log("spellcheck", "worker error", { message: String(error?.message || error) });
      failPending(created, error);
    });
    created.on("exit", (code) => failPending(created, new Error(`worker arrêté (code ${code})`)));
    worker = created;
    return worker;
  }

  function request(op, payload) {
    return new Promise((resolve, reject) => {
      const target = ensureWorker();
      nextId += 1;
      pending.set(nextId, { resolve, reject });
      // Retenir le processus tant qu'une réponse est attendue, pas au-delà.
      target.ref();
      target.postMessage({ id: nextId, op, payload });
    });
  }

  return {
    warm: (langs) => request("warm", { langs }),
    analyze: (payload) => request("analyze", payload),
    suggest: (payload) => request("suggest", payload),
    invalidate: () => request("invalidate"),
    async dispose() {
      const current = worker;
      if (!current) return;
      failPending(current, new Error("correcteur arrêté"));
      await current.terminate();
    }
  };
}

module.exports = { createSpellcheckClient };

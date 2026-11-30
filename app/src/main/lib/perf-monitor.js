/**
 * Mesures côté processus principal : état du PC et de l'application au moment d'une lenteur,
 * et détection des blocages du processus principal.
 */
const os = require("node:os");

const SLOW_MS = 200;
/** Au-delà : mise en veille du PC plutôt qu'un blocage. */
const SLEEP_GAP_MS = 60000;

/** @param {{ times: { user: number, nice: number, sys: number, idle: number, irq: number } }[]} cpus */
function sumCpuTimes(cpus) {
  let idle = 0;
  let total = 0;
  for (const { times } of cpus) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/**
 * @param {{ getAppMetrics?: () => any[] }} app
 * @param {{ cpus: Function, freemem: () => number, totalmem: () => number }} [system]
 * @returns {() => Record<string, unknown>} instantané ; le % CPU porte sur la période depuis l'appel précédent
 */
function createSystemSampler(app, system = os) {
  let previous = sumCpuTimes(system.cpus());
  return function sample() {
    const next = sumCpuTimes(system.cpus());
    const total = next.total - previous.total;
    const cpuPct = total > 0 ? Math.round(100 * (1 - (next.idle - previous.idle) / total)) : null;
    previous = next;
    const processes = (app.getAppMetrics?.() || []).map((m) => ({
      type: m.type,
      cpuPct: Math.round(m.cpu?.percentCPUUsage || 0),
      ramMo: Math.round((m.memory?.workingSetSize || 0) / 1024)
    }));
    return {
      pcCpuPct: cpuPct,
      pcRamLibreMo: Math.round(system.freemem() / 1048576),
      pcRamTotaleMo: Math.round(system.totalmem() / 1048576),
      processes
    };
  };
}

/**
 * Signale un retard anormal d'une minuterie : le processus principal était bloqué.
 * @param {(ms: number) => void} onLag
 * @param {{ intervalMs?: number, now?: () => number, setInterval?: Function, onTick?: () => void }} [deps]
 */
function watchEventLoopLag(onLag, deps = {}) {
  const intervalMs = deps.intervalMs ?? 500;
  const now = deps.now || Date.now;
  let last = now();
  const timer = (deps.setInterval || setInterval)(() => {
    const t = now();
    const lag = t - last - intervalMs;
    last = t;
    if (lag >= SLOW_MS && lag < SLEEP_GAP_MS) onLag(Math.round(lag));
  }, intervalMs);
  timer?.unref?.();
  return timer;
}

module.exports = { SLOW_MS, createSystemSampler, watchEventLoopLag };

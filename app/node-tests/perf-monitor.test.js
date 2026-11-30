/**
 * Mesures de lenteur : seuil, détail par étape, état PC, blocage du processus principal.
 */
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createSystemSampler, watchEventLoopLag } = require("../src/main/lib/perf-monitor");
const { shouldLogLevel } = require("../src/lib/app-log-core");

function loadRendererMonitor() {
  let clock = 0;
  const lines = [];
  const window = { maniPdfApi: { logEvent: (p) => lines.push(p) } };
  const source = fs.readFileSync(
    path.join(__dirname, "../src/renderer/renderer-perf-monitor.js"),
    "utf8"
  );
  vm.runInNewContext(source, { window, performance: { now: () => clock } });
  const wait = (ms) => () => {
    clock += ms;
  };
  return { monitor: window.__editifyPerfMonitor, lines, wait };
}

describe("renderer-perf-monitor", () => {
  test("action rapide : aucune ligne", () => {
    const { monitor, lines, wait } = loadRendererMonitor();
    monitor.action("add", () => monitor.step("renderAnnotations", wait(50)));
    assert.equal(lines.length, 0);
  });

  test("action lente : une ligne avec le détail cumulé des étapes", () => {
    const { monitor, lines, wait } = loadRendererMonitor();
    monitor.action("paste", () => {
      monitor.step("captureSnapshot", wait(30));
      monitor.step("renderAnnotations", wait(250));
      monitor.step("renderAnnotations", wait(10));
    });
    assert.equal(lines.length, 1);
    assert.equal(lines[0].scope, "perf");
    assert.equal(lines[0].data.ms, 290);
    assert.equal(lines[0].data.steps.captureSnapshot, 30);
    assert.equal(lines[0].data.steps.renderAnnotations, 260);
  });

  test("étape lente hors action, valeur de retour conservée, débit limité", () => {
    const { monitor, lines, wait } = loadRendererMonitor();
    assert.equal(
      monitor.step("x", () => 7),
      7
    );
    for (let i = 0; i < 40; i += 1) monitor.step("renderAnnotations", wait(300));
    assert.equal(lines.length, 30);
    assert.equal(lines[0].message, "etape-lente");
  });

  test("erreur propagée sans bloquer les mesures suivantes", () => {
    const { monitor, lines, wait } = loadRendererMonitor();
    assert.throws(() =>
      monitor.action("add", () => {
        throw new Error("boom");
      })
    );
    monitor.step("après", wait(300));
    assert.equal(lines.length, 1);
  });
});

describe("main perf-monitor", () => {
  test("instantané PC et processus", () => {
    let call = 0;
    const system = {
      cpus: () => {
        call += 1;
        return [{ times: { user: call * 75, nice: 0, sys: 0, idle: call * 25, irq: 0 } }];
      },
      freemem: () => 2048 * 1048576,
      totalmem: () => 8192 * 1048576
    };
    const app = {
      getAppMetrics: () => [
        { type: "Tab", cpu: { percentCPUUsage: 12.4 }, memory: { workingSetSize: 2048 } }
      ]
    };
    assert.deepEqual(createSystemSampler(app, system)(), {
      pcCpuPct: 75,
      pcRamLibreMo: 2048,
      pcRamTotaleMo: 8192,
      processes: [{ type: "Tab", cpuPct: 12, ramMo: 2 }]
    });
  });

  test("blocage signalé au-delà du seuil, veille ignorée", () => {
    let t = 0;
    let tick = null;
    const lags = [];
    watchEventLoopLag((ms) => lags.push(ms), {
      now: () => t,
      setInterval: (fn) => {
        tick = fn;
        return {};
      }
    });
    for (const gap of [500, 1500, 3600000]) {
      t += gap;
      tick();
    }
    assert.deepEqual(lags, [1000]);
  });

  test("le scope perf est journalisé même sans mode verbeux", () => {
    assert.equal(shouldLogLevel("info", false, "perf"), true);
  });
});

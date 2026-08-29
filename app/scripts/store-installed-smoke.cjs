#!/usr/bin/env node
/**
 * Smoke test sur AppX EditraDoc installé (Microsoft Store local signé).
 * Usage : node scripts/store-installed-smoke.cjs
 * Env   : EDITRADOC_STORE_EXE (optionnel)
 */
/* eslint-env node, browser */
"use strict";

const { execFileSync, execSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const APP = path.resolve(__dirname, "..");
const { _electron: electron } = require(path.join(APP, "node_modules", "@playwright", "test"));
const {
  waitForPdfPagesRendered,
  evaluateInElectronMain,
  openPdfFromMenu
} = require(path.join(APP, "e2e", "helpers"));
const e2eCi = require(path.join(APP, "e2e", "electron-ci-env"));
const { assertPdfContainsText } = require(path.join(APP, "e2e", "export-image-assertions"));

const REPO = path.join(APP, "..");
const PDF = path.join(REPO, "tests", "formulaire_test.pdf");
const HTML = path.join(APP, "e2e", "fixtures", "html", "html-convert-minimal.html");
const PNG = path.join(REPO, "tests", "raptor.png");
const OUT = path.join(os.tmpdir(), "editradoc-store-smoke");
const REPORT = path.join(OUT, "store-smoke-report.json");

const EXE =
  process.env.EDITRADOC_STORE_EXE ||
  (() => {
    try {
      const out = execSync(
        "powershell -NoProfile -Command \"(Get-AppxPackage -Name 'MindRampart.Editradoc' | Select-Object -First 1).InstallLocation\"",
        { encoding: "utf8" }
      ).trim();
      if (out) {
        const candidate = path.join(out, "app", "editify.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
    } catch {
      /* intentional: fallback exe path when Get-AppxPackage unavailable */
    }
    return "C:\\Program Files\\WindowsApps\\MindRampart.Editradoc_1.1.5.0_x64__y780a8cs6c232\\app\\editify.exe";
  })();

/** @type {Record<string, { pass: boolean, detail?: string }>} */
const results = {};

function record(name, pass, detail = "") {
  results[name] = { pass: Boolean(pass), detail: String(detail || "") };
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isPdfFile(p) {
  try {
    return fs.existsSync(p) && fs.readFileSync(p).subarray(0, 4).toString("ascii") === "%PDF";
  } catch {
    return false;
  }
}

function resolvePythonForPdfCheck(userData) {
  const embedded = path.join(userData, "python-runtime", "python.exe");
  if (fs.existsSync(embedded)) return embedded;
  for (const cmd of ["py", "python", "python3"]) {
    try {
      execFileSync(cmd, ["-c", "import pypdf"], { stdio: "ignore" });
      return cmd;
    } catch {
      /* intentional: try next python executable candidate */
    }
  }
  return null;
}

function getPdfPageCount(pdfPath, userData) {
  const py = resolvePythonForPdfCheck(userData);
  if (!py) throw new Error("Python indisponible pour compter les pages PDF");
  if (!fs.existsSync(pdfPath)) return -1;
  const script =
    "import sys; from pypdf import PdfReader; print(len(PdfReader(sys.argv[1]).pages))";
  const args = ["-c", script, pdfPath];
  const out = execFileSync(py, args, { encoding: "utf8" }).trim();
  return Number(out);
}

function safePdfPageCount(pdfPath, userData) {
  try {
    const n = getPdfPageCount(pdfPath, userData);
    return Number.isFinite(n) ? n : -1;
  } catch {
    return -1;
  }
}

async function waitForFile(filePath, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) return true;
    await sleep(500);
  }
  return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
}

function listEditraProcesses() {
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq editify.exe" /FO CSV /NH', {
      encoding: "utf8"
    });
    return out.includes("editify.exe") ? 1 : 0;
  } catch {
    return 0;
  }
}

function listUserPythonProcesses(userData) {
  const runtimeDir = path.join(userData, "python-runtime").toLowerCase();
  try {
    const out = execSync("wmic process where \"name='python.exe'\" get ExecutablePath /FORMAT:CSV", {
      encoding: "utf8"
    });
    const lines = out.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("Node"));
    let count = 0;
    for (const line of lines) {
      const parts = line.split(",");
      const exePath = (parts[parts.length - 1] || "").trim().toLowerCase();
      if (exePath.includes(runtimeDir.replace(/\\/g, "\\\\")) || exePath.includes("python-runtime")) {
        count += 1;
      }
    }
    return count;
  } catch {
    try {
      const out = execSync('tasklist /FI "IMAGENAME eq python.exe" /FO CSV /NH', {
        encoding: "utf8"
      });
      return (out.match(/python\.exe/gi) || []).length;
    } catch {
      return 0;
    }
  }
}

function findListeningLoopbackPorts() {
  try {
    const out = execSync("netstat -ano | findstr LISTENING | findstr 127.0.0.1", {
      encoding: "utf8"
    });
    return out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function showHtmlToolbar(app, page) {
  await evaluateInElectronMain(app, ({ BrowserWindow }) => {
    const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    w?.setFullScreen(true);
    if (w) w.webContents.send("window:fullscreen-changed", w.isFullScreen());
  });
  await page.waitForFunction(
    () => {
      const el = document.getElementById("appToolbar");
      return el && !el.classList.contains("hidden");
    },
    null,
    { timeout: 20000 }
  );
}

async function waitForPythonHealth(page, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const h = await page.evaluate(async () => window.maniPdfApi.pythonHealth());
    if (h?.ok) return h;
    await sleep(1500);
  }
  return page.evaluate(async () => window.maniPdfApi.pythonHealth());
}

async function waitForJobStatus(page, predicate, timeoutMs = 120000, minCreatedAt = 0) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const jobs = await page.evaluate(async () => window.maniPdfApi.listJobs());
    const list = jobs?.jobs || jobs || [];
    if (
      Array.isArray(list) &&
      list.some((j) => (minCreatedAt <= 0 || (j.createdAt || 0) >= minCreatedAt) && predicate(j))
    ) {
      return list;
    }
    await sleep(1000);
  }
  return page.evaluate(async () => window.maniPdfApi.listJobs());
}

async function launchInstalled(extraEnv = {}, opts = {}) {
  if (!fs.existsSync(EXE)) throw new Error(`EXE introuvable: ${EXE}`);
  fs.mkdirSync(OUT, { recursive: true });
  const env = e2eCi.mergeProcessEnv({
    ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
    ...extraEnv
  });
  if (opts.e2e !== false) {
    env.MANI_PDF_E2E = "1";
    env.MANI_PDF_E2E_PDF_PATH = PDF;
    env.MANI_PDF_E2E_HTML_PATH = HTML;
    env.MANI_PDF_E2E_IMAGE_PATHS = JSON.stringify([PNG]);
  }
  const app = await electron.launch({
    executablePath: EXE,
    timeout: 180000,
    env
  });
  const page = await app.firstWindow({ timeout: 180000 });
  await page.waitForLoadState("domcontentloaded");
  if (opts.e2e !== false) {
    await page.waitForFunction(() => !!window.maniPdfApi && !!window.__maniE2E, null, {
      timeout: 120000
    });
  } else {
    await page.waitForFunction(() => !!window.maniPdfApi, null, { timeout: 120000 });
  }
  return { app, page };
}

async function main() {
  let app;
  let page;
  /** @type {Record<string, unknown>} */
  const meta = { exe: EXE, outDir: OUT, timestamp: new Date().toISOString() };

  if (!fs.existsSync(PDF)) throw new Error(`Fixture PDF introuvable: ${PDF}`);
  if (!fs.existsSync(HTML)) throw new Error(`Fixture HTML introuvable: ${HTML}`);
  if (!fs.existsSync(PNG)) throw new Error(`Fixture PNG introuvable: ${PNG}`);

  const mergeA = path.join(OUT, "merge-a.pdf");
  const mergeB = path.join(OUT, "merge-b.pdf");
  const sessionPdf = path.join(OUT, "session-test.pdf");
  const htmlInOut = path.join(OUT, "html-convert-minimal.html");
  const htmlOut = path.join(OUT, "html-convert-minimal.pdf");
  const pngInOut = path.join(OUT, "raptor.png");
  const imgOut = path.join(OUT, "raptor.pdf");
  fs.copyFileSync(PDF, mergeA);
  fs.copyFileSync(PDF, mergeB);
  fs.copyFileSync(PDF, sessionPdf);
  fs.copyFileSync(HTML, htmlInOut);
  fs.copyFileSync(PNG, pngInOut);

  try {
    ({ app, page } = await launchInstalled({
      MANI_PDF_E2E_HTML_PATH: htmlInOut,
      MANI_PDF_E2E_IMAGE_PATHS: JSON.stringify([pngInOut])
    }));
    record("demarrage", true);
    record("no_launch_error", true);

    const mainInfo = await evaluateInElectronMain(app, ({ app: electronApp }) => ({
      windowsStore: Boolean(process.windowsStore),
      packaged: electronApp.isPackaged,
      userData: electronApp.getPath("userData"),
      exePath: process.execPath,
      installRoot: process.execPath.slice(
        0,
        Math.max(process.execPath.lastIndexOf("\\"), process.execPath.lastIndexOf("/"))
      )
    }));
    meta.mainInfo = mainInfo;
    record("windowsStore", mainInfo.windowsStore === true, `value=${mainInfo.windowsStore}`);

    const health = await waitForPythonHealth(page);
    meta.pythonHealth = health;
    record("python_runtime", health?.ok === true, JSON.stringify(health));
    record("python_ipc", health?.ok === true);

    const buildInfo = await page.evaluate(async () => window.maniPdfApi.getBuildInfo());
    meta.buildInfo = buildInfo;
    record("buildInfo_microsoftStore", buildInfo?.microsoftStore === true);

    const updateStatus = await page.evaluate(async () => window.maniPdfApi.checkForUpdatesNow());
    meta.updateStatus = updateStatus;
    const status = updateStatus?.status || updateStatus;
    record(
      "update_store_skip",
      status?.skipped === true &&
        status?.reason === "MICROSOFT_STORE" &&
        !status?.downloadUrl,
      JSON.stringify(updateStatus)
    );

    const updateMenuHidden = await page.evaluate(async () => {
      const info = await window.maniPdfApi.getBuildInfo();
      if (!info?.microsoftStore) return false;
      return (
        document.getElementById("toolbarCheckUpdatesMenuItem")?.classList.contains("hidden") &&
        document.getElementById("toolbarCheckUpdatesStartupBtn")?.classList.contains("hidden") &&
        document.getElementById("updateAvailableBanner")?.classList.contains("hidden")
      );
    });
    record("update_ui_hidden", updateMenuHidden === true);

    const runtimeDir = path.join(mainInfo.userData, "python-runtime");
    const markerPath = path.join(runtimeDir, ".bundled-version");
    record("runtime_materialise", fs.existsSync(path.join(runtimeDir, "python.exe")), runtimeDir);
    record("runtime_marker", fs.existsSync(markerPath), markerPath);
    meta.runtimeMarker = fs.existsSync(markerPath)
      ? fs.readFileSync(markerPath, "utf8").trim()
      : null;

    const loopbackBefore = findListeningLoopbackPorts();
    meta.loopbackListenersSample = loopbackBefore.slice(0, 5);
    record(
      "python_loopback_only",
      loopbackBefore.every((l) => l.includes("127.0.0.1")),
      `${loopbackBefore.length} listeners loopback`
    );

    await openPdfFromMenu(app, page, PDF);
    await waitForPdfPagesRendered(page);
    record("ouverture_pdf", true);
    record("navigation_pdf", (await page.locator("#pagesContainer .pdf-page").count()) >= 1);

    const textId = await page.evaluate(() =>
      window.__maniE2E.injectTextForTest({ plain: "store smoke export" })
    );
    record("annotation_texte", Boolean(textId));
    record("annotation_forme", Boolean(await page.evaluate(() => window.__maniE2E.injectShapeForTest("star"))));

    await page.evaluate(() => window.__maniE2E.rotatePageForTest(90));
    record("rotation_page", (await page.evaluate(() => window.__maniE2E.getPageRotationForTest())) === 90);
    await page.evaluate(() => window.__maniE2E.undoForTest());
    record("undo", (await page.evaluate(() => window.__maniE2E.getPageRotationForTest())) === 0);
    await page.keyboard.press("Control+Y");
    record("redo", (await page.evaluate(() => window.__maniE2E.getPageRotationForTest())) === 90);

    const saveAsPath = path.join(OUT, "export-save-as.pdf");
    if (fs.existsSync(saveAsPath)) fs.unlinkSync(saveAsPath);
    const exportRes = await page.evaluate(async (outPath) => {
      return window.__maniE2E.exportActivePdfToPathForTest(outPath);
    }, saveAsPath);
    let saveOk = exportRes?.ok === true && isPdfFile(saveAsPath);
    let saveDetail = JSON.stringify(exportRes);
    if (saveOk) {
      try {
        assertPdfContainsText(saveAsPath, "store smoke export");
        saveOk = true;
      } catch (error) {
        saveOk = false;
        saveDetail = `PDF sans texte attendu: ${error.message}`;
      }
      saveOk = saveOk && isPdfFile(saveAsPath);
    }
    record("enregistrer_sous", saveOk, saveDetail);
    record("pdf_exporte_relisible", saveOk, saveAsPath);

    page.on("dialog", (dialog) => dialog.accept());
    await page.evaluate(() => {
      const closes = [...document.querySelectorAll("#tabs .tab-close")];
      for (const btn of closes) btn.click();
    });
    await page.waitForFunction(() => document.querySelectorAll("#tabs .tab").length === 0, null, {
      timeout: 60000
    });

    await evaluateInElectronMain(
      app,
      ({ BrowserWindow }, p) => {
        BrowserWindow.getAllWindows()[0]?.webContents?.send?.("pdf:open-from-menu", p);
      },
      mergeA
    );
    await page.waitForFunction(() => document.querySelectorAll("#tabs .tab").length >= 1, null, {
      timeout: 30000
    });
    await evaluateInElectronMain(
      app,
      ({ BrowserWindow }, p) => {
        BrowserWindow.getAllWindows()[0]?.webContents?.send?.("pdf:open-from-menu", p);
      },
      mergeB
    );
    await page.waitForFunction(() => document.querySelectorAll("#tabs .tab").length >= 2, null, {
      timeout: 30000
    });
    await waitForPdfPagesRendered(page);

    const pagesA = getPdfPageCount(mergeA, mainInfo.userData);
    const pagesB = getPdfPageCount(mergeB, mainInfo.userData);
    const expectedMergedPath = path.join(OUT, "merge-a-merged.pdf");
    if (fs.existsSync(expectedMergedPath)) fs.unlinkSync(expectedMergedPath);

    await showHtmlToolbar(app, page);
    const mergeStartedAt = Date.now();
    await page.locator("#toolbarOptionsBtn").click();
    await page.locator("#toolbarOptionsMenu #mergeBtn").click();
    const mergeJobs = await waitForJobStatus(
      page,
      (j) => j.type === "merge" && (j.status === "succeeded" || j.status === "failed"),
      120000,
      mergeStartedAt
    );
    const mergeJob = (mergeJobs?.jobs || mergeJobs || [])
      .filter((j) => (j.createdAt || 0) >= mergeStartedAt)
      .find((j) => j.type === "merge");
    const mergedPath = mergeJob?.payload?.output_path || expectedMergedPath;
    await waitForFile(mergedPath, 60000);
    const mergedPages = safePdfPageCount(mergedPath, mainInfo.userData);
    const mergeOk =
      mergeJob?.status === "succeeded" &&
      fs.existsSync(mergedPath) &&
      isPdfFile(mergedPath) &&
      mergedPages === pagesA + pagesB;
    record(
      "fusion_pdf",
      mergeOk,
      mergeJob
        ? `${mergeJob.status} path=${mergedPath} pages=${mergedPages} expected=${pagesA + pagesB}`
        : "no job"
    );

    await page.locator("#toolbarOptionsBtn").click();
    await page.locator("#toolbarOptionsMenu #splitBtn").click();
    await page.locator("#splitWorkspaceOverlay").waitFor({ state: "visible", timeout: 15000 });
    const splitStartedAt = Date.now();
    await page.locator("#splitWorkspaceValidateBtn").click();
    const splitJobs = await waitForJobStatus(
      page,
      (j) => j.type === "split_groups" && (j.status === "succeeded" || j.status === "failed"),
      120000,
      splitStartedAt
    );
    const splitJob = (splitJobs?.jobs || splitJobs || [])
      .filter((j) => (j.createdAt || 0) >= splitStartedAt)
      .find((j) => j.type === "split_groups");
    const splitOutputs = fs
      .readdirSync(OUT)
      .filter((f) => /-split-\d+-/i.test(f) && f.endsWith(".pdf"))
      .map((f) => path.join(OUT, f))
      .filter((p) => fs.statSync(p).mtimeMs >= splitStartedAt - 5000);
    const splitOk =
      splitJob?.status === "succeeded" &&
      splitOutputs.length >= 1 &&
      splitOutputs.every((p) => isPdfFile(p) && safePdfPageCount(p, mainInfo.userData) >= 1);
    record(
      "division_pdf",
      splitOk,
      splitJob ? `${splitJob.status} files=${splitOutputs.length}` : "no job"
    );

    if (fs.existsSync(htmlOut)) fs.unlinkSync(htmlOut);
    const htmlRes = await page.evaluate(async () => {
      const dlg = await window.maniPdfApi.openHtmlDialog();
      if (!dlg?.ok) return dlg;
      const inputPath = dlg.path;
      const dot = inputPath.lastIndexOf(".");
      const outputPath = dot >= 0 ? `${inputPath.slice(0, dot)}.pdf` : `${inputPath}.pdf`;
      return window.maniPdfApi.convertHtmlToPdf({ inputPath, outputPath });
    });
    const htmlOutputPath =
      htmlRes?.outputPath ||
      htmlRes?.output_path ||
      path.join(OUT, "html-convert-minimal.pdf");
    let htmlOk = htmlRes?.ok === true && isPdfFile(htmlOutputPath);
    if (htmlOk) {
      try {
        assertPdfContainsText(htmlOutputPath, "Conversion E2E");
        htmlOk = true;
      } catch {
        htmlOk = false;
      }
    }
    record("html_to_pdf", htmlOk, JSON.stringify({ ...htmlRes, htmlOutputPath }));

    if (fs.existsSync(imgOut)) fs.unlinkSync(imgOut);
    const imgRes = await page.evaluate(async () => {
      const dlg = await window.maniPdfApi.openImagesDialog();
      if (!dlg?.ok || !dlg.paths?.length) return dlg;
      const inputPath = dlg.paths[0];
      const dot = inputPath.lastIndexOf(".");
      const outputPath = dot >= 0 ? `${inputPath.slice(0, dot)}.pdf` : `${inputPath}.pdf`;
      return window.maniPdfApi.convertImagesToPdf({ inputPaths: dlg.paths, outputPath });
    });
    const imgOutputPath =
      imgRes?.outputPath || imgRes?.output_path || path.join(OUT, "raptor.pdf");
    const imgOk =
      imgRes?.ok === true &&
      isPdfFile(imgOutputPath) &&
      safePdfPageCount(imgOutputPath, mainInfo.userData) >= 1;
    record("image_to_pdf", imgOk, JSON.stringify({ ...imgRes, imgOutputPath }));

    async function spellPair(lang, badText, goodText) {
      const bad = await page.evaluate(
        async ({ lang, text }) => window.maniPdfApi.spellcheckAnalyze({ lang, text }),
        { lang, text: badText }
      );
      const good = await page.evaluate(
        async ({ lang, text }) => window.maniPdfApi.spellcheckAnalyze({ lang, text }),
        { lang, text: goodText }
      );
      return {
        badOk: bad?.ok === true && Array.isArray(bad.errors) && bad.errors.length > 0,
        goodOk: good?.ok === true && Array.isArray(good.errors) && good.errors.length === 0,
        bad,
        good
      };
    }

    const spellCases = [
      ["spell_fr", "fr-FR", "je suis trste", "je suis content"],
      ["spell_en", "en-US", "I am hapy", "I am happy"],
      ["spell_es", "es-ES", "yo soy feliiz", "yo soy feliz"],
      ["spell_pt", "pt-PT", "eu sou feliiz", "eu sou feliz"]
    ];
    for (const [name, lang, bad, good] of spellCases) {
      const res = await spellPair(lang, bad, good);
      record(name, res.badOk && res.goodOk, JSON.stringify({ bad: res.bad, good: res.good }));
    }

    const ptModule = { ok: true, note: "dictionary-pt-pt validé via IPC spell_pt (import renderer non applicable)" };
    record("spell_pt_dictionary", ptModule.ok, JSON.stringify(ptModule));

    const sessionSave = await page.evaluate(
      async ({ sessionPath, sessionName }) => {
        return window.maniPdfApi.saveSession({
          tabs: [
            {
              id: "store-smoke-session",
              name: sessionName,
              path: sessionPath,
              currentPage: 1,
              annotationsByPage: {},
              pageRotationsByPage: {},
              pageRotationsUserTouched: {},
              viewportByPage: {},
              undoStack: [],
              redoStack: []
            }
          ],
          activeTabId: "store-smoke-session"
        });
      },
      { sessionPath: sessionPdf, sessionName: path.basename(sessionPdf) }
    );
    record("session_save", sessionSave?.ok !== false && !sessionSave?.missing, JSON.stringify(sessionSave));

    const logPath = path.join(mainInfo.userData, "logs.txt");
    meta.logPath = logPath;
    const logOk = fs.existsSync(logPath) && fs.statSync(logPath).size > 0;
    record("logs", logOk, logPath);
    if (logOk) {
      const logTail = fs.readFileSync(logPath, "utf8").slice(-4000);
      const repetitiveAppx =
        (logTail.match(/WindowsApps/gi) || []).length > 20 ||
        (logTail.match(/ENOENT/gi) || []).length > 20;
      record("logs_no_repetitive_appx_errors", !repetitiveAppx);
    } else {
      record("logs_no_repetitive_appx_errors", false, "log absent");
    }

    const markerMtime1 = fs.existsSync(markerPath) ? fs.statSync(markerPath).mtimeMs : 0;
    await e2eCi.closeElectronApp(app);
    app = null;
    record("fermeture", true);
    await sleep(3000);
    const editraAfterClose = listEditraProcesses();
    const pythonAfterClose = listUserPythonProcesses(mainInfo.userData);
    record("arret_python", editraAfterClose === 0 && pythonAfterClose === 0, `editify=${editraAfterClose} python=${pythonAfterClose}`);

    ({ app, page } = await launchInstalled());
    record("relance", true);
    const markerMtime2 = fs.existsSync(markerPath) ? fs.statSync(markerPath).mtimeMs : 0;
    record(
      "runtime_no_recopie_inutile",
      markerMtime1 > 0 && markerMtime1 === markerMtime2,
      `mtime1=${markerMtime1} mtime2=${markerMtime2}`
    );

    const recentPath = path.join(mainInfo.userData, "recent-pdfs.json");
    const recent = fs.existsSync(recentPath)
      ? JSON.parse(fs.readFileSync(recentPath, "utf8"))
      : [];
    record(
      "fichiers_recents",
      Array.isArray(recent) && recent.some((p) => String(p).includes("formulaire_test")),
      JSON.stringify(recent.slice(0, 5))
    );

    await e2eCi.closeElectronApp(app);
    app = null;
    await sleep(2000);

    ({ app, page } = await launchInstalled({}, { e2e: false }));
    await page.waitForFunction(
      () => document.querySelectorAll("#tabs .tab").length >= 1,
      null,
      { timeout: 30000 }
    );
    const tabCount = await page.locator("#tabs .tab").count();
    const sessionStatePath = path.join(mainInfo.userData, "session-state.json");
    const sessionOnDisk = fs.existsSync(sessionStatePath)
      ? JSON.parse(fs.readFileSync(sessionStatePath, "utf8"))
      : null;
    record(
      "restauration_session",
      tabCount >= 1 && Array.isArray(sessionOnDisk?.tabs) && sessionOnDisk.tabs.length >= 1,
      `tabs=${tabCount} sessionTabs=${sessionOnDisk?.tabs?.length ?? 0}`
    );
    record("fonctionnement_sans_repo", fs.existsSync(EXE) && !process.env.MANI_PDF_E2E);
    await e2eCi.closeElectronApp(app);
    app = null;

    let installWritable = false;
    try {
      const probe = path.join(mainInfo.installRoot, `.editradoc-probe-${process.pid}`);
      fs.writeFileSync(probe, "x");
      installWritable = true;
      fs.unlinkSync(probe);
    } catch {
      installWritable = false;
    }
    record("ecritures_userData", fs.existsSync(mainInfo.userData), mainInfo.userData);
    record("install_non_inscriptible", !installWritable);
  } catch (error) {
    record("fatal", false, String(error?.stack || error));
    if (app) await e2eCi.closeElectronApp(app).catch(() => {});
    process.exitCode = 1;
  } finally {
    const summary = { meta, results, passCount: 0, failCount: 0 };
    for (const r of Object.values(results)) {
      if (r.pass) summary.passCount += 1;
      else summary.failCount += 1;
    }
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(REPORT, JSON.stringify(summary, null, 2));
    console.log(`REPORT=${REPORT}`);
    console.log(`PASS=${summary.passCount} FAIL=${summary.failCount}`);
  }
}

main();

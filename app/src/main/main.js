const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execSync } = require("node:child_process");
const http = require("node:http");
const {
  log,
  logError,
  logWarn,
  logInfo,
  logDebug,
  logExportAudit,
  logStartupBanner,
  getLogFilePath,
  reloadLogConfiguration,
  isExportAuditEnabledEffective
} = require("./logger");
const appSettings = require("./app-settings");
const { getBuildInfoPayload } = require("./lib/build-info");
const { checkForUpdates, getUpdateStatus } = require("./lib/update-check");
const { isMicrosoftStoreBuild } = require("../lib/distribution-channel");
const { resolveEmbeddedPythonExe } = require("./lib/store-python-runtime");
const { isOutputPdfInSameDirectoryAsInput } = require("./lib/path-guard");
const { validatePdfWithPython } = require("./lib/python-validation");
const { evaluatePdfOpen } = require("./lib/pdf-open");
const {
  registerOpenPdfPath,
  unregisterOpenPdfPath,
  isOpenPdfPath
} = require("./lib/open-pdf-registry");
const { validatePdfReadBytesRequest } = require("./lib/pdf-read-bytes-guard");
const {
  validatePdfReadBytesRequestContract,
  validatePdfOpenRequestContract,
  validateApplyAnnotationsRequestContract,
  validateJobCreateRequestContract,
  validateSessionSaveRequestContract
} = require("../contracts/dist/validate");
const { prepareSessionSavePayload } = require("./lib/session-save-guard");
const {
  createSensitiveActionsLog,
  buildSensitiveEntriesFromJob,
  buildSensitiveEntryFromExport
} = require("./lib/sensitive-actions-log");
const { convertHtmlToPdf } = require("./lib/html-to-pdf");
const { convertImagesToPdf } = require("./lib/images-to-pdf");
const {
  sweepOrphanPrintTemps,
  unlinkAllPendingPrintTemps,
  createPrintTempPath,
  safeUnlinkPrintTemp,
  isPathInsidePrintTempDir,
  listPendingPrintTemps,
  printBakedPdf
} = require("./lib/pdf-print");
const { freeLocalPort } = require("./lib/free-local-port");
const { acquireSingleInstanceLock, focusExistingWindow } = require("./lib/single-instance");
const { SLOW_MS, createSystemSampler, watchEventLoopLag } = require("./lib/perf-monitor");
const {
  isPythonExternalAttach,
  resolvePythonServiceToken
} = require("./lib/python-external-attach");
const { createSpellcheckClient } = require("./spellcheck-client");
const { createOpenDirectoryMemory } = require("./lib/open-directory");
const MENU_I18N = require("../lib/menu-i18n-data");

// Journal d'erreurs : logs.txt à la racine d'installation (voir logger.js).

let mainWindow = null;
let uiLanguage = "fr";
let autosaveInterval = null;
let jobQueueIntervalId = null;
let pythonProcess = null;
/**
 * Token partagé main ↔ service Python (header X-Mani-Pdf-Token sur chaque POST).
 * En mode attach (MANI_PDF_PYTHON_EXTERNAL=1) : token fixe fourni par l’env (CI macOS).
 * Sinon : randomBytes — comportement historique inchangé.
 */
const pythonServiceToken = resolvePythonServiceToken();

/**
 * Racine du dossier applicatif (dev: `app/`, prod: `resources/app.asar.unpacked/`).
 * Les modules Python sont décompressés hors ASAR pour permettre `spawn`.
 */
function getApplicationRoot() {
  if (!app.isPackaged) {
    // __dirname = app/src/main → racine du package Electron (dossier contenant package.json) = ../../
    return path.join(__dirname, "..", "..");
  }
  return path.join(process.resourcesPath, "app.asar.unpacked");
}

/**
 * Lance le service PDF : Python système en dev, runtime embarqué Windows (`python-runtime`) en prod si présent.
 */
/**
 * Icône fenêtre : .ico Windows (raccourci barre titre / bureau). Fallback PNG historique.
 */
function getWindowIconPath() {
  const base = app.getAppPath();
  const ico = path.join(base, "public", "editraDoc.ico");
  if (fs.existsSync(ico)) return ico;
  const png = path.join(base, "public", "miniature_fond_blanc.png");
  if (fs.existsSync(png)) return png;
  return undefined;
}

function getPythonLaunchConfig() {
  const appRoot = getApplicationRoot();
  const pyDir = path.join(appRoot, "python");
  const scriptPath = path.join(pyDir, "pdf_service.py");
  const cwd = pyDir;
  const logPath = getLogFilePath();
  const env = {
    ...process.env,
    PYTHONUNBUFFERED: "1",
    PYTHONPATH: pyDir,
    PYTHONUTF8: "1",
    MANI_PDF_EXPORT_DEBUG: process.env.MANI_PDF_EXPORT_DEBUG || "0",
    EDITRADOC_EXPORT_AUDIT: isExportAuditEnabledEffective() ? "1" : "0",
    EDITRADOC_LOG_PATH: logPath,
    MANI_PDF_LOG_PATH: logPath,
    MANI_PDF_SERVICE_TOKEN: pythonServiceToken
  };
  if (app.isPackaged && process.platform === "win32") {
    const embedded = resolveEmbeddedPythonExe();
    if (embedded) {
      return { command: embedded, args: [scriptPath], cwd, env };
    }
  }
  if (process.platform === "win32") {
    // Évite un `python` du PATH sans pypdf (ex. venv tiers) : préférer le lanceur Windows.
    return { command: "py", args: ["-3", scriptPath], cwd, env };
  }
  const command = "python3";
  return { command, args: [scriptPath], cwd, env };
}
const sessionStatePath = path.join(app.getPath("userData"), "session-state.json");
const jobsStatePath = path.join(app.getPath("userData"), "jobs-state.json");
const recentPdfsPath = path.join(app.getPath("userData"), "recent-pdfs.json");
const jobs = [];
let activeJobId = null;
/** @type {ReturnType<createSensitiveActionsLog> | null} */
let sensitiveActionsLog = null;
/** @type {string[]} */
let recentPdfs = [];
const openDirectory = createOpenDirectoryMemory({ getRecentPaths: () => recentPdfs });

function loadRecentPdfs() {
  try {
    if (!fs.existsSync(recentPdfsPath)) {
      recentPdfs = [];
      return;
    }
    const parsed = JSON.parse(fs.readFileSync(recentPdfsPath, "utf8"));
    recentPdfs = Array.isArray(parsed) ? parsed.map((x) => String(x || "")).filter(Boolean) : [];
  } catch {
    recentPdfs = [];
  }
}

function persistRecentPdfs() {
  try {
    fs.writeFileSync(recentPdfsPath, JSON.stringify(recentPdfs, null, 2), "utf8");
  } catch (error) {
    logWarn("recent:persist", String(error?.message || error));
  }
}

function addRecentPdf(pdfPath) {
  try {
    const p = String(pdfPath || "").trim();
    if (!p) return;
    // Dedupe (case-insensitive sur Windows), cap à 20.
    const lower = process.platform === "win32" ? p.toLowerCase() : p;
    recentPdfs = recentPdfs.filter((x) => {
      const xl = process.platform === "win32" ? String(x).toLowerCase() : String(x);
      return xl !== lower;
    });
    recentPdfs.unshift(p);
    recentPdfs = recentPdfs.slice(0, 20);
    persistRecentPdfs();
    try {
      // Bonus Windows: alimente aussi la liste de documents récents OS.
      app.addRecentDocument(p);
    } catch {
      /* intentional: OS recent documents API optional */
    }
    // Rafraîchir le menu pour afficher la nouvelle liste.
    try {
      createMenu();
    } catch (error) {
      logWarn("recent:menu", String(error?.message || error));
    }
  } catch (error) {
    logWarn("recent:add", String(error?.message || error));
  }
}

function getSensitiveActionsLog() {
  if (!sensitiveActionsLog) {
    sensitiveActionsLog = createSensitiveActionsLog({
      filePath: path.join(app.getPath("userData"), "sensitive-actions.json")
    });
  }
  return sensitiveActionsLog;
}

function recordSensitiveJobOutcome(job) {
  try {
    const entries = buildSensitiveEntriesFromJob(job);
    if (entries.length) getSensitiveActionsLog().appendMany(entries);
  } catch (error) {
    logWarn("sensitive:job", String(error?.message || error), { jobId: job?.id, type: job?.type });
  }
}

function recordSensitiveExportOutcome(payload, result) {
  try {
    getSensitiveActionsLog().append(buildSensitiveEntryFromExport(payload, result));
  } catch (error) {
    logWarn("sensitive:export", String(error?.message || error));
  }
}

function loadSensitiveLog() {
  getSensitiveActionsLog().load();
}

function loadJobs() {
  try {
    if (!fs.existsSync(jobsStatePath)) return;
    const parsed = JSON.parse(fs.readFileSync(jobsStatePath, "utf8"));
    if (!Array.isArray(parsed)) return;
    jobs.length = 0;
    parsed.forEach((j) => {
      if (j.status === "running") j.status = "queued";
      jobs.push(j);
    });
  } catch {
    jobs.length = 0;
  }
}

function persistJobs() {
  fs.writeFileSync(jobsStatePath, JSON.stringify(jobs, null, 2), "utf8");
}

/** Types de jobs autorisés (file d'attente → service Python local). */
const ALLOWED_JOB_TYPES = new Set(["merge", "split", "split_groups"]);

/**
 * Valide le payload avant mise en file (chemins existants, sorties co-localisées avec la source).
 * @returns {string|null} message d'erreur ou null si OK
 */
function requireExistingJobFile(label, filePath) {
  if (!filePath || typeof filePath !== "string") {
    return `${label} : chemin invalide.`;
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return `${label} : fichier introuvable.`;
  }
  return null;
}

function validateMergeJobPayload(p) {
  if (!Array.isArray(p.inputs) || p.inputs.length < 2) {
    return "Fusion : au moins deux fichiers PDF requis.";
  }
  for (let i = 0; i < p.inputs.length; i += 1) {
    const err = requireExistingJobFile(`PDF ${i + 1}`, p.inputs[i]);
    if (err) return err;
  }
  if (!p.output_path || typeof p.output_path !== "string") return "Chemin de sortie requis.";
  if (!isOutputPdfInSameDirectoryAsInput(p.inputs[0], p.output_path)) {
    return "La sortie doit etre dans le meme dossier que le premier PDF.";
  }
  return null;
}

function validateSplitJobPayload(p) {
  const e = requireExistingJobFile("PDF source", p.input_path);
  if (e) return e;
  if (!p.output_path || typeof p.output_path !== "string") return "Chemin de sortie requis.";
  if (!isOutputPdfInSameDirectoryAsInput(p.input_path, p.output_path)) {
    return "La sortie doit etre dans le meme dossier que le PDF source.";
  }
  return null;
}

function validateSplitGroupEntry(inputPath, g) {
  if (!g || typeof g !== "object") return "Groupe invalide.";
  const op = g.output_path;
  const indices = g.page_indices;
  if (op && String(op).trim()) {
    if (!isOutputPdfInSameDirectoryAsInput(inputPath, op)) {
      return "Un chemin de sortie n'est pas dans le dossier du PDF source.";
    }
  }
  if (indices != null && !Array.isArray(indices)) {
    return "Indices de pages invalides.";
  }
  if (Array.isArray(indices)) {
    for (const x of indices) {
      const n = Number(x);
      if (!Number.isFinite(n) || n < 1 || n > 99999) {
        return "Indice de page invalide.";
      }
    }
  }
  return null;
}

function validateSplitGroupsJobPayload(p) {
  const e = requireExistingJobFile("PDF source", p.input_path);
  if (e) return e;
  if (!Array.isArray(p.groups)) return "Structure de groupes invalide.";
  for (const g of p.groups) {
    const err = validateSplitGroupEntry(p.input_path, g);
    if (err) return err;
  }
  return null;
}

function validateJobPayload(jobType, payload) {
  const p = payload || {};

  if (!ALLOWED_JOB_TYPES.has(jobType)) {
    return "Type de job non autorise.";
  }

  switch (jobType) {
    case "merge":
      return validateMergeJobPayload(p);
    case "split":
      return validateSplitJobPayload(p);
    case "split_groups":
      return validateSplitGroupsJobPayload(p);
    default:
      return "Job non supporte.";
  }
}

function broadcastFullscreenState() {
  try {
    const full = Boolean(mainWindow?.isFullScreen?.());
    mainWindow?.webContents?.send?.("window:fullscreen-changed", full);
  } catch {
    /* intentional: fullscreen IPC notify best-effort */
  }
}

function logIpcFailure(channel, error, context = {}) {
  const message =
    error && typeof error === "object" && error.message
      ? error.message
      : String(error || "Erreur inconnue");
  logError(`ipc:${channel}`, message, {
    ...context,
    stack: error && error.stack ? error.stack : undefined
  });
}

function createWindow() {
  const startMaximized = !process.env.MANI_PDF_E2E;
  try {
    app.setName("EditraDoc");
  } catch {
    /* intentional: app.setName optional on some platforms */
  }
  const windowIcon = getWindowIconPath();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  mainWindow.once("ready-to-show", () => {
    try {
      if (startMaximized) mainWindow.maximize();
    } catch {
      /* intentional: maximize window best-effort */
    }
    try {
      mainWindow.show();
    } catch {
      /* intentional: show window best-effort */
    }
  });

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F10") {
      event.preventDefault();
      try {
        mainWindow.webContents.send("toolbar:f10-toggle");
      } catch {
        /* intentional: F10 toolbar IPC best-effort */
      }
    }
  });

  mainWindow.on("enter-full-screen", () => broadcastFullscreenState());
  mainWindow.on("leave-full-screen", () => broadcastFullscreenState());
  mainWindow.webContents.once("did-finish-load", () => broadcastFullscreenState());

  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL) => {
      logError("renderer:load", errorDescription || "Échec chargement page", {
        errorCode,
        url: validatedURL
      });
    }
  );

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    logError("renderer:process", "Processus renderer terminé", details || {});
  });

  mainWindow.webContents.on("unresponsive", () => {
    logWarn("renderer", "Fenêtre non réactive");
  });

  mainWindow.webContents.on("responsive", () => {
    logInfo("renderer", "Fenêtre de nouveau réactive");
  });

  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    if (level < 2) return;
    const payload = { line, sourceId };
    if (level >= 3) logError("renderer:console", message, payload);
    else logWarn("renderer:console", message, payload);
  });

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
}

function normalizeSpellcheckLanguage(lang) {
  const l = String(lang || "").toLowerCase();
  if (l === "fr" || l === "fr-fr") return "fr-FR";
  if (l === "en" || l === "en-us" || l === "en-gb") return "en-US";
  if (l === "es" || l === "es-es") return "es-ES";
  if (l === "pt" || l === "pt-pt" || l === "pt-br") return "pt-PT";
  return null;
}

const spellcheckClient = createSpellcheckClient({
  log: (scope, message, data) => logWarn(scope, message, data)
});

/** Mots ajoutés par l'utilisateur au dictionnaire personnel. */
async function listPersonalSpellWords() {
  const ses = mainWindow?.webContents?.session;
  if (!ses?.listWordsInSpellCheckerDictionary) return [];
  try {
    return await ses.listWordsInSpellCheckerDictionary();
  } catch {
    /* intentional: merge OS spell dictionary best-effort */
    return [];
  }
}

/** Oublie dictionnaires et suggestions après un changement du dictionnaire personnel. */
function reloadSpellcheckDictionaries(reason) {
  spellcheckClient.invalidate().catch((err) => {
    logWarn("spellcheck", "invalidate exception", { message: err?.message || String(err) });
  });
  warmSpellcheckDictionariesBackground(reason);
}

/** Langues Hunspell à garder chaudes : UI + fr-FR si différent. */
function spellcheckLangKeysForUi(uiLang) {
  const primary = normalizeSpellcheckLanguage(uiLang);
  const keys = [];
  if (primary) keys.push(primary);
  if (primary !== "fr-FR") keys.push("fr-FR");
  return keys;
}

/** Précharge nspell en arrière-plan (ne bloque pas le boot ni l'affichage). */
function warmSpellcheckDictionariesBackground(reason) {
  const langs = spellcheckLangKeysForUi(uiLanguage);
  const started = performance.now();
  void spellcheckClient
    .warm(langs)
    .then((results) => {
      const ms = performance.now() - started;
      const loaded = langs.filter((k, i) => results[i]);
      logInfo("spellcheck:warm", "dictionnaires precharges", {
        reason,
        langs,
        loaded,
        ms: Math.round(ms)
      });
    })
    .catch((err) => {
      logWarn("spellcheck:warm", String(err?.message || err), { reason, langs });
    });
}

function getMenuStrings(lang) {
  const key = String(lang || "fr").toLowerCase();
  return MENU_I18N[key] || MENU_I18N.fr;
}

function createMenu() {
  const m = getMenuStrings(uiLanguage);
  const recentSubmenu =
    recentPdfs.length > 0
      ? [
          ...recentPdfs.map((p, idx) => ({
            label: `${idx + 1}. ${p}`,
            click: () => {
              try {
                if (!mainWindow) return;
                if (!fs.existsSync(p)) {
                  // Nettoyage best-effort des chemins disparus.
                  recentPdfs = recentPdfs.filter((x) => x !== p);
                  persistRecentPdfs();
                  createMenu();
                  return;
                }
                mainWindow.webContents.send("pdf:open-from-menu", p);
              } catch (error) {
                logWarn("menu:open-pdf", String(error?.message || error));
              }
            }
          })),
          { type: "separator" },
          {
            label: "Effacer la liste",
            click: () => {
              recentPdfs = [];
              persistRecentPdfs();
              try {
                createMenu();
              } catch (error) {
                logWarn("menu:refresh", String(error?.message || error));
              }
            }
          }
        ]
      : [{ label: "(Aucun fichier récent)", enabled: false }];

  const template = [
    {
      label: "Fichier",
      submenu: [
        {
          label: "Ouvrir PDF",
          click: async () => {
            if (!mainWindow) return;
            const result = await dialog.showOpenDialog(mainWindow, {
              ...openDirectory.dialogOptions(),
              properties: ["openFile"],
              filters: [{ name: "PDF", extensions: ["pdf"] }]
            });
            if (!result.canceled && result.filePaths[0]) {
              openDirectory.remember(result.filePaths[0]);
              mainWindow.webContents.send("pdf:open-from-menu", result.filePaths[0]);
            }
          }
        },
        {
          label: "Fichiers récents",
          submenu: recentSubmenu
        },
        {
          label: "Enregistrer sous…",
          accelerator: "Ctrl+S",
          click: () => {
            if (!mainWindow) return;
            mainWindow.webContents.send("pdf:save-as-requested");
          }
        },
        {
          label: "Imprimer…",
          accelerator: "Ctrl+P",
          click: () => {
            if (!mainWindow) return;
            mainWindow.webContents.send("pdf:print-requested");
          }
        },
        { type: "separator" },
        {
          label: "Convertir",
          submenu: [
            {
              label: "HTML vers PDF",
              click: () => {
                if (!mainWindow) return;
                mainWindow.webContents.send("app:html-to-pdf");
              }
            },
            {
              label: "Image(s) vers PDF",
              click: () => {
                if (!mainWindow) return;
                mainWindow.webContents.send("app:images-to-pdf");
              }
            }
          ]
        },
        { type: "separator" },
        { role: "quit" }
      ]
    },
    {
      label: "Options",
      submenu: [
        {
          label: "Langue",
          submenu: [
            {
              label: "Francais",
              type: "radio",
              checked: uiLanguage === "fr",
              click: () => mainWindow?.webContents?.send?.("app:set-language", "fr")
            },
            {
              label: "English",
              type: "radio",
              checked: uiLanguage === "en",
              click: () => mainWindow?.webContents?.send?.("app:set-language", "en")
            },
            {
              label: "Espanol",
              type: "radio",
              checked: uiLanguage === "es",
              click: () => mainWindow?.webContents?.send?.("app:set-language", "es")
            },
            {
              label: "Portugues",
              type: "radio",
              checked: uiLanguage === "pt",
              click: () => mainWindow?.webContents?.send?.("app:set-language", "pt")
            }
          ]
        },
        {
          label: m.menuSessionLog,
          click: () => {
            try {
              mainWindow?.webContents?.send?.("app:session-log");
            } catch {
              /* intentional: session-log menu IPC best-effort */
            }
          }
        },
        {
          label: m.menuLogFile,
          click: () => {
            try {
              mainWindow?.webContents?.send?.("app:log-file-settings");
            } catch {
              /* intentional: log-settings menu IPC best-effort */
            }
          }
        },
        { type: "separator" },
        {
          label: "Outils PDF",
          submenu: [
            {
              label: "Fusion",
              click: () => mainWindow?.webContents?.send?.("app:pdf-tool", "merge")
            },
            {
              label: "Diviser",
              click: () => mainWindow?.webContents?.send?.("app:pdf-tool", "split")
            }
          ]
        }
      ]
    },
    {
      label: "?",
      submenu: [
        {
          label: "À propos",
          click: () => {
            try {
              mainWindow?.webContents?.send?.("app:about");
            } catch {
              /* intentional: about menu IPC best-effort */
            }
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function startAutosave() {
  if (autosaveInterval) clearInterval(autosaveInterval);
  autosaveInterval = setInterval(() => {
    if (!mainWindow) return;
    mainWindow.webContents.send("session:autosave-requested");
  }, 30000);
}

function stopBackgroundTimers() {
  if (jobQueueIntervalId != null) {
    clearInterval(jobQueueIntervalId);
    jobQueueIntervalId = null;
  }
  if (autosaveInterval != null) {
    clearInterval(autosaveInterval);
    autosaveInterval = null;
  }
}

async function startPythonService() {
  if (isPythonExternalAttach()) {
    // CI macOS : service déjà lancé (globalSetup). Ne pas freeLocalPort / spawn / adopter le PID.
    pythonProcess = null;
    logInfo("python", "attach-external", { port: 8765 });
    return;
  }
  stopPythonService();
  await freeLocalPort(8765);
  const { command, args, cwd, env } = getPythonLaunchConfig();
  logInfo("python", "demarrage", { command, args, path: cwd });
  pythonProcess = spawn(command, args, {
    stdio: ["ignore", "pipe", "pipe"],
    cwd,
    env
  });
  pythonProcess.on("error", (err) => {
    logError("python:spawn", err?.message || String(err), { command, args, cwd });
  });
  pythonProcess.stdout.on("data", () => {});
  pythonProcess.stderr.on("data", (chunk) => {
    try {
      const s = chunk?.toString?.() || String(chunk);
      if (!s.trim()) return;
      logWarn("python:stderr", s.trimEnd());
    } catch (error) {
      logError("python:stderr", "Lecture stderr impossible", { error: String(error) });
    }
  });
  pythonProcess.on("exit", (code, signal) => {
    if (code !== 0 && code !== null) {
      logError("python:exit", "Service Python arrêté avec erreur", { code, signal });
    }
  });
}

function stopPythonService() {
  // Attach : le process partagé n’est pas un enfant Electron — ne jamais le tuer au quit/teardown.
  if (isPythonExternalAttach()) return;
  if (!pythonProcess) return;
  const p = pythonProcess;
  pythonProcess = null;
  try {
    if (process.env.MANI_PDF_E2E === "1") {
      if (process.platform === "win32") {
        execSync(`taskkill /F /T /PID ${p.pid}`, { stdio: "ignore" });
      } else {
        p.kill("SIGKILL");
      }
    } else {
      p.kill();
    }
  } catch {
    /* intentional: kill python child best-effort */
  }
}

function getPythonPostHeaders(contentLength) {
  const logPath = getLogFilePath();
  return {
    "Content-Type": "application/json",
    "Content-Length": contentLength,
    "X-Mani-Pdf-Token": pythonServiceToken,
    "X-Editradoc-Log-Path": logPath,
    "X-Editradoc-Export-Audit": isExportAuditEnabledEffective() ? "1" : "0"
  };
}

function validateWithPython(pdfPath) {
  /** Marge CI macOS uniquement (cold-start Python intermittent) — fail-closed inchangé. */
  const ciDarwin = Boolean(process.env.CI) && process.platform === "darwin";
  return validatePdfWithPython(pdfPath, {
    getPostHeaders: getPythonPostHeaders,
    ...(ciDarwin
      ? {
          timeoutMs: 3000,
          maxAttempts: 5,
          retryBackoffMs: [500, 1000, 1500, 2000]
        }
      : {})
  });
}

function postToPython(route, payload) {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload || {});
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: 8765,
        path: route,
        method: "POST",
        headers: getPythonPostHeaders(Buffer.byteLength(body)),
        timeout: 60000
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data || "{}");
            if (res.statusCode && res.statusCode >= 400) {
              const result = {
                ok: false,
                error: parsed.error || `Requete Python echouee (HTTP ${res.statusCode}).`,
                httpStatus: res.statusCode
              };
              logError("python:http", result.error, { route, httpStatus: res.statusCode });
              resolve(result);
              return;
            }
            resolve(parsed);
          } catch (error) {
            logError("python:parse", "Reponse Python invalide", { route, error: String(error) });
            resolve({ ok: false, error: "Reponse Python invalide." });
          }
        });
      }
    );
    req.on("error", (err) => {
      logError("python:request", err.message, { route });
      resolve({ ok: false, error: err.message });
    });
    req.on("timeout", () => {
      req.destroy();
      logError("python:timeout", "Timeout service Python", { route });
      resolve({ ok: false, error: "Timeout service Python." });
    });
    req.write(body);
    req.end();
  });
}

async function exportPdfWithAnnotationsMain(payload) {
  const contract = validateApplyAnnotationsRequestContract(payload);
  if (!contract.ok) {
    logWarn("pdf:export-with-annotations", contract.error, {
      errorCode: contract.errorCode
    });
    return {
      ok: false,
      error: contract.error,
      errorCode: contract.errorCode
    };
  }

  const input_path = String(contract.value.input_path || "").trim();
  const output_path = String(contract.value.output_path || "").trim();
  const audit = (message, data) => {
    logExportAudit("export", message, data ?? null);
  };
  audit("start", { input_path, output_path });

  if (!input_path) {
    audit("fail", { reason: "missing_input_path" });
    return { ok: false, error: "Chemin source manquant." };
  }
  if (!fs.existsSync(input_path)) {
    audit("fail", { reason: "input_not_found", input_path });
    return { ok: false, error: "Le fichier PDF source est introuvable." };
  }
  if (!output_path) {
    audit("fail", { reason: "missing_output_path" });
    return { ok: false, error: "Chemin de sortie manquant." };
  }

  try {
    const outDir = path.dirname(path.resolve(output_path));
    fs.mkdirSync(outDir, { recursive: true });
  } catch (error) {
    const msg = error?.message || String(error);
    audit("fail", { reason: "mkdir", error: msg });
    return { ok: false, error: `Impossible de creer le dossier de sortie: ${msg}` };
  }

  const annotationCount = Object.values(contract.value.annotations_by_page || {}).reduce(
    (n, arr) => n + (Array.isArray(arr) ? arr.length : 0),
    0
  );
  audit("python_request", {
    input_path,
    output_path,
    annotationCount,
    pageKeys: Object.keys(contract.value.canvases_px_by_page || {}).slice(0, 20),
    annotationsByPage: Object.fromEntries(
      Object.entries(contract.value.annotations_by_page || {}).map(([k, arr]) => [
        k,
        (Array.isArray(arr) ? arr : []).map((a) => ({
          id: a?.id,
          type: a?.type,
          x: a?.x,
          y: a?.y,
          w: a?.w,
          h: a?.h,
          textLen: a?.type === "text" ? String(a?.text || "").length : undefined,
          textPreview: a?.type === "text" ? String(a?.text || "").slice(0, 48) : undefined,
          coords_space: a?.coords_space,
          hasPdfEx: Array.isArray(a?.pdf_ex)
        }))
      ])
    )
  });

  const result = await postToPython("/apply-annotations", contract.value);
  if (!result?.ok) {
    audit("fail", {
      reason: "python_error",
      error: result?.error,
      httpStatus: result?.httpStatus
    });
    return result;
  }

  if (!fs.existsSync(output_path)) {
    audit("fail", { reason: "output_missing", output_path });
    return { ok: false, error: "Le fichier exporte n'a pas ete cree sur le disque." };
  }

  try {
    const stat = fs.statSync(output_path);
    if (!stat.size) {
      audit("fail", { reason: "output_empty", output_path });
      return { ok: false, error: "Le fichier exporte est vide." };
    }
    audit("success", { output_path, size: stat.size });
  } catch (error) {
    const msg = error?.message || String(error);
    audit("fail", { reason: "output_stat", error: msg });
    return { ok: false, error: `Verification du fichier exporte impossible: ${msg}` };
  }

  return { ok: true, output_path: result.output_path || output_path };
}

function getPythonHealth() {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: 8765,
        path: "/health",
        method: "GET",
        timeout: 1500
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data || "{}"));
          } catch {
            resolve({ ok: false, error: "Reponse health invalide." });
          }
        });
      }
    );
    req.on("error", () => resolve({ ok: false, error: "Service Python indisponible." }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: "Timeout health check." });
    });
    req.end();
  });
}

async function processJobQueue() {
  if (activeJobId) return;
  const next = jobs.find((j) => j.status === "queued");
  if (!next) return;
  activeJobId = next.id;
  next.status = "running";
  next.progress = 10;
  persistJobs();

  let route = "/validate";
  if (next.type === "merge") route = "/merge";
  if (next.type === "split") route = "/split";
  if (next.type === "split_groups") route = "/split-groups";

  try {
    const result = await postToPython(route, next.payload);
    if (result.ok) {
      next.status = "succeeded";
      next.progress = 100;
      next.result = result;
    } else {
      next.status = "failed";
      next.progress = 100;
      next.error = result.error || "Erreur inconnue";
    }
  } catch (error) {
    next.status = "failed";
    next.progress = 100;
    next.error = error.message;
    logError("job:queue", error.message, { jobId: next.id, type: next.type });
  } finally {
    activeJobId = null;
    recordSensitiveJobOutcome(next);
    persistJobs();
  }
}

ipcMain.handle("pdf:open", async (_, pdfPath) => {
  try {
    const contract = validatePdfOpenRequestContract(pdfPath);
    if (!contract.ok) {
      logWarn("pdf:open", contract.error, { errorCode: contract.errorCode });
      return {
        ok: false,
        error: contract.error,
        errorCode: contract.errorCode
      };
    }
    const resolvedPath = contract.value.path;
    const exists = Boolean(resolvedPath && fs.existsSync(resolvedPath));
    const fileSize = exists ? fs.statSync(resolvedPath).size : 0;
    const validation =
      exists && fileSize > 0 ? await validateWithPython(resolvedPath) : { ok: false };
    // Preuve CI / E2E : résultat validateWithPython explicite (fail-closed), sans ambiguïté.
    if (process.env.CI === "true" || process.env.MANI_PDF_E2E === "1") {
      const baseName =
        typeof resolvedPath === "string"
          ? resolvedPath.split(/[/\\]/).filter(Boolean).pop() || resolvedPath
          : String(resolvedPath);
      logInfo("pdf:open:validateWithPython", "Résultat validation PDF", {
        ok: Boolean(validation?.ok),
        errorCode: validation?.errorCode || null,
        error: validation?.ok ? null : validation?.error || null,
        skippedValidate: !(exists && fileSize > 0),
        exists,
        fileSize,
        baseName
      });
    }
    const result = evaluatePdfOpen(resolvedPath, { exists, fileSize, validation });
    if (!result.ok) {
      logWarn("pdf:open", result.error || "Ouverture PDF refusée", {
        pdfPath: resolvedPath,
        errorCode: result.errorCode
      });
      return result;
    }
    registerOpenPdfPath(resolvedPath);
    addRecentPdf(resolvedPath);
    return result;
  } catch (error) {
    logIpcFailure("pdf:open", error, { pdfPath });
    return { ok: false, error: `Impossible d'ouvrir le PDF: ${error.message}` };
  }
});

ipcMain.handle("pdf:read-bytes", async (_, pdfPath) => {
  try {
    const contract = validatePdfReadBytesRequestContract(pdfPath);
    if (!contract.ok) {
      logWarn("pdf:read-bytes", contract.error, { errorCode: contract.errorCode });
      return {
        ok: false,
        error: contract.error,
        errorCode: contract.errorCode
      };
    }
    const resolvedPath = contract.value.path;
    const exists = Boolean(resolvedPath && fs.existsSync(resolvedPath));
    const fileSize = exists ? fs.statSync(resolvedPath).size : 0;
    const guard = validatePdfReadBytesRequest(resolvedPath, {
      exists,
      fileSize,
      isOpenPath: isOpenPdfPath(resolvedPath)
    });
    if (!guard.ok) {
      logWarn("pdf:read-bytes", guard.error, {
        pdfPath: resolvedPath,
        errorCode: guard.errorCode
      });
      return guard;
    }
    const buf = fs.readFileSync(resolvedPath);
    return { ok: true, base64: buf.toString("base64") };
  } catch (error) {
    logIpcFailure("pdf:read-bytes", error, { pdfPath });
    return { ok: false, error: `Lecture PDF impossible: ${error.message}` };
  }
});

ipcMain.handle("pdf:unregister-open-path", async (_, pdfPath) => {
  try {
    if (typeof pdfPath !== "string" || !pdfPath.trim()) {
      return { ok: false, error: "Chemin PDF invalide." };
    }
    unregisterOpenPdfPath(pdfPath);
    return { ok: true };
  } catch (error) {
    logIpcFailure("pdf:unregister-open-path", error, { pdfPath });
    return { ok: false, error: "Retrait du chemin ouvert impossible." };
  }
});

/**
 * Dialogue natif « ouvrir un fichier » (réutilisé PDF / HTML).
 * @param {{ name: string, extensions: string[] }[]} filters
 */
async function showOpenFileDialog(filters) {
  if (!mainWindow) return { ok: false, error: "Fenetre principale indisponible." };
  const result = await dialog.showOpenDialog(mainWindow, {
    ...openDirectory.dialogOptions(),
    properties: ["openFile"],
    filters
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, cancelled: true };
  openDirectory.remember(result.filePaths[0]);
  return { ok: true, path: result.filePaths[0] };
}

/**
 * Dialogue natif images raster (sélection multiple).
 */
async function showOpenImagesDialog() {
  if (!mainWindow) return { ok: false, error: "Fenetre principale indisponible." };
  const result = await dialog.showOpenDialog(mainWindow, {
    ...openDirectory.dialogOptions(),
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg"] }]
  });
  if (result.canceled || !result.filePaths?.length) return { ok: false, cancelled: true };
  openDirectory.remember(result.filePaths[0]);
  return { ok: true, paths: result.filePaths };
}

ipcMain.handle("dialog:openPdf", () => showOpenFileDialog([{ name: "PDF", extensions: ["pdf"] }]));

ipcMain.handle("dialog:openHtml", () =>
  showOpenFileDialog([{ name: "HTML", extensions: ["html", "htm"] }])
);

ipcMain.handle("dialog:openImages", () => showOpenImagesDialog());

ipcMain.handle("convert:html-to-pdf", async (_, payload) => {
  try {
    const inputPath = payload && typeof payload === "object" ? payload.inputPath : null;
    const outputPath = payload && typeof payload === "object" ? payload.outputPath : undefined;
    const result = await convertHtmlToPdf(inputPath, outputPath);
    if (!result?.ok) {
      logWarn("convert:html-to-pdf", result?.error || "Conversion échouée", { inputPath });
    }
    return result;
  } catch (error) {
    logIpcFailure("convert:html-to-pdf", error);
    return { ok: false, error: "Échec de la conversion HTML vers PDF." };
  }
});

ipcMain.handle("convert:images-to-pdf", async (_, payload) => {
  try {
    const inputPaths = payload && typeof payload === "object" ? payload.inputPaths : null;
    const outputPath = payload && typeof payload === "object" ? payload.outputPath : undefined;
    const result = await convertImagesToPdf(inputPaths, outputPath, {
      postToPython,
      getPythonHealth
    });
    if (!result?.ok) {
      logWarn("convert:images-to-pdf", result?.error || "Conversion échouée", {
        count: Array.isArray(inputPaths) ? inputPaths.length : 0
      });
    }
    return result;
  } catch (error) {
    logIpcFailure("convert:images-to-pdf", error);
    return { ok: false, error: "Échec de la conversion image vers PDF." };
  }
});

ipcMain.handle("session:save", async (_, payload) => {
  try {
    // Frontière contrat (Ajv, Node-only) AVANT prepareSessionSavePayload (S10 / 50 Mo).
    const contract = validateSessionSaveRequestContract(payload);
    if (!contract.ok) {
      logWarn("session:save", contract.error, { errorCode: contract.errorCode });
      return {
        ok: false,
        error: contract.error,
        errorCode: contract.errorCode
      };
    }
    const prepared = prepareSessionSavePayload(contract.value);
    if (!prepared.ok) {
      logWarn("session:save", prepared.error, { errorCode: prepared.errorCode });
      return prepared;
    }
    const writeStartedAt = Date.now();
    fs.writeFileSync(sessionStatePath, prepared.serialized, "utf8");
    const writeMs = Date.now() - writeStartedAt;
    if (writeMs >= SLOW_MS) {
      logInfo("perf", "ecriture-session-lente", {
        ms: writeMs,
        sizeKo: Math.round(Buffer.byteLength(prepared.serialized, "utf8") / 1024)
      });
    }
    return { ok: true };
  } catch (error) {
    logIpcFailure("session:save", error);
    return { ok: false, error: `Echec sauvegarde session: ${error.message}` };
  }
});

ipcMain.handle("session:load", async () => {
  try {
    if (!fs.existsSync(sessionStatePath)) return { ok: true, data: null };
    const content = fs.readFileSync(sessionStatePath, "utf8");
    return { ok: true, data: JSON.parse(content) };
  } catch (error) {
    try {
      const backupPath = `${sessionStatePath}.corrupted.${Date.now()}`;
      fs.copyFileSync(sessionStatePath, backupPath);
      fs.writeFileSync(
        sessionStatePath,
        JSON.stringify({ tabs: [], activeTabId: null }, null, 2),
        "utf8"
      );
      logWarn("session:load", "Session corrompue récupérée", { backupPath });
      return { ok: true, data: { tabs: [], activeTabId: null }, recovered: true };
    } catch (recoveryError) {
      logIpcFailure("session:load", recoveryError, { original: error.message });
      return { ok: false, error: `Echec chargement session: ${error.message}` };
    }
  }
});

ipcMain.handle("dialog:savePdfAs", async (_, suggestedName) => {
  if (!mainWindow) return { ok: false, error: "Fenetre principale indisponible." };
  const name =
    typeof suggestedName === "string" && suggestedName.trim()
      ? suggestedName.trim()
      : "document_modifie.pdf";
  log("save", "dialog_open", { suggestedName: name });
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Enregistrer sous",
    defaultPath: name,
    filters: [{ name: "PDF", extensions: ["pdf"] }]
  });
  if (result.canceled || !result.filePath) {
    log("save", "dialog_cancelled", {});
    return { ok: false, cancelled: true };
  }
  log("save", "dialog_ok", { path: result.filePath });
  return { ok: true, path: result.filePath };
});

ipcMain.handle("pdf:export-with-annotations", async (_, payload) => {
  try {
    const result = await exportPdfWithAnnotationsMain(payload);
    recordSensitiveExportOutcome(payload, result);
    if (!result?.ok) {
      logError("export", result.error || "Export PDF échoué", {
        input_path: payload?.input_path,
        output_path: payload?.output_path
      });
    }
    return result;
  } catch (error) {
    const fail = { ok: false, error: error?.message || String(error) };
    recordSensitiveExportOutcome(payload, fail);
    logIpcFailure("pdf:export-with-annotations", error, {
      input_path: payload?.input_path,
      output_path: payload?.output_path
    });
    return fail;
  }
});

/**
 * Alloue un path sous os.tmpdir()/editradoc-print/ (ADR-008).
 * Le renderer bake via export-with-annotations vers ce path — pas le dossier source.
 */
ipcMain.handle("pdf:allocate-print-temp", async () => {
  try {
    const filePath = createPrintTempPath();
    if (!isPathInsidePrintTempDir(filePath)) {
      safeUnlinkPrintTemp(filePath);
      return { ok: false, error: "Chemin temp impression invalide." };
    }
    return { ok: true, path: filePath };
  } catch (error) {
    return { ok: false, error: error?.message || String(error) };
  }
});

ipcMain.handle("pdf:discard-print-temp", async (_, payload) => {
  const filePath = String(payload?.path || "").trim();
  if (!filePath || !isPathInsidePrintTempDir(filePath)) {
    return { ok: false, error: "Chemin temp impression refuse." };
  }
  return safeUnlinkPrintTemp(filePath);
});

/**
 * Imprime un PDF baked déjà écrit sous editradoc-print/.
 * E2E (MANI_PDF_E2E=1) : pas de dialogue OS — cleanup immédiat (mock).
 */
ipcMain.handle("pdf:print-baked", async (_, payload) => {
  const filePath = String(payload?.path || "").trim();
  if (!filePath) {
    return { ok: false, error: "Chemin PDF manquant.", tempRemoved: false, sandbox: null };
  }
  if (!isPathInsidePrintTempDir(filePath)) {
    logWarn("pdf:print-baked", "path hors editradoc-print refuse", { filePath });
    return {
      ok: false,
      error: "Impression refusee : chemin hors zone temp.",
      tempRemoved: false,
      sandbox: null
    };
  }
  const pending = listPendingPrintTemps().map((p) => path.resolve(p));
  if (!pending.includes(path.resolve(filePath))) {
    // Tolère un path alloué puis oublié du Set après restart partiel : re-register si fichier existe.
    if (!fs.existsSync(filePath)) {
      return {
        ok: false,
        error: "Fichier PDF temporaire introuvable.",
        tempRemoved: false,
        sandbox: null
      };
    }
  }

  if (process.env.MANI_PDF_E2E === "1") {
    const removed = safeUnlinkPrintTemp(filePath);
    return {
      ok: true,
      printed: false,
      canceledOrFailed: true,
      e2eMock: true,
      sandbox: true,
      tempRemoved: removed.ok
    };
  }

  try {
    return await printBakedPdf(filePath);
  } catch (error) {
    safeUnlinkPrintTemp(filePath);
    return {
      ok: false,
      error: error?.message || String(error),
      tempRemoved: !fs.existsSync(filePath),
      sandbox: null
    };
  }
});

ipcMain.handle("job:create", async (_, input) => {
  // Frontière contrat (Ajv) AVANT validateJobPayload (existence disque + S1 path-guard).
  const contract = validateJobCreateRequestContract(input);
  if (!contract.ok) {
    logWarn("job:create", contract.error, { errorCode: contract.errorCode });
    return {
      ok: false,
      error: contract.error,
      errorCode: contract.errorCode
    };
  }
  const jobType = contract.value.type;
  const payload = contract.value.payload;
  const validationError = validateJobPayload(jobType, payload);
  if (validationError) {
    logWarn("job:create", validationError, { jobType });
    return { ok: false, error: validationError };
  }
  const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  jobs.push({
    id,
    type: jobType,
    payload,
    status: "queued",
    progress: 0,
    error: null,
    result: null,
    createdAt: Date.now(),
    retryCount: 0
  });
  persistJobs();
  return { ok: true, id };
});

ipcMain.handle("job:list", async () => ({ ok: true, jobs }));
ipcMain.handle("python:health", async () => getPythonHealth());
ipcMain.handle("job:cancel", async (_, id) => {
  const job = jobs.find((j) => j.id === id);
  if (!job) return { ok: false, error: "Job introuvable." };
  if (job.status === "succeeded" || job.status === "failed")
    return { ok: false, error: "Job deja termine." };
  if (job.status === "running")
    return { ok: false, error: "Annulation d'un job running non supportee." };
  job.status = "cancelled";
  job.progress = 100;
  persistJobs();
  return { ok: true };
});
ipcMain.handle("job:retry", async (_, id) => {
  const job = jobs.find((j) => j.id === id);
  if (!job) return { ok: false, error: "Job introuvable." };
  if (job.status !== "failed" && job.status !== "cancelled") {
    return { ok: false, error: "Retry autorise seulement pour failed/cancelled." };
  }
  job.status = "queued";
  job.progress = 0;
  job.error = null;
  job.result = null;
  job.retryCount = (job.retryCount || 0) + 1;
  persistJobs();
  return { ok: true };
});
ipcMain.handle("app:notify-ui-language", async (_, lang) => {
  const key = String(lang || "fr").toLowerCase();
  uiLanguage = MENU_I18N[key] ? key : "fr";
  try {
    createMenu();
  } catch (error) {
    logWarn("i18n:menu", String(error?.message || error));
  }
  warmSpellcheckDictionariesBackground("ui-language");
  return { ok: true, language: uiLanguage };
});

function notifyUpdateStatus(status) {
  try {
    mainWindow?.webContents?.send?.("update:status-changed", status ?? null);
  } catch {
    /* intentional: update status IPC best-effort */
  }
}

async function scheduleStartupUpdateCheck() {
  if (isMicrosoftStoreBuild()) return;
  const settings = appSettings.getUpdateSettings();
  if (!settings.checkUpdatesOnStartup) return;
  try {
    const status = await checkForUpdates({ force: false });
    notifyUpdateStatus(status);
  } catch (error) {
    logWarn("update", "startup_check_failed", { error: error?.message || String(error) });
  }
}

ipcMain.handle("app:get-build-info", async () => getBuildInfoPayload());

ipcMain.handle("update:get-status", async () => ({ ok: true, status: getUpdateStatus() }));

ipcMain.handle("update:check-now", async () => {
  if (isMicrosoftStoreBuild()) {
    const status = {
      ok: true,
      skipped: true,
      reason: "MICROSOFT_STORE",
      updateAvailable: false,
      downloadUrl: null
    };
    return { ok: true, status };
  }
  try {
    const status = await checkForUpdates({ force: true });
    notifyUpdateStatus(status);
    return { ok: true, status };
  } catch (error) {
    const msg = error?.message || String(error);
    logWarn("update", "manual_check_failed", { error: msg });
    return { ok: false, error: msg };
  }
});

ipcMain.handle("update:get-settings", async () => ({
  ok: true,
  settings: appSettings.getUpdateSettings()
}));

ipcMain.handle("update:set-settings", async (_, payload) => {
  if (isMicrosoftStoreBuild()) {
    return {
      ok: true,
      settings: { ...appSettings.getUpdateSettings(), checkUpdatesOnStartup: false }
    };
  }
  const enabled = Boolean(payload?.checkUpdatesOnStartup);
  appSettings.setCheckUpdatesOnStartup(enabled);
  if (enabled) {
    scheduleStartupUpdateCheck().catch(() => {});
  }
  return { ok: true, settings: appSettings.getUpdateSettings() };
});

ipcMain.handle("settings:get-log-file", async () =>
  appSettings.getLogFileSettingsInfo(getLogFilePath)
);

ipcMain.handle("settings:set-log-file", async (_, payload) => {
  const nextPath = payload?.path;
  if (nextPath == null || nextPath === "") {
    appSettings.setCustomLogFilePath(null);
    reloadLogConfiguration();
    const effective = getLogFilePath();
    logInfo("settings", "Chemin du journal réinitialisé", { path: effective });
    return { ok: true, path: effective };
  }
  const saved = appSettings.setCustomLogFilePath(String(nextPath));
  if (!saved.ok) {
    logWarn("settings", saved.error || "Chemin journal invalide", { path: nextPath });
    return saved;
  }
  reloadLogConfiguration();
  const effective = getLogFilePath();
  logInfo("settings", "Chemin du journal mis à jour", { path: effective });
  return { ok: true, path: effective };
});

ipcMain.handle("dialog:chooseLogFile", async (_, payload) => {
  if (!mainWindow) return { ok: false, error: "Fenetre principale indisponible." };
  const currentPath =
    typeof payload?.currentPath === "string" && payload.currentPath.trim()
      ? payload.currentPath.trim()
      : getLogFilePath();
  const dialogTitle =
    typeof payload?.title === "string" && payload.title.trim()
      ? payload.title.trim()
      : getMenuStrings(uiLanguage).logFileDialogTitle;
  const result = await dialog.showSaveDialog(mainWindow, {
    title: dialogTitle,
    defaultPath: currentPath,
    filters: [{ name: "Journal texte", extensions: ["txt", "log"] }]
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, cancelled: true };
  }
  return { ok: true, path: result.filePath };
});

ipcMain.handle("sensitive:list", async () => ({
  ok: true,
  actions: getSensitiveActionsLog().getActions()
}));

/** Créé après app ready (getAppMetrics). */
let samplePerfSystem = null;

function handleLogEventPayload(payload) {
  const level = String(payload?.level || "info").toLowerCase();
  const scope = String(payload?.scope || "renderer");
  const message = String(payload?.message || "event");
  const rawData = payload?.data ?? null;
  if (scope === "export-audit") {
    if (!isExportAuditEnabledEffective()) return;
    logExportAudit(scope, message, rawData);
    return;
  }
  // Lenteur signalée par l'interface : on ajoute l'état du PC au même moment.
  const data =
    scope === "perf" && samplePerfSystem ? { ...rawData, system: samplePerfSystem() } : rawData;
  if (level === "error") logError(scope, message, data);
  else if (level === "warn") logWarn(scope, message, data);
  else if (level === "debug") logDebug(scope, message, data);
  else logInfo(scope, message, data);
}

ipcMain.handle("log:event", async (_, payload) => {
  handleLogEventPayload(payload);
  return { ok: true };
});

ipcMain.handle("log:renderer", async (_, payload) => {
  if (payload?.message === "save") {
    const step = payload?.data?.step || "event";
    const data = payload?.data ?? null;
    if (/abort|fail|error|exception/i.test(step)) {
      logError("renderer:save", step, data);
    } else if (/warn/i.test(step)) {
      logWarn("renderer:save", step, data);
    } else {
      logInfo("renderer:save", step, data);
    }
    return { ok: true };
  }
  handleLogEventPayload({
    level: payload?.level || "info",
    scope: payload?.scope || "renderer",
    message: payload?.message || "event",
    data: payload?.data ?? null
  });
  return { ok: true };
});

ipcMain.handle("window:is-fullscreen", () => {
  try {
    const full = Boolean(mainWindow?.isFullScreen?.());
    const maximized = Boolean(mainWindow?.isMaximized?.());
    return { ok: true, full, maximized };
  } catch {
    return { ok: false, full: false, maximized: false };
  }
});

ipcMain.handle("app:quit", () => {
  app.quit();
  return { ok: true };
});

ipcMain.handle("shell:openExternal", async (_, url) => {
  try {
    const u = String(url || "").trim();
    if (!u) return { ok: false, error: "URL vide." };
    // Whitelist minimale: éviter file:// et protocoles exotiques.
    if (!/^https?:\/\//i.test(u)) return { ok: false, error: "URL non supportée." };
    await shell.openExternal(u);
    return { ok: true };
  } catch (error) {
    logIpcFailure("shell:openExternal", error, { url });
    return { ok: false, error: error?.message || String(error) };
  }
});

ipcMain.handle("spellcheck:set-languages", async (_, input) => {
  const raw = Array.isArray(input) ? input : [input];
  const langs = raw.map(normalizeSpellcheckLanguage).filter(Boolean);
  // Défense: on n'applique rien si invalide.
  if (!langs.length) return { ok: false, error: "Langue de correcteur invalide." };
  try {
    const wc = mainWindow?.webContents;
    const ses = wc?.session;
    if (!ses?.setSpellCheckerLanguages) {
      return { ok: false, error: "Spellchecker non supporté." };
    }
    ses.setSpellCheckerLanguages(langs);
    return { ok: true, languages: langs };
  } catch {
    return { ok: false, error: "Impossible d'appliquer la langue du correcteur." };
  }
});

ipcMain.handle("spellcheck:analyze", async (_, payload) => {
  const text = payload?.text != null ? String(payload.text) : "";
  const lang = normalizeSpellcheckLanguage(payload?.lang) || "fr-FR";
  const diagEnabled = process.env.MANI_PDF_SPELLCHECK_DIAG === "1";
  const started = performance.now();
  try {
    const personalWords = await listPersonalSpellWords();
    const result = await spellcheckClient.analyze({ lang, text, personalWords, diag: diagEnabled });
    if (result.reason === "no-dict") {
      logWarn("spellcheck", "moteur indisponible (dictionnaire non chargé)", {
        lang,
        textLen: text.length
      });
    }
    if (result._diag) result._diag.totalHandlerMs = performance.now() - started;
    return result;
  } catch (e) {
    logWarn("spellcheck", "analyze exception", { message: e?.message || String(e) });
    return { ok: false, errors: [], reason: "exception" };
  }
});

ipcMain.handle("spellcheck:suggest", async (_, payload) => {
  const word = String(payload?.word || "").trim();
  const lang = normalizeSpellcheckLanguage(payload?.lang) || "fr-FR";
  if (!word || word.length > 100) return { ok: false, suggestions: [] };
  try {
    const personalWords = await listPersonalSpellWords();
    return await spellcheckClient.suggest({ lang, word, personalWords });
  } catch (e) {
    logWarn("spellcheck", "suggest exception", { message: e?.message || String(e) });
    return { ok: false, suggestions: [], reason: "exception" };
  }
});

ipcMain.handle("spellcheck:add-word", async (_, payload) => {
  const w = String(payload?.word || "").trim();
  if (!w) return { ok: false };
  const ses = mainWindow?.webContents?.session;
  if (!ses?.addWordToSpellCheckerDictionary) return { ok: false };
  try {
    const ok = ses.addWordToSpellCheckerDictionary(w);
    reloadSpellcheckDictionaries("personal-dict-add");
    return { ok: Boolean(ok) };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle("spellcheck:remove-word", async (_, payload) => {
  const w = String(payload?.word || "").trim();
  if (!w) return { ok: false };
  const ses = mainWindow?.webContents?.session;
  if (!ses?.removeWordFromSpellCheckerDictionary) return { ok: false };
  try {
    const ok = ses.removeWordFromSpellCheckerDictionary(w);
    reloadSpellcheckDictionaries("personal-dict-remove");
    return { ok: Boolean(ok) };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle("spellcheck:is-custom-word", async (_, payload) => {
  const w = String(payload?.word || "").trim();
  if (!w) return { ok: false, inDictionary: false };
  const ses = mainWindow?.webContents?.session;
  if (!ses?.listWordsInSpellCheckerDictionary) return { ok: false, inDictionary: false };
  try {
    const words = await ses.listWordsInSpellCheckerDictionary();
    const lower = w.toLowerCase();
    const inDictionary = words.some((x) => String(x).toLowerCase() === lower);
    return { ok: true, inDictionary };
  } catch {
    return { ok: false, inDictionary: false };
  }
});

// Instance unique : une 2e instance tuerait le service Python de la 1re (port 8765 fixe).
const hasSingleInstanceLock = acquireSingleInstanceLock(app, process.env);
if (hasSingleInstanceLock) {
  app.on("second-instance", () => focusExistingWindow(mainWindow));
} else {
  app.quit();
}

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  logStartupBanner();
  samplePerfSystem = createSystemSampler(app);
  // Rafraîchit la référence : le % CPU journalisé porte sur les dernières secondes.
  setInterval(samplePerfSystem, 5000).unref();
  watchEventLoopLag((ms) => {
    logInfo("perf", "processus-principal-bloque", { ms, system: samplePerfSystem() });
  });
  loadSensitiveLog();
  loadJobs();
  loadRecentPdfs();
  // ADR-008 : orphelins print-*.pdf après crash (registre mémoire perdu)
  try {
    const sweep = sweepOrphanPrintTemps({ forceAll: true });
    if (sweep.removed.length > 0) {
      logInfo("pdf-print:sweep", "Orphelins impression purgés au boot", {
        removed: sweep.removed.length
      });
    }
  } catch (err) {
    logWarn("pdf-print:sweep", err?.message || String(err));
  }
  createWindow();
  createMenu();
  warmSpellcheckDictionariesBackground("app-boot");
  startAutosave();
  startPythonService().catch((err) => {
    logError("python:start", err?.message || String(err));
  });
  jobQueueIntervalId = setInterval(processJobQueue, 500);
  scheduleStartupUpdateCheck().catch(() => {});
});

app.on("before-quit", () => {
  stopBackgroundTimers();
  try {
    unlinkAllPendingPrintTemps();
  } catch {
    /* intentional: cleanup print temps best-effort on quit */
  }
});

app.on("will-quit", () => {
  spellcheckClient.dispose().catch(() => {});
  stopPythonService();
});

app.on("window-all-closed", () => {
  stopPythonService();
  if (process.platform !== "darwin") app.quit();
});

process.on("uncaughtException", (err) => {
  logError("fatal", "uncaughtException", { message: err.message, stack: err.stack });
});

process.on("unhandledRejection", (reason) => {
  const r =
    reason instanceof Error
      ? { message: reason.message, stack: reason.stack }
      : { reason: typeof reason === "string" ? reason : JSON.stringify(reason) };
  logError("fatal", "unhandledRejection", r);
});

app.on("render-process-gone", (_event, _webContents, details) => {
  logError("app:render-process-gone", "Processus renderer terminé", details || {});
});

app.on("child-process-gone", (_event, details) => {
  logError("app:child-process-gone", "Processus enfant terminé", details || {});
});

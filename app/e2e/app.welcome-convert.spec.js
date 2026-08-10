/**
 * Écran d'accueil : ouverture PDF + conversion HTML/image depuis les boutons welcome.
 */
const { test, expect, _electron: electron } = require("./editra-test");
const electronPath = require("electron");
const path = require("path");
const fs = require("fs");
const e2eCi = require("./electron-ci-env");
const {
  assertHtmlToPdfCreatedWithoutError,
  cleanupGeneratedPdf,
  waitForPdfPagesRendered
} = require("./helpers");

const repoRoot = path.resolve(process.cwd(), "..");
const pdfFixture = path.join(repoRoot, "tests", "formulaire_test.pdf");
const htmlFixture = path.join(__dirname, "fixtures", "html", "html-convert-minimal.html");
const htmlOutPdf = path.join(__dirname, "fixtures", "html", "html-convert-minimal.pdf");
const raptorPng = path.join(repoRoot, "tests", "raptor.png");
const imageOutPdf = path.join(repoRoot, "tests", "raptor.pdf");

const DELETE_OUTPUT_PDF = true;

async function launchWelcomeApp(envExtra = {}) {
  const app = await electron.launch({
    executablePath: electronPath,
    args: e2eCi.electronLaunchArgs(),
    timeout: e2eCi.electronLaunchTimeoutMs(),
    env: e2eCi.mergeProcessEnv({
      ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
      MANI_PDF_E2E: "1",
      ...envExtra
    })
  });
  const page = await app.firstWindow({ timeout: e2eCi.electronFirstWindowTimeoutMs() });
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(
    () =>
      !!window.maniPdfApi &&
      !!window.__editifyHtmlConvert &&
      !!window.__editifyImageConvert &&
      !!window.__maniE2E?.setLanguage,
    null,
    { timeout: 90000, polling: 250 }
  );
  return { app, page };
}

test.beforeAll(() => {
  if (!fs.existsSync(pdfFixture)) {
    throw new Error(`Fixture PDF introuvable: ${pdfFixture}`);
  }
  if (!fs.existsSync(htmlFixture)) {
    throw new Error(`Fixture HTML introuvable: ${htmlFixture}`);
  }
  const fallbackPng = path.join(process.cwd(), "public", "miniature_no_bg.png");
  if (!fs.existsSync(raptorPng)) {
    if (!fs.existsSync(fallbackPng)) {
      throw new Error(`Fixture image introuvable: ${raptorPng}`);
    }
    fs.mkdirSync(path.dirname(raptorPng), { recursive: true });
    fs.copyFileSync(fallbackPng, raptorPng);
  }
});

test("welcome: écran visible sans onglet, bouton PDF, clic → PDF ouvert → écran masqué", async () => {
  const { app, page } = await launchWelcomeApp({
    MANI_PDF_E2E_PDF_PATH: pdfFixture
  });

  try {
    await page.evaluate(() => window.__maniE2E.setLanguage("en"));
    await expect(page.locator("#welcomeScreen")).toBeVisible();
    await expect(page.locator("#welcomeScreen")).not.toHaveClass(/hidden/);
    await expect(page.locator("#welcomeOpenPdfBtn")).toBeVisible();
    await expect(page.locator("#welcomeOpenPdfBtn")).toContainText("Open PDF");

    await page.locator("#welcomeOpenPdfBtn").click();
    await expect(page.locator("#tabs .tab")).toHaveCount(1, { timeout: 30000 });
    await waitForPdfPagesRendered(page);
    await expect(page.locator("#welcomeScreen")).toHaveClass(/hidden/);
  } finally {
    await e2eCi.closeElectronApp(app);
  }
});

test("welcome: boutons HTML et image visibles au démarrage", async () => {
  const { app, page } = await launchWelcomeApp();

  try {
    await page.evaluate(() => window.__maniE2E.setLanguage("en"));
    await expect(page.locator("#welcomeOpenHtmlBtn")).toBeVisible();
    await expect(page.locator("#welcomeOpenImageBtn")).toBeVisible();
    await expect(page.locator("#welcomeOpenHtmlBtn")).toContainText("Open HTML to convert");
    await expect(page.locator("#welcomeOpenImageBtn")).toContainText("Open image(s) to convert");
  } finally {
    await e2eCi.closeElectronApp(app);
  }
});

test("welcome: clic HTML → conversion → onglet PDF ouvert", async () => {
  if (DELETE_OUTPUT_PDF && fs.existsSync(htmlOutPdf)) fs.unlinkSync(htmlOutPdf);

  const { app, page } = await launchWelcomeApp({
    MANI_PDF_E2E_HTML_PATH: htmlFixture
  });

  try {
    await expect(page.locator("#welcomeScreen")).toBeVisible();
    await page.locator("#welcomeOpenHtmlBtn").click();
    await waitForPdfPagesRendered(page);
    assertHtmlToPdfCreatedWithoutError(expect, { ok: true, outputPath: htmlOutPdf }, htmlOutPdf);
    await expect(page.locator("#welcomeScreen")).toHaveClass(/hidden/);
    await expect(page.locator("#tabs .tab")).toHaveCount(1);
  } finally {
    await e2eCi.closeElectronApp(app);
    cleanupGeneratedPdf(htmlOutPdf, DELETE_OUTPUT_PDF);
  }
});

test("welcome: clic image → conversion → onglet PDF ouvert", async () => {
  if (DELETE_OUTPUT_PDF && fs.existsSync(imageOutPdf)) fs.unlinkSync(imageOutPdf);

  const { app, page } = await launchWelcomeApp({
    MANI_PDF_E2E_IMAGE_PATHS: JSON.stringify([raptorPng])
  });

  try {
    await expect
      .poll(async () => page.evaluate(() => window.maniPdfApi.pythonHealth()), {
        timeout: 60000,
        message: "Service Python requis pour la conversion image."
      })
      .toMatchObject({ ok: true, export_ready: true });

    await expect(page.locator("#welcomeScreen")).toBeVisible();
    await page.locator("#welcomeOpenImageBtn").click();
    await waitForPdfPagesRendered(page);
    assertHtmlToPdfCreatedWithoutError(expect, { ok: true, outputPath: imageOutPdf }, imageOutPdf);
    await expect(page.locator("#welcomeScreen")).toHaveClass(/hidden/);
    await expect(page.locator("#tabs .tab")).toHaveCount(1);
  } finally {
    await e2eCi.closeElectronApp(app);
    cleanupGeneratedPdf(imageOutPdf, DELETE_OUTPUT_PDF);
  }
});

test("welcome: libellés convert en PT après changement langue", async () => {
  const { app, page } = await launchWelcomeApp();

  try {
    await page.evaluate(() => window.__maniE2E.setLanguage("pt"));
    await expect(page.locator("#welcomeOpenHtmlBtn")).toContainText("Abrir HTML para converter");
    await expect(page.locator("#welcomeOpenImageBtn")).toContainText(
      "Abrir imagem(ns) para converter"
    );
    await expect(page.locator("#welcomeSubtitle")).toContainText("HTML");
  } finally {
    await e2eCi.closeElectronApp(app);
  }
});

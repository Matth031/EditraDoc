/**
 * Non-régression : un texte affiché sur une ligne ne doit recevoir aucun retour à la ligne à l'export.
 */
const { test, expect, _electron: electron } = require("./editra-test");
const electronPath = require("electron");
const path = require("path");
const e2eCi = require("./electron-ci-env");
const { waitForPdfPagesRendered, openPdfFromMenu } = require("./helpers");

const pdfFixture = path.resolve(process.cwd(), "..", "tests", "formulaire_test.pdf");

// Dernier mot rejeté, espaces multiples, paires crénées (AV, To, LT).
const CASES = [
  "Production de documents de formation",
  "ASSUREUR    ABC1234567",
  "AVANT AVANT AVANT Type To Wave LT"
];

test("export texte : aucune coupure ajoutée, cadre assez large même sélectionné", async () => {
  const app = await electron.launch({
    executablePath: electronPath,
    args: e2eCi.electronLaunchArgs(),
    timeout: e2eCi.electronLaunchTimeoutMs(),
    env: e2eCi.mergeProcessEnv({
      ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
      MANI_PDF_E2E: "1",
      MANI_PDF_E2E_PDF_PATH: pdfFixture
    })
  });
  try {
    const page = await app.firstWindow({ timeout: e2eCi.electronFirstWindowTimeoutMs() });
    await page.waitForFunction(() => window.__maniE2E?.peekExportPayloadForTest, null, {
      timeout: 90000,
      polling: 250
    });
    await openPdfFromMenu(app, page, pdfFixture);
    await waitForPdfPagesRendered(page);

    for (const plain of CASES) {
      // La zone injectée reste sélectionnée (poignées présentes), avec un cadre trop étroit.
      const id = await page.evaluate(
        (text) => window.__maniE2E.injectTextForTest({ plain: text, w: 40, fontSize: 20 }),
        plain
      );
      expect(id).toBeTruthy();
      const payload = await page.evaluate(() => window.__maniE2E.peekExportPayloadForTest());
      expect(payload.ok).toBe(true);
      const item = Object.values(payload.annotationsByPage)
        .flat()
        .find((a) => a.id === id);
      expect(item.textHtml).not.toMatch(/<\s*(br|div)\b/i);
      const textWidth = await page.evaluate((text) => {
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = "20px Arial";
        ctx.fontKerning = "none";
        return ctx.measureText(text).width;
      }, plain);
      expect(item.canvas_w - 2 * item.padding).toBeGreaterThanOrEqual(textWidth - 1);
    }
  } finally {
    await e2eCi.closeElectronApp(app);
  }
});

/**
 * Tests validation AppxManifest + canal Microsoft Store.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { validateAppxManifestXml } = require("../scripts/validate-appx-manifest.mjs");
const { isMicrosoftStoreBuild } = require("../src/lib/distribution-channel");
const { checkForUpdates, resetUpdateStatusForTests } = require("../src/main/lib/update-check");

const expected = {
  packageIdentityName: "MindRampart.Editradoc",
  publisher: "CN=481524FD-B717-430C-9585-AC3667FB6BCD",
  publisherDisplayName: "MindRampart",
  displayName: "EditraDoc"
};

const SAMPLE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap rescap">
  <Identity Name="MindRampart.Editradoc"
    Publisher="CN=481524FD-B717-430C-9585-AC3667FB6BCD"
    Version="1.1.5.0"
    ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>EditraDoc</DisplayName>
    <PublisherDisplayName>MindRampart</PublisherDisplayName>
  </Properties>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>`;

test("validateAppxManifestXml accepte un manifeste Store conforme", () => {
  const r = validateAppxManifestXml(SAMPLE_MANIFEST, expected);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.fields.identityName, "MindRampart.Editradoc");
  assert.equal(r.fields.processorArchitecture, "x64");
  assert.equal(r.fields.version, "1.1.5.0");
  assert.equal(r.fields.runFullTrust, "present");
});

test("validateAppxManifestXml accepte Publisher entre guillemets simples (electron-builder)", () => {
  const singleQuotePublisher = SAMPLE_MANIFEST.replace(
    'Publisher="CN=481524FD-B717-430C-9585-AC3667FB6BCD"',
    "Publisher='CN=481524FD-B717-430C-9585-AC3667FB6BCD'"
  );
  const r = validateAppxManifestXml(singleQuotePublisher, expected);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.fields.publisher, expected.publisher);
});

test("validateAppxManifestXml rejette MindRampart.EditraDoc (casse incorrecte)", () => {
  const bad = SAMPLE_MANIFEST.replace("MindRampart.Editradoc", "MindRampart.EditraDoc");
  const r = validateAppxManifestXml(bad, expected);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("MindRampart.EditraDoc")));
});

test("store-identity.json et electron-builder.store.yml alignés", () => {
  const identity = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "build-resources", "store-identity.json"), "utf8")
  );
  const storeYaml = fs.readFileSync(
    path.join(__dirname, "..", "electron-builder.store.yml"),
    "utf8"
  );
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")
  );

  assert.equal(identity.packageIdentityName, "MindRampart.Editradoc");
  assert.match(storeYaml, /identityName:\s*MindRampart\.Editradoc\b/);
  assert.doesNotMatch(storeYaml, /MindRampart\.EditraDoc/);
  assert.match(storeYaml, /asarUnpack:/);
  assert.match(storeYaml, /python\/\*\*\/\*/);
  assert.match(storeYaml, /THIRD-PARTY-NOTICES\.txt/);
  const winTarget = packageJson.build?.win?.target;
  const kinds = (Array.isArray(winTarget) ? winTarget : [winTarget]).map((t) =>
    typeof t === "string" ? t : t.target
  );
  assert.deepEqual(kinds, ["nsis"]);
  assert.equal(packageJson.build.appx, undefined);
});

test("checkForUpdates skip MICROSOFT_STORE quand process.windowsStore est true", async () => {
  const prev = process.windowsStore;
  process.windowsStore = true;
  resetUpdateStatusForTests();
  try {
    const status = await checkForUpdates({ force: true }, { getInstalledVersion: () => "1.1.5" });
    assert.equal(status.skipped, true);
    assert.equal(status.reason, "MICROSOFT_STORE");
    assert.equal(status.updateAvailable, false);
    assert.equal(status.downloadUrl, null);
  } finally {
    if (prev === undefined) delete process.windowsStore;
    else process.windowsStore = prev;
    resetUpdateStatusForTests();
  }
});

test("isMicrosoftStoreBuild reflète process.windowsStore", () => {
  const prev = process.windowsStore;
  process.windowsStore = true;
  assert.equal(isMicrosoftStoreBuild(), true);
  delete process.windowsStore;
  assert.equal(isMicrosoftStoreBuild(), false);
  if (prev !== undefined) process.windowsStore = prev;
});

/**
 * Validation AppxManifest.xml (package final ou fichier extrait).
 * Utilisé par dist-win-store.mjs et les tests node.
 */
import fs from "node:fs";

const FOUR_PART_VERSION = /^\d+\.\d+\.\d+\.\d+$/;

/**
 * @param {string} xml
 * @param {object} expected
 * @param {string} expected.packageIdentityName
 * @param {string} expected.publisher
 * @param {string} expected.publisherDisplayName
 * @param {string} expected.displayName
 * @returns {{ ok: boolean, errors: string[], fields: Record<string, string | null> }}
 */
export function validateAppxManifestXml(xml, expected) {
  /** @param {string} tag @param {string} name */
  function attr(tag, name) {
    const re = new RegExp(`<${tag}[^>]*\\b${name}=["']([^"']*)["']`, "i");
    const m = xml.match(re);
    return m?.[1] ?? null;
  }

  /** @param {string} tag */
  function elementText(tag) {
    const re = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "i");
    const m = xml.match(re);
    return m?.[1]?.trim() ?? null;
  }

  const fields = {
    identityName: attr("Identity", "Name"),
    publisher: attr("Identity", "Publisher"),
    processorArchitecture: attr("Identity", "ProcessorArchitecture"),
    version: attr("Identity", "Version"),
    displayName: elementText("DisplayName"),
    publisherDisplayName: elementText("PublisherDisplayName"),
    runFullTrust: /<rescap:Capability[^>]*Name="runFullTrust"/i.test(xml) ? "present" : null
  };

  const errors = [];
  const identityChecks = [
    ["Package/Identity/Name", fields.identityName, expected.packageIdentityName],
    ["Package/Identity/Publisher", fields.publisher, expected.publisher],
    ["Package/Properties/DisplayName", fields.displayName, expected.displayName],
    [
      "Package/Properties/PublisherDisplayName",
      fields.publisherDisplayName,
      expected.publisherDisplayName
    ]
  ];

  for (const [label, actual, want] of identityChecks) {
    if (actual !== want) {
      errors.push(`${label}: got "${actual ?? ""}", expected "${want}"`);
    }
  }

  if (fields.identityName === "MindRampart.EditraDoc") {
    errors.push(
      'Package/Identity/Name incorrect: "MindRampart.EditraDoc" (casse Partner Center requise: MindRampart.Editradoc)'
    );
  }

  const arch = String(fields.processorArchitecture || "").toLowerCase();
  if (arch !== "x64" && arch !== "neutral") {
    errors.push(
      `Package/Identity/@ProcessorArchitecture: got "${fields.processorArchitecture ?? ""}", expected x64`
    );
  }

  if (!fields.version || !FOUR_PART_VERSION.test(fields.version)) {
    errors.push(
      `Package/Identity/@Version: got "${fields.version ?? ""}", expected major.minor.build.revision (ex. 1.1.5.0)`
    );
  }

  if (!fields.runFullTrust) {
    errors.push('Capabilities: rescap:Capability Name="runFullTrust" manquant');
  }

  return { ok: errors.length === 0, errors, fields };
}

/**
 * @param {string} manifestPath
 * @param {object} expected
 */
export function validateAppxManifestFile(manifestPath, expected) {
  const xml = fs.readFileSync(manifestPath, "utf8");
  return validateAppxManifestXml(xml, expected);
}

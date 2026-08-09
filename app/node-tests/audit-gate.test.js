/**
 * Tests unitaires — logique allowlist de la gate audit (sans appeler npm audit).
 * CJS + import() dynamique du module ESM scripts/run-audit-gate.mjs.
 */
const assert = require("node:assert/strict");
const { describe, test } = require("node:test");

describe("run-audit-gate allowlist", () => {
  test("normalizeAdvisoryId extrait GHSA depuis l'URL", async () => {
    const { normalizeAdvisoryId } = await import("../scripts/run-audit-gate.mjs");
    assert.equal(
      normalizeAdvisoryId("https://github.com/advisories/GHSA-hq66-cqwq-w95j", null),
      "GHSA-hq66-cqwq-w95j"
    );
  });

  test("collectFailingAdvisories ignore moderate et via string", async () => {
    const { collectFailingAdvisories } = await import("../scripts/run-audit-gate.mjs");
    const advisories = collectFailingAdvisories({
      vulnerabilities: {
        dompurify: {
          via: [
            {
              source: 1,
              name: "dompurify",
              title: "moderate xss",
              severity: "moderate",
              url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc"
            }
          ]
        },
        electron: {
          via: [
            "minimatch",
            {
              source: 2,
              name: "electron",
              title: "high issue",
              severity: "high",
              url: "https://github.com/advisories/GHSA-jm7p-cc5g-qwxx"
            }
          ]
        }
      }
    });
    assert.equal(advisories.length, 1);
    assert.equal(advisories[0].id, "GHSA-jm7p-cc5g-qwxx");
    assert.equal(advisories[0].package, "electron");
  });

  test("partitionAdvisories : allowlist active vs nouvelle vs expirée", async () => {
    const { partitionAdvisories } = await import("../scripts/run-audit-gate.mjs");
    const advisories = [
      {
        id: "GHSA-tracked-aaaa-bbbb",
        package: "electron",
        severity: "high",
        title: "tracked",
        url: "https://github.com/advisories/GHSA-tracked-aaaa-bbbb"
      },
      {
        id: "GHSA-new-cccc-dddd",
        package: "undici",
        severity: "high",
        title: "new",
        url: "https://github.com/advisories/GHSA-new-cccc-dddd"
      },
      {
        id: "GHSA-old-eeee-ffff",
        package: "fast-uri",
        severity: "high",
        title: "expired",
        url: "https://github.com/advisories/GHSA-old-eeee-ffff"
      }
    ];
    const { blocked, allowed } = partitionAdvisories(
      advisories,
      [
        {
          id: "GHSA-tracked-aaaa-bbbb",
          ticket: "PR-SECU-ELECTRON",
          reviewBy: "2099-01-01",
          reason: "tracked"
        },
        {
          id: "GHSA-old-eeee-ffff",
          ticket: "PR-SECU-ELECTRON",
          reviewBy: "2020-01-01",
          reason: "expired entry"
        }
      ],
      "2026-08-09"
    );
    assert.equal(blocked.length, 2);
    assert.ok(blocked.some((b) => b.id === "GHSA-new-cccc-dddd"));
    assert.ok(blocked.some((b) => b.id === "GHSA-old-eeee-ffff"));
    assert.equal(allowed.filter((a) => !a.expired).length, 1);
    assert.equal(allowed.filter((a) => a.expired).length, 1);
  });
});

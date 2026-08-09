/**
 * Gate npm audit intelligente (équivalent warn→strict / allowlist).
 *
 * - Exécute `npm audit --json`
 * - Échoue sur toute vulnérabilité high/critical dont l'advisory n'est pas
 *   dans audit-allowlist.json, ou dont l'entrée allowlist a dépassé reviewBy
 * - Les entrées allowlist doivent référencer un ticket/chantier (ex. PR-SECU-ELECTRON)
 *
 * Usage :
 *   node scripts/run-audit-gate.mjs
 *   node scripts/run-audit-gate.mjs --print-json
 *
 * Exit : 0 si OK (éventuellement avec allowlist active), 1 sinon.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(__dirname, "..");
const allowlistPath = path.join(appRoot, "audit-allowlist.json");

const FAIL_LEVELS = new Set(["high", "critical"]);

/** @param {string} url @param {unknown} source */
export function normalizeAdvisoryId(url, source) {
  const fromUrl = String(url || "").match(/GHSA-[a-z0-9-]+/i);
  if (fromUrl) {
    return `GHSA-${fromUrl[0].slice(5).toLowerCase()}`;
  }
  if (source != null && String(source).trim()) {
    return `SOURCE-${String(source).trim()}`;
  }
  return "";
}

/**
 * @param {unknown} auditJson
 * @returns {{ id: string, package: string, severity: string, title: string, url: string }[]}
 */
export function collectFailingAdvisories(auditJson) {
  /** @type {{ id: string, package: string, severity: string, title: string, url: string }[]} */
  const out = [];
  const vulns = auditJson && typeof auditJson === "object" ? auditJson.vulnerabilities : null;
  if (!vulns || typeof vulns !== "object") return out;

  for (const [pkgName, entry] of Object.entries(vulns)) {
    if (!entry || typeof entry !== "object") continue;
    const via = Array.isArray(entry.via) ? entry.via : [];
    for (const item of via) {
      if (!item || typeof item !== "object") continue;
      const severity = String(item.severity || "").toLowerCase();
      if (!FAIL_LEVELS.has(severity)) continue;
      const url = String(item.url || "");
      const id = normalizeAdvisoryId(url, item.source) || `SOURCE-${pkgName}`;
      out.push({
        id,
        package: String(item.name || pkgName),
        severity,
        title: String(item.title || ""),
        url
      });
    }
  }

  const seen = new Set();
  return out.filter((a) => {
    const k = `${a.id}|${a.package}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * @param {{ id: string, package: string, severity: string, title: string, url: string }[]} advisories
 * @param {{ id: string, package?: string, ticket?: string, reviewBy?: string, reason?: string }[]} allowlist
 * @param {string} todayIso YYYY-MM-DD
 */
export function partitionAdvisories(advisories, allowlist, todayIso) {
  /** @type {Map<string, { id: string, package?: string, ticket?: string, reviewBy?: string, reason?: string }>} */
  const byId = new Map();
  for (const e of allowlist || []) {
    if (!e || !e.id) continue;
    byId.set(String(e.id).toLowerCase(), e);
  }

  /** @type {typeof advisories} */
  const blocked = [];
  /** @type {{ advisory: (typeof advisories)[0], entry: object, expired: boolean }[]} */
  const allowed = [];

  for (const adv of advisories) {
    const entry = byId.get(String(adv.id).toLowerCase());
    if (!entry) {
      blocked.push(adv);
      continue;
    }
    const reviewBy = entry.reviewBy ? String(entry.reviewBy).slice(0, 10) : "";
    const expired = Boolean(reviewBy && reviewBy < todayIso);
    if (expired) {
      blocked.push(adv);
    }
    allowed.push({ advisory: adv, entry, expired });
  }

  return { blocked, allowed };
}

function todayUtcDate() {
  return new Date().toISOString().slice(0, 10);
}

function loadAllowlist() {
  if (!fs.existsSync(allowlistPath)) {
    return { schemaVersion: 1, allowlist: [] };
  }
  return JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
}

function runNpmAuditJson() {
  const r = spawnSync("npm", ["audit", "--json"], {
    cwd: appRoot,
    encoding: "utf8",
    shell: true
  });
  const stdout = r.stdout || "";
  try {
    return JSON.parse(stdout);
  } catch {
    console.error("Impossible de parser npm audit --json");
    console.error(stdout.slice(0, 2000));
    if (r.stderr) console.error(r.stderr.slice(0, 2000));
    process.exit(1);
  }
}

function main() {
  const printJson = process.argv.includes("--print-json");
  const cfg = loadAllowlist();
  const audit = runNpmAuditJson();
  const advisories = collectFailingAdvisories(audit);
  const today = todayUtcDate();
  const { blocked, allowed } = partitionAdvisories(advisories, cfg.allowlist || [], today);

  if (printJson) {
    console.log(JSON.stringify({ today, advisories, blocked, allowed }, null, 2));
  }

  for (const a of allowed) {
    if (a.expired) {
      console.error(
        `[audit-gate] ALLOWLIST EXPIRÉE ${a.advisory.id} (${a.advisory.package}) reviewBy=${a.entry.reviewBy} ticket=${a.entry.ticket || "?"} — traité comme NOUVEAU`
      );
    } else {
      console.log(
        `[audit-gate] allowlist OK ${a.advisory.id} (${a.advisory.package}) ticket=${a.entry.ticket || "?"} reviewBy=${a.entry.reviewBy || "n/a"} — ${a.entry.reason || ""}`
      );
    }
  }

  if (blocked.length === 0) {
    const meta = audit.metadata?.vulnerabilities || {};
    console.log(
      `[audit-gate] OK — aucun high/critical non trié (npm total=${meta.total ?? "?"} high=${meta.high ?? "?"} critical=${meta.critical ?? "?"}; allowlist active=${allowed.filter((x) => !x.expired).length})`
    );
    process.exit(0);
  }

  console.error(
    `[audit-gate] ÉCHEC — ${blocked.length} vulnérabilité(s) high/critical non allowlistées (ou reviewBy dépassée) :`
  );
  for (const b of blocked) {
    console.error(`  - ${b.id} | ${b.package} | ${b.severity} | ${b.title} | ${b.url}`);
  }
  console.error(
    "Ajout allowlist uniquement après arbitrage Matt + ticket/chantier (voir app/audit-allowlist.json)."
  );
  process.exit(1);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}

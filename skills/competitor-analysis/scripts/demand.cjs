#!/usr/bin/env node
"use strict";

/**
 * Builds the demand map: how widely the market has built each capability, and how many target
 * accounts already run a system that has it.
 * Usage: node demand.cjs <run-dir>
 *
 * Reads feature-matrix.csv (run build-matrices.cjs first), capabilities.csv, vendors.json,
 * accounts.csv, segment_weights.csv and run-metadata.json (top_tiers, scores).
 * Writes demand.csv (one row per capability) and demand-by-segment.csv.
 *
 * For each account, its installed systems are the matrix vendors detected there (after aliases
 * and merges), the own product left out. An account "has" a capability when one of its systems
 * rates native or integration. Coverage shares count only accounts with at least one detected
 * matrix vendor, in the segments where the capability's weight is at least 1.
 *
 * Rank: own-product gaps first (not found, then partial), then by installed coverage of top-tier
 * accounts, then by the number of vendors that build it natively.
 */

const fs = require("node:fs");
const { readCsv, writeCsv, readJsonIfExists, splitList, runFile, loadVendors, usage } = require("./lib.cjs");

function main(runDir) {
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  const topTiers = new Set(meta.top_tiers || []);
  const V = loadVendors(runDir);
  const own = V.own;
  const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
  const cell = new Map(readCsv(runFile(runDir, "feature-matrix.csv")).rows.map((r) => [`${r.vendor_slug}\u0000${r.cap_id}`, r.value]));
  const wt = readCsv(runFile(runDir, "segment_weights.csv"));
  const segNames = wt.header.filter((h) => !["cap_id", "capability", "needed_by"].includes(h));
  const W = new Map(wt.rows.map((r) => [r.cap_id, Object.fromEntries(segNames.map((s) => [s, Number(r[s])]))]));
  const competitors = V.matrix.filter((v) => v.slug !== own);
  const has = (slug, c) => ["native", "integration"].includes(cell.get(`${slug}\u0000${c}`));

  const accFile = runFile(runDir, "accounts.csv");
  const hasAccounts = fs.existsSync(accFile);
  const accounts = hasAccounts
    ? readCsv(accFile).rows.map((r) => {
        const systems = new Set();
        for (const n of splitList(r.vendors)) {
          const v = V.byName.get(n.toLowerCase());
          if (!v) continue;
          const c = V.canonical(v);
          if (c.in_matrix && c.slug !== own) systems.add(c.slug);
        }
        return { segment: r.segment, top: topTiers.has(r.tier), systems: [...systems] };
      })
    : [];
  const ownAccounts = new Set();
  if (hasAccounts) {
    for (const r of readCsv(accFile).rows) {
      for (const n of splitList(r.vendors)) {
        const v = V.byName.get(n.toLowerCase());
        if (v && V.canonical(v).slug === own) ownAccounts.add(r.account_id);
      }
    }
  }

  const rows = [];
  const bySeg = [];
  for (const c of caps) {
    const w = W.get(c.id) || {};
    const needSegs = segNames.filter((s) => w[s] >= 1);
    const coreSegs = segNames.filter((s) => w[s] >= 2);
    const native = competitors.filter((v) => cell.get(`${v.slug}\u0000${c.id}`) === "native");
    const offering = competitors.filter((v) => has(v.slug, c.id));
    let base = 0, covered = 0, baseTop = 0, coveredTop = 0;
    for (const s of segNames) {
      let sb = 0, sc = 0;
      for (const a of accounts) {
        if (a.segment !== s || !a.systems.length) continue;
        sb++;
        const ok = a.systems.some((slug) => has(slug, c.id));
        if (ok) sc++;
        if (needSegs.includes(s)) {
          base++;
          if (a.top) baseTop++;
          if (ok) {
            covered++;
            if (a.top) coveredTop++;
          }
        }
      }
      if (hasAccounts) bySeg.push([c.id, c.capability, s, w[s] ?? 0, sb, sc, sb ? (sc / sb).toFixed(3) : ""]);
    }
    rows.push({
      cap_id: c.id,
      group: c.group,
      capability: c.capability,
      own_value: cell.get(`${own}\u0000${c.id}`) || "",
      vendors_native: native.length,
      vendors_offering: offering.length,
      vendors_total: competitors.length,
      native_at: native.map((v) => v.name).join("; "),
      core_segments: coreSegs.join("; "),
      needed_in_segments: needSegs.join("; "),
      accounts_with_detected_vendor: hasAccounts ? base : "",
      accounts_covered: hasAccounts ? covered : "",
      covered_share: base ? (covered / base).toFixed(3) : "",
      top_tier_with_detected_vendor: hasAccounts ? baseTop : "",
      top_tier_covered: hasAccounts ? coveredTop : "",
      top_tier_covered_share: baseTop ? (coveredTop / baseTop).toFixed(3) : "",
    });
  }
  const gapRank = { "not found": 0, partial: 1 };
  rows.sort(
    (a, b) =>
      (gapRank[a.own_value] ?? 2) - (gapRank[b.own_value] ?? 2) ||
      b.top_tier_covered - a.top_tier_covered ||
      b.accounts_covered - a.accounts_covered ||
      b.vendors_native - a.vendors_native ||
      a.cap_id.localeCompare(b.cap_id),
  );
  rows.forEach((r, i) => (r.rank = i + 1));
  const header = ["rank", "cap_id", "group", "capability", "own_value", "vendors_native", "vendors_offering", "vendors_total", "native_at", "core_segments", "needed_in_segments", "accounts_with_detected_vendor", "accounts_covered", "covered_share", "top_tier_with_detected_vendor", "top_tier_covered", "top_tier_covered_share"];
  writeCsv(runFile(runDir, "demand.csv"), header, rows);
  writeCsv(runFile(runDir, "demand-by-segment.csv"), ["cap_id", "capability", "segment", "weight", "accounts_with_detected_vendor", "accounts_covered", "covered_share"], bySeg);
  return { capabilities: rows.length, accounts: accounts.length, withVendor: accounts.filter((a) => a.systems.length).length, ownAccounts: ownAccounts.size };
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node demand.cjs <run-dir>");
  try {
    const r = main(runDir);
    console.log(`${r.capabilities} capabilities; ${r.withVendor} of ${r.accounts} accounts have a detected matrix vendor; ${r.ownAccounts} run the own product`);
  } catch (e) {
    console.error(`demand: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main };

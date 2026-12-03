#!/usr/bin/env node
"use strict";

/**
 * Compares an outside reviewer's matrix with the researched matrix.
 * Usage: node compare-crosscheck.cjs <run-dir> <crosscheck-matrix.csv>
 *
 * The cross-check file has the columns vendor,cap_id,value,confidence,source_url,note.
 * vendor is a slug, a name or an alias from vendors.json. value is native, integration,
 * partial, not found or unknown. Unknown cells count as unrated.
 * Writes crosscheck/agreement.csv (per vendor) and crosscheck/disagreements.csv (cells whose
 * scores differ by half a point or more). sample-cells.cjs adds the disagreements to the
 * standard verification sample.
 */

const { VALUES, readCsv, writeCsv, readJsonIfExists, scores, runFile, loadVendors, usage } = require("./lib.cjs");

function main(runDir, file) {
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  const SCORE = scores(meta);
  const V = loadVendors(runDir);
  const ours = new Map(readCsv(runFile(runDir, "feature-matrix.csv")).rows.map((r) => [`${r.vendor_slug}\u0000${r.cap_id}`, r]));
  const stats = new Map();
  const seen = new Set();
  const dis = [];
  const unmatched = new Set();
  for (const r of readCsv(file).rows) {
    const v = V.byName.get((r.vendor || "").toLowerCase());
    if (!v || v.in_matrix !== true) {
      unmatched.add(r.vendor);
      continue;
    }
    const slug = v.slug;
    const s = stats.get(slug) || { cells: 0, rated: 0, agree: 0, close: 0, unknown: 0 };
    stats.set(slug, s);
    const o = ours.get(`${slug}\u0000${r.cap_id}`);
    if (!o) throw new Error(`unknown cross-check cell ${slug}/${r.cap_id}`);
    const key = `${slug}/${r.cap_id}`;
    if (seen.has(key)) throw new Error(`duplicate cross-check cell ${key}`);
    seen.add(key);
    s.cells++;
    const value = (r.value || "").toLowerCase();
    if (!VALUES.includes(value)) {
      if (value !== "unknown") throw new Error(`${key}: invalid cross-check rating ${value}`);
      s.unknown++;
      continue;
    }
    s.rated++;
    if (value === o.value) s.agree++;
    const diff = Math.abs(SCORE[value] - SCORE[o.value]);
    if (diff <= 0.25 + 1e-9) s.close++;
    if (diff >= 0.5 - 1e-9) dis.push([slug, v.name, r.cap_id, o.value, value, r.confidence || "", r.source_url || "", r.note || ""]);
  }
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : "");
  writeCsv(
    runFile(runDir, "crosscheck", "agreement.csv"),
    ["vendor", "cells", "rated_by_crosscheck", "unknown", "same_value", "same_value_pct", "within_quarter_point_pct"],
    [...stats.entries()].map(([slug, s]) => [V.bySlug.get(slug).name, s.cells, s.rated, s.unknown, s.agree, pct(s.agree, s.rated), pct(s.close, s.rated)]),
  );
  writeCsv(
    runFile(runDir, "crosscheck", "disagreements.csv"),
    ["vendor_slug", "vendor", "cap_id", "research_value", "crosscheck_value", "crosscheck_confidence", "crosscheck_source", "crosscheck_note"],
    dis,
  );
  return { vendors: stats.size, disagreements: dis.length, unmatched: [...unmatched] };
}

if (require.main === module) {
  const [runDir, file] = process.argv.slice(2);
  if (!runDir || !file) usage("Usage: node compare-crosscheck.cjs <run-dir> <crosscheck-matrix.csv>");
  try {
    const r = main(runDir, file);
    console.log(`${r.vendors} vendors compared, ${r.disagreements} disagreements`);
    if (r.unmatched.length) console.log(`not matched to a matrix vendor: ${r.unmatched.join(", ")}`);
  } catch (e) {
    console.error(`compare-crosscheck: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main };

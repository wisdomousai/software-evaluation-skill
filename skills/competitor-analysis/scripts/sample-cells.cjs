#!/usr/bin/env node
"use strict";

/**
 * Picks the matrix cells that blind verifiers check, and groups them into batches.
 * Usage: node sample-cells.cjs <run-dir> --profile quick|standard|deep [--seed N] [--batch N]
 *
 * Reads the research fragments before corrections, vendors.json and, when present,
 * crosscheck/disagreements.csv. Writes briefs/verification-sample.json.
 *
 *   quick     own-product cells rated partial or not found; competitor cells rated native on
 *             those capabilities; a seeded 5% of the other cells per vendor, at least 2
 *   standard  every own-product cell; the gap evidence above; every cell where a focus vendor
 *             differs from the own product by half a point or more; cross-check disagreements;
 *             a seeded 10% of the other cells per vendor, at least 3
 *   deep      every cell
 * In evaluation mode, every must-have cell rated not found (a knockout) is sampled, and in
 * standard every must-have cell of a focus vendor. Without an own product or current system the
 * own-column reasons are skipped.
 */

const fs = require("node:fs");
const { readCsv, readJsonIfExists, scores, runFile, loadVendors, usage } = require("./lib.cjs");

function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function select(runDir, { profile, seed, batch = 12 }, rows) {
  if (!["quick", "standard", "deep"].includes(profile)) throw new Error("--profile must be quick, standard or deep");
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  seed ??= meta.seed ?? 1;
  if (!Number.isSafeInteger(seed)) throw new Error("--seed must be an integer");
  if (!Number.isSafeInteger(batch) || batch < 1) throw new Error("--batch must be a positive integer");
  const SCORE = scores(meta);
  const V = loadVendors(runDir);
  const own = V.own;
  if (!rows.length) throw new Error("cannot sample an empty matrix");
  const cell = new Map(rows.map((r) => [`${r.vendor_slug}\u0000${r.cap_id}`, r]));
  const picked = new Map();
  const add = (v, c, reason) => {
    const k = `${v}\u0000${c}`;
    if (!cell.has(k)) return;
    if (!picked.has(k)) picked.set(k, { vendor: v, cap_id: c, value: cell.get(k).value, reasons: [] });
    if (!picked.get(k).reasons.includes(reason)) picked.get(k).reasons.push(reason);
  };
  const ownRows = rows.filter((r) => r.vendor_slug === own);
  const gapCaps = new Set(ownRows.filter((r) => ["partial", "not found"].includes(r.value)).map((r) => r.cap_id));
  const focus = new Set(V.matrix.filter((v) => v.focus === true).map((v) => v.slug));

  const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
  const must = new Set(caps.filter((c) => meta.mode === "evaluation" && c.priority === "must").map((c) => c.id));
  for (const r of rows) {
    if (!must.has(r.cap_id)) continue;
    if (r.value === "not found" || (profile !== "quick" && focus.has(r.vendor_slug))) add(r.vendor_slug, r.cap_id, r.value === "not found" ? "knockout" : "must_have");
  }
  if (profile === "deep") {
    for (const r of rows) add(r.vendor_slug, r.cap_id, "all");
  } else {
    for (const r of ownRows) if (profile === "standard" || gapCaps.has(r.cap_id)) add(own, r.cap_id, gapCaps.has(r.cap_id) ? "own_gap" : "own_column");
    for (const r of rows) if (r.vendor_slug !== own && gapCaps.has(r.cap_id) && r.value === "native") add(r.vendor_slug, r.cap_id, "gap_evidence");
    if (profile === "standard") {
      for (const r of rows) {
        if (!focus.has(r.vendor_slug) || r.vendor_slug === own) continue;
        const o = cell.get(`${own}\u0000${r.cap_id}`);
        if (o && Math.abs(SCORE[r.value] - SCORE[o.value]) >= 0.5 - 1e-9) add(r.vendor_slug, r.cap_id, "comparison");
      }
      const dis = runFile(runDir, "crosscheck", "disagreements.csv");
      if (fs.existsSync(dis)) for (const r of readCsv(dis).rows) add(r.vendor_slug, r.cap_id, "crosscheck_disagreement");
    }
    const share = profile === "quick" ? 5 : 10;
    const min = profile === "quick" ? 2 : 3;
    for (const v of V.matrix.map((x) => x.slug)) {
      const rest = rows
        .filter((r) => r.vendor_slug === v && !picked.has(`${v}\u0000${r.cap_id}`))
        .map((r) => ({ r, h: hash(`${seed}:${v}:${r.cap_id}`) }))
        .sort((a, b) => a.h - b.h);
      const n = Math.max(min, Math.ceil((rest.length * share) / 100));
      for (const { r } of rest.slice(0, n)) add(v, r.cap_id, "random");
    }
  }

  const cells = [...picked.values()];
  const batches = [];
  for (const v of V.matrix.map((x) => x.slug)) {
    const ids = cells.filter((c) => c.vendor === v).map((c) => c.cap_id);
    for (let i = 0; i < ids.length; i += batch) batches.push({ id: `verify-${v}-${batches.filter((b) => b.vendor === v).length + 1}`, vendor: v, cap_ids: ids.slice(i, i + batch) });
  }
  return { profile, seed, batch_size: batch, cells, batches };
}

function researchRows(runDir) {
  return loadVendors(runDir).matrix.flatMap((v) => readCsv(runFile(runDir, "fragments", v.slug + ".csv")).rows
    .map((r) => ({ vendor_slug: v.slug, cap_id: r.cap_id, value: r.value })));
}

function main(runDir, options) {
  const out = select(runDir, options, researchRows(runDir));
  fs.mkdirSync(runFile(runDir, "briefs"), { recursive: true });
  fs.writeFileSync(runFile(runDir, "briefs", "verification-sample.json"), JSON.stringify(out, null, 2) + "\n");
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const runDir = args[0];
  const opt = (name, d) => {
    const i = args.indexOf(name);
    return i > 0 ? args[i + 1] : d;
  };
  if (!runDir || runDir.startsWith("--")) usage("Usage: node sample-cells.cjs <run-dir> --profile quick|standard|deep [--seed N] [--batch N]");
  try {
    const r = main(runDir, { profile: opt("--profile"), seed: args.includes("--seed") ? Number(opt("--seed")) : undefined, batch: Number(opt("--batch", 12)) });
    console.log(`${r.cells.length} cells in ${r.batches.length} batches (${r.profile}, seed ${r.seed})`);
  } catch (e) {
    console.error(`sample-cells: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main, select, researchRows };

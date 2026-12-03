#!/usr/bin/env node
"use strict";

/**
 * Merges the vendor fragments and the corrections into the matrices and computes fit, gaps,
 * comparisons and the rating depth per vendor.
 * Usage: node build-matrices.cjs <run-dir>
 *
 * Reads:  capabilities.csv, vendors.json, segment_weights.csv, fragments/<slug>.csv,
 *         optional corrections.csv, verification.json, segments.csv, segment_vendors.csv,
 *         run-metadata.json (scores, fit_scopes).
 * Writes: feature-matrix.csv, feature-matrix-wide.csv, fit-matrix.csv, fit-installed.csv,
 *         gaps.csv, comparisons.csv, depth.csv.
 * In evaluation mode it also writes knockouts.csv: must-have requirements a
 * vendor rates not found (knockout) or partial (check).
 * vendors.json own is the own product (competitor mode) or the current system or null (evaluation
 * mode); gaps.csv and comparisons.csv are written against it, and are empty without it.
 * Exits 1 without writing when a matrix vendor lacks a cell, a value or a source.
 *
 * Fit of a vendor in a segment for a scope = round(100 * sum(weight * score) / sum(weight)),
 * over the capabilities in the scope. fit_scopes maps a scope name to "*" (all capabilities)
 * or to a list of values of the capabilities.csv scope column.
 */

const fs = require("node:fs");
const path = require("node:path");
const { VALUES, readCsv, writeCsv, readJsonIfExists, roundHalfUp, scores, runFile, loadVendors, usage } = require("./lib.cjs");

function main(runDir) {
  const meta = readJsonIfExists(runFile(runDir, "run-metadata.json"), {});
  const SCORE = scores(meta);
  const caps = readCsv(runFile(runDir, "capabilities.csv")).rows;
  const capIds = caps.map((c) => c.id);
  const capById = new Map(caps.map((c) => [c.id, c]));
  const V = loadVendors(runDir);
  const problems = [];
  if ((meta.mode || "competitor") === "competitor" && (!V.own || !V.bySlug.has(V.own))) problems.push("vendors.json: own must name a vendor slug");
  const order = V.matrix.map((v) => v.slug);
  const own = V.own;
  if (!capIds.length || new Set(capIds).size !== capIds.length) problems.push("capabilities.csv needs distinct capabilities");
  if (!order.some((v) => v !== own)) problems.push("vendors.json needs a matrix option to compare");
  if (own && !order.includes(own)) problems.push("vendors.json: own must be in the matrix");

  const wFile = runFile(runDir, "segment_weights.csv");
  if (!fs.existsSync(wFile)) throw new Error("segment_weights.csv is missing: run segments.cjs or write it by hand (RECORD-FORMAT.md)");
  const wt = readCsv(wFile);
  const segNames = wt.header.filter((h) => !["cap_id", "capability", "needed_by"].includes(h));
  const W = new Map(wt.rows.map((r) => [r.cap_id, Object.fromEntries(segNames.map((s) => [s, Number(r[s])]))]));
  if (!segNames.length || W.size !== wt.rows.length) problems.push("segment_weights.csv needs segment columns and distinct capability rows");
  for (const r of wt.rows) {
    if (!capById.has(r.cap_id) || segNames.some((s) => !/^\d+$/.test(r[s]) || !Number.isSafeInteger(Number(r[s])))) {
      problems.push(`segment_weights.csv: invalid capability or weight at row ${r._line}`);
    }
  }
  for (const c of capIds) if (!W.has(c)) problems.push(`segment_weights.csv: no row for ${c}`);

  const segInfo = new Map();
  const segFile = runFile(runDir, "segments.csv");
  if (fs.existsSync(segFile)) for (const r of readCsv(segFile).rows) segInfo.set(r.segment, { n: Number(r.accounts) || 0, top: Number(r.top_tier_accounts) || 0 });
  const installed = new Map();
  const svFile = runFile(runDir, "segment_vendors.csv");
  if (fs.existsSync(svFile)) for (const r of readCsv(svFile).rows) installed.set(`${r.segment}\u0000${r.vendor}`, [Number(r.accounts) || 0, Number(r.top_tier_accounts) || 0]);

  const cells = new Map();
  const key = (v, c) => `${v}\u0000${c}`;
  const fragDir = runFile(runDir, "fragments");
  const files = fs.existsSync(fragDir) ? fs.readdirSync(fragDir).filter((f) => f.endsWith(".csv")).sort() : [];
  for (const f of files) {
    const slug = f.slice(0, -4);
    const v = V.bySlug.get(slug);
    if (!v) {
      problems.push(`fragments/${f}: no vendor with slug ${slug} in vendors.json`);
      continue;
    }
    if (v.in_matrix !== true) continue;
    for (const r of readCsv(path.join(fragDir, f)).rows) {
      const value = (r.value || "").toLowerCase();
      if (!capById.has(r.cap_id)) problems.push(`fragments/${f} line ${r._line}: unknown cap_id ${r.cap_id}`);
      if (!VALUES.includes(value)) problems.push(`fragments/${f} line ${r._line}: bad value ${JSON.stringify(r.value)}`);
      if (!r.source_url) problems.push(`fragments/${f} line ${r._line}: no source_url`);
      if (!r.source_type) problems.push(`fragments/${f} line ${r._line}: no source_type`);
      if (cells.has(key(slug, r.cap_id))) problems.push(`fragments/${f} line ${r._line}: second row for ${r.cap_id}`);
      cells.set(key(slug, r.cap_id), { ...r, value, corrected: "" });
    }
  }
  const corrFile = runFile(runDir, "corrections.csv");
  if (fs.existsSync(corrFile)) {
    for (const r of readCsv(corrFile).rows) {
      const value = (r.value || "").toLowerCase();
      if (!V.bySlug.has(r.vendor)) problems.push(`corrections.csv line ${r._line}: unknown vendor ${r.vendor}`);
      if (!capById.has(r.cap_id)) problems.push(`corrections.csv line ${r._line}: unknown cap_id ${r.cap_id}`);
      if (!VALUES.includes(value)) problems.push(`corrections.csv line ${r._line}: bad value ${JSON.stringify(r.value)}`);
      if (!r.source_url || !r.fetched || !r.evidence || !r.source_type) problems.push(`corrections.csv line ${r._line}: correction needs source, type, date and evidence`);
      if (!r.reason) problems.push(`corrections.csv line ${r._line}: no reason`);
      const prev = cells.get(key(r.vendor, r.cap_id));
      if (!prev) problems.push(`corrections.csv line ${r._line}: missing research cell`);
      else cells.set(key(r.vendor, r.cap_id), { ...prev, ...r, value, corrected: prev.corrected || prev.value });
    }
  }
  for (const v of order) {
    const missing = capIds.filter((c) => !cells.has(key(v, c)));
    if (missing.length) problems.push(`${v}: missing ${missing.length === capIds.length ? "fragment" : missing.join(" ")}`);
  }
  if (problems.length) return { problems };

  const verified = new Map();
  const ver = readJsonIfExists(runFile(runDir, "verification.json"), []);
  for (const e of Array.isArray(ver) ? ver : []) {
    const k = key(e.vendor, e.cap_id);
    const prev = verified.get(k);
    if (!prev || (e.round || 1) >= (prev.round || 1)) verified.set(k, e);
  }

  const name = (slug) => V.bySlug.get(slug).name;
  const score = (v, c) => SCORE[cells.get(key(v, c)).value];

  writeCsv(
    runFile(runDir, "feature-matrix.csv"),
    ["cap_id", "group", "capability", "vendor_slug", "vendor", "value", "source_type", "source_url", "fetched", "evidence", "corrected_from", "verification"],
    caps.flatMap((c) =>
      order.map((v) => {
        const r = cells.get(key(v, c.id));
        const e = verified.get(key(v, c.id));
        return [c.id, c.group, c.capability, v, name(v), r.value, r.source_type, r.source_url, r.fetched, r.evidence, r.corrected, e ? e.verdict : "not sampled"];
      }),
    ),
  );
  writeCsv(
    runFile(runDir, "feature-matrix-wide.csv"),
    ["cap_id", "group", "capability", ...order.map(name)],
    caps.map((c) => [c.id, c.group, c.capability, ...order.map((v) => cells.get(key(v, c.id)).value)]),
  );

  const scopeDefs = meta.fit_scopes || { "all capabilities": "*" };
  const scopes = Object.entries(scopeDefs).map(([label, def]) => {
    const ids = def === "*" ? capIds : capIds.filter((c) => (Array.isArray(def) ? def : [def]).includes(capById.get(c).scope));
    if (!ids.length) throw new Error(`fit_scopes.${label}: no capability has that scope`);
    return [label, ids];
  });
  const fit = (v, s, ids) => {
    const tot = ids.reduce((a, c) => a + W.get(c)[s], 0);
    if (!tot) return "";
    return roundHalfUp((100 * ids.reduce((a, c) => a + W.get(c)[s] * score(v, c), 0)) / tot);
  };
  const seg = (s) => segInfo.get(s) || { n: "", top: "" };
  writeCsv(
    runFile(runDir, "fit-matrix.csv"),
    ["scope", "segment", "accounts", "top_tier_accounts", ...order.map(name)],
    scopes.flatMap(([label, ids]) => segNames.map((s) => [label, s, seg(s).n, seg(s).top, ...order.map((v) => fit(v, s, ids))])),
  );
  writeCsv(
    runFile(runDir, "fit-installed.csv"),
    ["segment", "vendor", ...scopes.map(([label]) => `fit_${label.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}`), "accounts_installed", "top_tier_accounts_installed"],
    segNames.flatMap((s) =>
      order.map((v) => {
        const [n, t] = installed.get(`${s}\u0000${name(v)}`) || [0, 0];
        return [s, name(v), ...scopes.map(([, ids]) => fit(v, s, ids)), n, t];
      }),
    ),
  );

  const gaps = [];
  for (const c of own ? capIds : []) {
    const ov = cells.get(key(own, c));
    if (!ov || !["partial", "not found"].includes(ov.value)) continue;
    let core = segNames.filter((s) => W.get(c)[s] >= 2);
    if (!core.length) core = segNames.filter((s) => W.get(c)[s] >= 1);
    const n = core.reduce((a, s) => a + (Number(seg(s).n) || 0), 0);
    const t = core.reduce((a, s) => a + (Number(seg(s).top) || 0), 0);
    const nat = order.filter((v) => v !== own && cells.get(key(v, c)).value === "native").map(name);
    gaps.push([c, capById.get(c).capability, ov.value, core.join("; "), n, t, nat.join("; "), ov.evidence]);
  }
  gaps.sort((a, b) => b[5] - a[5] || b[4] - a[4] || (b[6] ? b[6].split("; ").length : 0) - (a[6] ? a[6].split("; ").length : 0) || a[0].localeCompare(b[0]));
  writeCsv(
    runFile(runDir, "gaps.csv"),
    ["cap_id", "capability", "own_value", "core_in_segments", "accounts_in_those_segments", "top_tier_in_those_segments", "competitors_native", "own_evidence"],
    gaps,
  );

  const comps = [];
  for (const v of own ? order : []) {
    if (v === own) continue;
    for (const c of capIds) {
      const a = score(v, c);
      const b = score(own, c);
      if (Math.abs(a - b) >= 0.5 - 1e-9) comps.push([name(v), a > b ? "vendor stronger" : "own product stronger", c, capById.get(c).capability, cells.get(key(v, c)).value, cells.get(key(own, c)).value]);
    }
  }
  writeCsv(runFile(runDir, "comparisons.csv"), ["vendor", "direction", "cap_id", "capability", "vendor_value", "own_value"], comps);

  const knock = [];
  if (meta.mode === "evaluation") {
    for (const v of order) {
      for (const c of caps) {
        if (c.priority !== "must") continue;
        const r = cells.get(key(v, c.id));
        if (r.value === "not found" || r.value === "partial") knock.push([name(v), c.id, c.capability, r.value, r.value === "not found" ? "knockout" : "check", r.evidence, verified.get(key(v, c.id))?.verdict || "not sampled"]);
      }
    }
    writeCsv(runFile(runDir, "knockouts.csv"), ["vendor", "cap_id", "capability", "value", "result", "evidence", "verification"], knock);
  } else fs.rmSync(runFile(runDir, "knockouts.csv"), { force: true });
  const types = [...new Set(order.flatMap((v) => capIds.map((c) => cells.get(key(v, c)).source_type)))].sort();
  writeCsv(
    runFile(runDir, "depth.csv"),
    ["vendor", "cells", ...VALUES.map((x) => x.replace(" ", "_")), ...types.map((t) => `source_${t.replace(/[^a-z0-9]+/gi, "_")}`), "corrected", "verified"],
    order.map((v) => {
      const rs = capIds.map((c) => cells.get(key(v, c)));
      const count = (f) => rs.filter(f).length;
      return [
        name(v),
        rs.length,
        ...VALUES.map((x) => count((r) => r.value === x)),
        ...types.map((t) => count((r) => r.source_type === t)),
        count((r) => r.corrected),
        capIds.filter((c) => ["confirmed", "corrected"].includes(verified.get(key(v, c))?.verdict)).length,
      ];
    }),
  );
  return { problems: [], vendors: order.length, cells: order.length * capIds.length, gaps: gaps.length, comparisons: comps.length, knockouts: knock.filter((k) => k[4] === "knockout").length };
}

if (require.main === module) {
  const runDir = process.argv[2];
  if (!runDir) usage("Usage: node build-matrices.cjs <run-dir>");
  try {
    const r = main(runDir);
    if (r.problems.length) {
      console.error(`${r.problems.length} problems; nothing written`);
      console.error(r.problems.slice(0, 60).join("\n"));
      process.exit(1);
    }
    console.log(`${r.vendors} vendors, ${r.cells} cells, ${r.gaps} gaps of the own product or current system, ${r.comparisons} comparisons, ${r.knockouts} must-have knockouts`);
  } catch (e) {
    console.error(`build-matrices: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { main };
